#!/usr/bin/env python3
import argparse
import hashlib
import os
import sqlite3
import sys
import time
import uuid
from typing import List, Dict, Any, Optional, Tuple

import boto3
from botocore.exceptions import ClientError
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Extract text from a local PDF using AWS Textract (uploads to S3, runs async text detection)."
    )
    p.add_argument("pdf", help="Path to local PDF file")
    p.add_argument("--out", required=True, help="Write all recognized text to this file")

    # Optional credentials (fallback to encrypted settings in perceptor.db)
    p.add_argument("--aws-access-key-id", help="AWS access key id (optional if using settings)")
    p.add_argument("--aws-secret-access-key", help="AWS secret access key (optional if using settings)")
    p.add_argument("--db-path", default=None, help="Path to perceptor.db (default: repo root)")

    # Required for PDFs (can default from settings)
    p.add_argument("--bucket", help="S3 bucket to upload the PDF (must exist)")
    p.add_argument("--s3-prefix", default="textract-input/", help="S3 key prefix (folder). Default: textract-input/")

    # Behavior
    p.add_argument("--region", default=None, help="AWS region (default: settings or env)")
    p.add_argument("--poll-seconds", type=float, default=2.0, help="Polling interval in seconds (default: 2.0)")
    p.add_argument("--timeout-seconds", type=int, default=5 * 60, help="Overall timeout (default: 300s)")
    p.add_argument("--keep-s3", action="store_true", help="Do NOT delete uploaded PDF from S3 after completion")
    return p.parse_args()


def ensure_parent_dir(path: str) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)


def resolve_path(path_value: str) -> str:
    if not path_value:
        return path_value
    cleaned = path_value.strip()
    if (cleaned.startswith('"') and cleaned.endswith('"')) or (cleaned.startswith("'") and cleaned.endswith("'")):
        cleaned = cleaned[1:-1]
    cleaned = os.path.expanduser(cleaned)
    run_temp_dir = os.getenv("PERCEPTOR_RUN_TEMP_DIR", "").strip()
    if run_temp_dir:
        if cleaned.startswith("./logs/tmp/"):
            return os.path.abspath(os.path.join(run_temp_dir, cleaned[len("./logs/tmp/"):]))
        if cleaned.startswith("logs/tmp/"):
            return os.path.abspath(os.path.join(run_temp_dir, cleaned[len("logs/tmp/"):]))
    if os.path.dirname(cleaned):
        return os.path.abspath(cleaned)
    if run_temp_dir:
        return os.path.abspath(os.path.join(run_temp_dir, cleaned))
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    return os.path.abspath(os.path.join(base_dir, "logs", "tmp", cleaned))


def default_db_path() -> str:
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    return os.path.join(root_dir, "perceptor.db")


def decrypt_setting(encrypted: str) -> str:
    parts = encrypted.split(":")
    if len(parts) != 3:
        return encrypted
    iv_hex, tag_hex, cipher_hex = parts
    iv = bytes.fromhex(iv_hex)
    tag = bytes.fromhex(tag_hex)
    ciphertext = bytes.fromhex(cipher_hex)
    key_seed = os.getenv("ENCRYPTION_KEY")
    if not key_seed:
        raise RuntimeError("ENCRYPTION_KEY is required")
    key = hashlib.scrypt(key_seed.encode("utf-8"), salt=b"salt", n=16384, r=8, p=1, dklen=32)
    decryptor = Cipher(algorithms.AES(key), modes.GCM(iv, tag)).decryptor()
    plaintext = decryptor.update(ciphertext) + decryptor.finalize()
    return plaintext.decode("utf-8")


def load_setting_from_db(db_path: str, key: str) -> Optional[str]:
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()
        cur.execute("SELECT value FROM settings WHERE key = ?", (key,))
        row = cur.fetchone()
    if not row:
        return None
    return decrypt_setting(row["value"])


def load_aws_creds_from_db(db_path: str) -> Tuple[str, str]:
    key_value = load_setting_from_db(db_path, "AWS_KEY")
    secret_value = load_setting_from_db(db_path, "AWS_SECRET")
    if not key_value or not secret_value:
        raise RuntimeError("Missing AWS_KEY or AWS_SECRET in settings")
    return key_value, secret_value


def atomic_write_text(out_path: str, content: str) -> None:
    ensure_parent_dir(out_path)
    tmp_path = f"{out_path}.tmp.{uuid.uuid4().hex}"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
    os.replace(tmp_path, out_path)  # atomic replace


def s3_upload_pdf(s3_client, bucket: str, key: str, local_path: str) -> None:
    s3_client.upload_file(local_path, bucket, key)


def start_textract_job(textract_client, bucket: str, key: str) -> str:
    resp = textract_client.start_document_text_detection(
        DocumentLocation={"S3Object": {"Bucket": bucket, "Name": key}}
    )
    return resp["JobId"]


def wait_for_job(textract_client, job_id: str, poll_seconds: float, timeout_seconds: int) -> None:
    deadline = time.time() + timeout_seconds
    while True:
        if time.time() > deadline:
            raise TimeoutError(f"Timed out waiting for Textract job {job_id}")

        resp = textract_client.get_document_text_detection(JobId=job_id, MaxResults=1)
        status = resp.get("JobStatus")

        if status == "SUCCEEDED":
            return
        if status in ("FAILED", "PARTIAL_SUCCESS"):
            msg = resp.get("StatusMessage", "")
            raise RuntimeError(f"Textract job ended with status={status}. {msg}".strip())

        time.sleep(poll_seconds)


def get_all_blocks(textract_client, job_id: str) -> List[Dict[str, Any]]:
    blocks: List[Dict[str, Any]] = []
    next_token: Optional[str] = None

    while True:
        kwargs = {"JobId": job_id, "MaxResults": 1000}
        if next_token:
            kwargs["NextToken"] = next_token

        resp = textract_client.get_document_text_detection(**kwargs)
        blocks.extend(resp.get("Blocks", []))
        next_token = resp.get("NextToken")
        if not next_token:
            break

    return blocks


def blocks_to_text(blocks: List[Dict[str, Any]]) -> str:
    lines: List[str] = []
    for b in blocks:
        if b.get("BlockType") == "LINE" and "Text" in b:
            lines.append(b["Text"])
    return ("\n".join(lines).strip() + "\n") if lines else ""


def main() -> int:
    args = parse_args()

    args.pdf = resolve_path(args.pdf)
    args.out = resolve_path(args.out)
    db_path = args.db_path or default_db_path()

    if not os.path.isfile(args.pdf):
        print(f"ERROR: File not found: {args.pdf}", file=sys.stderr)
        return 2
    if not args.pdf.lower().endswith(".pdf"):
        print("ERROR: Input must be a .pdf file", file=sys.stderr)
        return 2

    print(f"Resolved PDF: {args.pdf}")
    print(f"Resolved Output: {args.out}")

    access_key = args.aws_access_key_id
    secret_key = args.aws_secret_access_key
    settings_region = None
    settings_bucket = None
    if not access_key or not secret_key or not args.region or not args.bucket:
        if not os.path.isfile(db_path):
            print(f"ERROR: perceptor.db not found at {db_path}", file=sys.stderr)
            return 2
        access_key, secret_key = load_aws_creds_from_db(db_path)
        settings_region = load_setting_from_db(db_path, "AWS_REGION")
        settings_bucket = load_setting_from_db(db_path, "AWS_BUCKET")

    if not args.region:
        args.region = settings_region or os.getenv("AWS_REGION", "us-east-1")

    if not args.bucket:
        args.bucket = settings_bucket
    if not args.bucket:
        print("ERROR: Missing S3 bucket. Use --bucket or set AWS_BUCKET in settings.", file=sys.stderr)
        return 2

    print(f"Region: {args.region}")
    print(f"Bucket: {args.bucket}")
    print(f"S3 Prefix: {args.s3_prefix}")
    print(f"Poll Seconds: {args.poll_seconds}")
    print(f"Timeout Seconds: {args.timeout_seconds}")

    session = boto3.Session(
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name=args.region,
    )
    s3 = session.client("s3")
    textract = session.client("textract")

    base = os.path.basename(args.pdf)
    prefix = args.s3_prefix
    if prefix and not prefix.endswith("/"):
        prefix += "/"
    s3_key = f"{prefix}{uuid.uuid4().hex}_{base}"

    uploaded = False
    try:
        print(f"Uploading to s3://{args.bucket}/{s3_key}")
        s3_upload_pdf(s3, args.bucket, s3_key, args.pdf)
        uploaded = True

        print("Starting Textract job...")
        job_id = start_textract_job(textract, args.bucket, s3_key)
        print(f"JobId: {job_id}")

        print("Waiting for completion...")
        wait_for_job(textract, job_id, args.poll_seconds, args.timeout_seconds)

        print("Fetching results...")
        blocks = get_all_blocks(textract, job_id)
        text = blocks_to_text(blocks)

        atomic_write_text(args.out, text)
        print(f"Wrote text to: {args.out}")
        return 0

    except (ClientError, TimeoutError, OSError, RuntimeError, ValueError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    except Exception as e:
        print(f"ERROR (unexpected): {e}", file=sys.stderr)
        return 1
    finally:
        if uploaded and not args.keep_s3:
            try:
                s3.delete_object(Bucket=args.bucket, Key=s3_key)
            except Exception:
                pass


if __name__ == "__main__":
    raise SystemExit(main())

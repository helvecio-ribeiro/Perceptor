#!/usr/bin/env python3
import argparse
import hashlib
import json
import os
import sqlite3
import sys
import time
from typing import Tuple, Any, Dict, Optional

import boto3
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Run Amazon Bedrock Nova Lite on input text using a prompts JSON file; output CSV text."
    )
    p.add_argument("input_text", help="Path to input text file")
    p.add_argument("prompts", help="Path to prompts JSON file")
    p.add_argument("--out", required=True, help="Write model output (CSV) to this file")

    # Optional credentials (fallback to encrypted settings in perceptor.db)
    p.add_argument("--aws-access-key-id", help="AWS access key id (optional if using settings)")
    p.add_argument("--aws-secret-access-key", help="AWS secret access key (optional if using settings)")
    p.add_argument("--db-path", default=None, help="Path to perceptor.db (default: repo root)")

    p.add_argument("--region", default=None, help="AWS region (default: settings or env)")
    p.add_argument("--model-id", default="amazon.nova-lite-v1:0", help="Bedrock model id")
    p.add_argument("--max-tokens", type=int, default=2048, help="Max output tokens (default: 2048)")
    p.add_argument("--temperature", type=float, default=0.0, help="Sampling temperature (default: 0.0)")
    p.add_argument("--top-p", type=float, default=0.9, help="Top-p (default: 0.9)")
    return p.parse_args()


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


def resolve_prompts_path(path_value: str) -> str:
    if not path_value:
        return path_value
    cleaned = path_value.strip()
    if (cleaned.startswith('"') and cleaned.endswith('"')) or (cleaned.startswith("'") and cleaned.endswith("'")):
        cleaned = cleaned[1:-1]
    cleaned = os.path.expanduser(cleaned)
    if os.path.dirname(cleaned):
        return os.path.abspath(cleaned)
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    return os.path.abspath(os.path.join(base_dir, "prompts", cleaned))


def ensure_parent_dir(path: str) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)


def atomic_write_text(out_path: str, content: str) -> None:
    ensure_parent_dir(out_path)
    tmp_path = f"{out_path}.tmp.{int(time.time())}"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
    os.replace(tmp_path, out_path)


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


def load_prompts(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def build_messages(input_text: str, prompts: Dict[str, Any]) -> Dict[str, Any]:
    system_text = prompts.get("system", "").strip()
    user_instructions = prompts.get("instructions", "").strip()
    output_format = prompts.get("output_format", "").strip()

    user_parts = []
    if user_instructions:
        user_parts.append(f"Instructions:\n{user_instructions}")
    if output_format:
        user_parts.append(f"Output format (CSV):\n{output_format}")
    user_parts.append("Input text:\n" + input_text)
    user_text = "\n\n".join(user_parts).strip()

    payload = {
        "messages": [
            {
                "role": "user",
                "content": [{"text": user_text}],
            }
        ],
        "inferenceConfig": {
            "maxTokens": prompts.get("max_tokens", None),
            "temperature": prompts.get("temperature", None),
            "topP": prompts.get("top_p", None),
        },
    }

    # Remove None values so defaults apply
    payload["inferenceConfig"] = {k: v for k, v in payload["inferenceConfig"].items() if v is not None}

    if system_text:
        payload["system"] = [{"text": system_text}]

    return payload


def extract_text(response_body: Dict[str, Any]) -> str:
    if isinstance(response_body, dict):
        output = response_body.get("output") or {}
        message = output.get("message") or {}
        content = message.get("content")
        if isinstance(content, list):
            texts = [c.get("text", "") for c in content if isinstance(c, dict)]
            if texts:
                return "\n".join(texts).strip()
        if isinstance(content, str):
            return content.strip()
        if "content" in response_body and isinstance(response_body["content"], list):
            texts = [c.get("text", "") for c in response_body["content"] if isinstance(c, dict)]
            if texts:
                return "\n".join(texts).strip()
    return json.dumps(response_body, ensure_ascii=True, indent=2)


def main() -> int:
    args = parse_args()

    args.input_text = resolve_path(args.input_text)
    args.prompts = resolve_prompts_path(args.prompts)
    args.out = resolve_path(args.out)
    db_path = args.db_path or default_db_path()

    if not os.path.isfile(args.input_text):
        print(f"ERROR: File not found: {args.input_text}", file=sys.stderr)
        return 2
    if not os.path.isfile(args.prompts):
        print(f"ERROR: File not found: {args.prompts}", file=sys.stderr)
        return 2

    access_key = args.aws_access_key_id
    secret_key = args.aws_secret_access_key
    settings_region = None
    if not access_key or not secret_key or not args.region:
        if not os.path.isfile(db_path):
            print(f"ERROR: perceptor.db not found at {db_path}", file=sys.stderr)
            return 2
        access_key, secret_key = load_aws_creds_from_db(db_path)
        settings_region = load_setting_from_db(db_path, "AWS_REGION")

    if not args.region:
        args.region = settings_region or os.getenv("AWS_REGION", "us-east-1")

    with open(args.input_text, "r", encoding="utf-8") as f:
        input_text = f.read()
    prompts = load_prompts(args.prompts)

    session = boto3.Session(
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name=args.region,
    )
    bedrock = session.client("bedrock-runtime")

    payload = build_messages(input_text, prompts)
    if "maxTokens" not in payload["inferenceConfig"]:
        payload["inferenceConfig"]["maxTokens"] = args.max_tokens
    if "temperature" not in payload["inferenceConfig"]:
        payload["inferenceConfig"]["temperature"] = args.temperature
    if "topP" not in payload["inferenceConfig"]:
        payload["inferenceConfig"]["topP"] = args.top_p

    print(f"Invoking Bedrock model: {args.model_id}")
    response = bedrock.invoke_model(
        modelId=args.model_id,
        contentType="application/json",
        accept="application/json",
        body=json.dumps(payload),
    )

    body = response.get("body")
    if hasattr(body, "read"):
        body = body.read()
    if isinstance(body, bytes):
        body = body.decode("utf-8", errors="replace")
    response_json = json.loads(body) if isinstance(body, str) else body

    output_text = extract_text(response_json).strip()
    if output_text and not output_text.endswith("\n"):
        output_text += "\n"

    atomic_write_text(args.out, output_text)
    print(f"Wrote CSV to: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

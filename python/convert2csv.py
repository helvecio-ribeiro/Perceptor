#!/usr/bin/env python3
import argparse
import csv
import datetime as dt
import os
import sys
from decimal import Decimal
from pathlib import Path

import openpyxl
import xlrd


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Convert the first worksheet in an Excel file to CSV."
    )
    parser.add_argument("input_excel", help="Path to the input Excel file (.xlsx or .xls)")
    parser.add_argument(
        "--out",
        default=None,
        help="Write CSV to this file. Default: same path/name as input with .csv extension",
    )
    return parser.parse_args()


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


def default_output_path(input_excel: str) -> str:
    source = Path(input_excel)
    return str(source.with_suffix(".csv"))


def ensure_parent_dir(path_value: str) -> None:
    parent = os.path.dirname(os.path.abspath(path_value))
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)


def normalize_value(value):
    if value is None:
      return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat(sep=" ") if hasattr(value, "isoformat") else str(value)
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return format(value, ".15g")
    return str(value)


def read_xlsx_rows(path_value: str):
    workbook = openpyxl.load_workbook(path_value, read_only=True, data_only=True)
    try:
        worksheet = workbook.worksheets[0]
        for row in worksheet.iter_rows(values_only=True):
            yield [normalize_value(cell) for cell in row]
    finally:
        workbook.close()


def read_xls_rows(path_value: str):
    workbook = xlrd.open_workbook(path_value)
    worksheet = workbook.sheet_by_index(0)
    for row_idx in range(worksheet.nrows):
        yield [normalize_value(worksheet.cell_value(row_idx, col_idx)) for col_idx in range(worksheet.ncols)]


def iter_excel_rows(path_value: str):
    suffix = Path(path_value).suffix.lower()
    if suffix in {".xlsx", ".xlsm", ".xltx", ".xltm"}:
        yield from read_xlsx_rows(path_value)
        return
    if suffix in {".xls", ".xlx"}:
        yield from read_xls_rows(path_value)
        return
    raise ValueError("Unsupported Excel file type. Use .xlsx or .xls")


def trim_trailing_empty_rows(rows):
    trimmed = list(rows)
    while trimmed and not any(cell != "" for cell in trimmed[-1]):
        trimmed.pop()
    return trimmed


def trim_trailing_empty_cells(row):
    trimmed = list(row)
    while trimmed and trimmed[-1] == "":
        trimmed.pop()
    return trimmed


def main() -> int:
    args = parse_args()
    input_excel = resolve_path(args.input_excel)
    output_csv = resolve_path(args.out) if args.out else default_output_path(input_excel)

    if not os.path.isfile(input_excel):
        print(f"ERROR: File not found: {input_excel}", file=sys.stderr)
        return 2

    try:
        rows = trim_trailing_empty_rows(iter_excel_rows(input_excel))
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    ensure_parent_dir(output_csv)

    with open(output_csv, "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        for row in rows:
            writer.writerow(trim_trailing_empty_cells(row))

    print(f"Resolved Input: {input_excel}")
    print(f"Wrote CSV to: {output_csv}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

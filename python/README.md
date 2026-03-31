# Python Scripts

This folder holds Python scripts used by Versa tasks to execute service workflows.

- Add new scripts here and reference them in task parameters.
- Keep filenames simple (no spaces) to avoid argument parsing issues.
- Use the venv at `python/.venv` and list dependencies in `python/requirements.txt`.
- Recommended engine spawn: `scripts/python-venv-wrapper.sh`
- If the first parameter is a bare filename, the wrapper resolves it under `python/`.
- UI image-template matching for `clickImage` uses `ui_flow_matcher.py` with `opencv-python-headless` and `numpy`
- The matcher is called by both preview and runtime playback when a flow contains `clickImage` steps

## Quick Start

```bash
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements.txt
```

For image-template matching on Linux or EC2, keep using the headless package from `requirements.txt`. Do not install desktop OpenCV variants.

Example task parameters:

```
textract.py --arg value
```

## Excel To CSV

`convert2csv.py` converts the first worksheet in an Excel file into a CSV file.

Behavior:
- supports `.xlsx` and `.xls`
- also accepts `.xlsm`, `.xltx`, and `.xltm`
- writes the CSV beside the input file by default
- if a bare filename is provided during a Versa task run, it is resolved under that run's working directory (`logs/tmp/run_<RUN_ID>/`)

Examples:

```bash
convert2csv.py workbook.xlsx
```

This writes `workbook.csv` next to the resolved input file.

```bash
convert2csv.py workbook.xlsx --out normalized.csv
```

## AWS Credentials

`textract.py` reads AWS credentials from the encrypted settings table:

- `AWS_KEY`
- `AWS_SECRET`

It requires `ENCRYPTION_KEY` in the environment to decrypt values. You can
override credentials via CLI flags if needed.

`textract.py` also defaults:
- `AWS_BUCKET` for the S3 upload bucket (if `--bucket` is omitted)
- `AWS_REGION` for the region (if `--region` is omitted)

## Nova Lite

`nova_lite.py` accepts:
- input text file
- prompts JSON file (system/instructions/output_format). If a bare filename is given, it is resolved under `prompts/`.
- output CSV file
It will default to `AWS_REGION` from settings/env if `--region` is omitted.

Example task parameters:

```
nova_lite.py extracted.txt prompts.json --out results.csv
```

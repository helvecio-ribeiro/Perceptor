# Python Scripts

This folder holds Python scripts used by Perceptor tasks to execute service workflows.

- Add new scripts here and reference them in task parameters.
- Keep filenames simple (no spaces) to avoid argument parsing issues.
- Use the venv at `python/.venv` and list dependencies in `python/requirements.txt`.
- Recommended engine spawn: `scripts/python-venv-wrapper.sh`
- If the first parameter is a bare filename, the wrapper resolves it under `python/`.

## Quick Start

```bash
python3 -m venv python/.venv
python/.venv/bin/pip install -r python/requirements.txt
```

Example task parameters:

```
textract.py --arg value
```

## AWS Credentials

`textract.py` reads AWS credentials from the encrypted settings table:

- `AWS_KEY`
- `AWS_SECRET`

It requires `ENCRYPTION_KEY` in the environment to decrypt values. You can
override credentials via CLI flags if needed.

## Nova Lite

`nova_lite.py` accepts:
- input text file
- prompts JSON file (system/instructions/output_format). If a bare filename is given, it is resolved under `prompts/`.
- output CSV file

Example task parameters:

```
nova_lite.py extracted.txt prompts.json --out results.csv
```

# Versa Engine Scripts

This folder contains wrapper scripts and helper executables used by task engines.

## Included Wrappers

### Bash Wrapper

File:
- `scripts/bash-wrapper.sh`

Use it when an engine needs shell syntax such as:
- pipes
- redirects
- globs
- chained commands

Suggested engine setup:
- Name: `Bash`
- Spawn: `scripts/bash-wrapper.sh`

Task parameters:
- a single shell command string

### Puppeteer Wrapper

File:
- `scripts/puppeteer-wrapper.sh`

Suggested engine setup:
- Name: `Puppeteer`
- Spawn: `scripts/puppeteer-wrapper.sh`

It delegates to:
- `scripts/puppeteer-runner.js`

## Puppeteer Setup

Install the local `scripts/` dependencies:

```bash
cd scripts
npm install
cd ..
```

Install FFmpeg separately if video recording is required.

## Puppeteer Flow Paths

Current resolution behavior:

- `my-flow.json` -> resolved under `ui_flows/`
- `ui_flows/my-flow.json` -> resolved from project root
- any path with a directory component -> resolved from project root

Recommended task parameter examples:

```text
my-flow.json
```

```text
ui_flows/my-flow.json
```

## Puppeteer Outputs

When run inside Versa:

- `logs/run_<id>.log`
- `logs/run_<id>_replay*.mp4`
- `logs/run_<id>_error-step-*.png`

When run manually:

- `replay-<timestamp>.mp4`
- `error-step-<n>-<timestamp>.png`

Downloads go to:

```text
logs/tmp
```

## Additional Step Types Used By UI Flows Beta

`scripts/puppeteer-runner.js` currently supports these Versa-added step types:

- `clickElement`
- `clickImage`
- `pressKey`
- `waitForElement` with `match` and `value`
- `scrollToElement`
- `scrollPage`

That support exists so flows created in UI Flows Beta can replay without needing Chrome Recorder parity for every step.

## Shared DOM Action Layer

Recorder preview and runtime playback now share DOM-targeting behavior through:

- `lib/ui-flow-dom-actions.cjs`

That module is used for:

- recorded selector waits
- recorded selector changes
- `clickElement`
- `waitForElement`
- `assertElement`
- `scrollToElement`
- `pressKey`

When changing recorder target resolution or playback click behavior, update the shared module first rather than duplicating logic in both callers.

## Python Wrapper

File:
- `scripts/python-venv-wrapper.sh`

Use it when task scripts should run from `python/.venv`.

The companion doc is:
- `python/README.md`

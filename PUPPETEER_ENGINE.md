# Puppeteer Engine Guide

## Purpose

The Puppeteer engine replays flow JSON and can record video plus failure screenshots.

Primary files:
- `scripts/puppeteer-wrapper.sh`
- `scripts/puppeteer-runner.js`

## Install

```bash
cd scripts
npm install
cd ..
```

Install FFmpeg separately if you want video recording.

## Engine Configuration

Create an engine record with:

- Name: `Puppeteer`
- Spawn: `scripts/puppeteer-wrapper.sh`

## Flow File Location

The current runner resolves paths like this:

- if the task parameter includes a directory, that path is resolved from the project root
- if the task parameter is only a filename, it is resolved under `ui_flows/`

Examples:

```text
my-flow.json
ui_flows/my-flow.json
```

Both are valid if the file exists.

## Task Parameters

Task parameters should be the flow JSON path only.

Example:

```text
my-flow.json
```

## Runtime Outputs

### When run from a Versa job

Outputs go to `logs/`:

- run log: `logs/run_<runId>.log`
- replay video: `logs/run_<runId>_replay.mp4`
- additional replay videos: `logs/run_<runId>_replay_2.mp4`, etc.
- failure screenshots: `logs/run_<runId>_error-step-*.png`

### When run manually outside a Versa job

Outputs go to the project root:

- `replay-<timestamp>.mp4`
- `error-step-<n>-<timestamp>.png`

## Downloads

The runner configures the browser download directory as:

```text
logs/tmp
```

## Macro Substitution

Flow JSON values can reference encrypted settings with:

```text
{SETTING_KEY}
```

The runner loads values from `perceptor.db` and replaces those tokens before replay.

## Wait Step Timeout Override

Example:

```json
{
  "type": "waitForElement",
  "selectors": [["aria/My element"]],
  "timeoutMs": 30000
}
```

## Notes

- the old instruction to store flows in `scripts/` is stale
- `ui_flows/` is the default location for bare filenames
- job-triggered video output does not go to the project root

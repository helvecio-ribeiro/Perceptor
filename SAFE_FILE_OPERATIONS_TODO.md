# Safe File Operations TODO

## Status Notes

- Versa now uses per-run working directories and exposes `{RUN_TEMP_DIR}` and `{ETC_DIR}` as built-in runtime variables.
- That change reduced accidental path leakage, but it did not make raw shell engines safe.
- This TODO is still valid and is the next logical step if we want to reduce reliance on `Cmd` for routine file chores.

## Goal

Reduce reliance on raw `Cmd` tasks for routine file handling by introducing a safer reusable engine, tentatively called `File Operation`.

This should become the default path for common file chores such as:

- checking whether a file exists
- listing files
- reading text files
- deleting files within approved roots
- later, moving or copying files

## Why

Current `Cmd` tasks run shell commands and remain intentionally unsafe, even with the new per-run working directory.

Most current `Cmd` usage in the database is not actually general shell automation. It is mostly:

- file cleanup
- file existence checks
- file listing
- file content reads

Those are better served by structured engines with path validation and better logs.

## Proposed Engine

Add a `File Operation` engine with structured parameters.

Suggested v1 operations:

- `exists`
- `list`
- `read_text`
- `delete`

Suggested later operations:

- `move`
- `copy`

## Path Rules

Restrict file access to approved roots only.

Initial allowed roots:

- `{RUN_TEMP_DIR}`
- `{ETC_DIR}`

Potential later root:

- configurable shared data root

## Current Task Audit

### Strong migration candidates

These current `Cmd` tasks can be replaced directly by `File Operation`:

- task `179` `Clear downloaded PDFs`
- task `181` `List PDFs`
- task `177` `Delete PDFs`
- task `178` `3 retries`
- task `196` `Delete result files`
- task `198` `Check if the PDF was actually downloaded`
- task `200` `Make sure that the text exists`
- task `202` `Double check that the CSV exists`
- task `204` `Check if file exists`

### Maybe replace later

These are not file operations, but could move to a safer structured engine later:

- task `174` `Echo first variable`
- task `175` `Echo second variable`

Possible future engine:

- `Text Output`
- or `Log Value`

### Demo / exploratory tasks

These do not represent a good production pattern:

- task `26` `List directory`
- task `27` `list root`

## Suggested Migration Path

### Phase 1

Implement `File Operation` with:

- `exists`
- `list`
- `read_text`
- `delete`

### Phase 2

Update sample jobs to use `File Operation` instead of `Cmd` for routine file handling.

### Phase 3

Position raw `Cmd` as an advanced or privileged engine, not the recommended default for file workflows.

## Editor Requirements

The Job Editor should provide guided helpers for `File Operation`.

Suggested helper fields by operation:

### `exists`

- path

### `list`

- directory
- optional pattern

### `read_text`

- path

### `delete`

- directory or path
- optional pattern

The helper should follow the design system and support:

- guided mode
- raw mode
- edit hydration

## Logging Expectations

`File Operation` should produce clearer logs than shell commands.

Examples:

- file found / not found
- number of files listed
- number of files deleted
- bytes or lines read for text reads

## Recommendation

Implement this after the current higher-priority fixes are complete.

This is the most direct path to reducing unsafe `Cmd` usage without losing workflow flexibility.

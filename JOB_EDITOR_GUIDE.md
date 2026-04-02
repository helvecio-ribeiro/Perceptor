# Job Editor Guide

## Current UI

The job editor is a dedicated page inside the SPA, not a modal.

It is rendered from:
- `public/index.html`
- `public/app.js`

The page now follows the shared header pattern:

- `Job Editor` is rendered as an `h3`
- `Export PDF` appears as an icon-only header action only when editing an existing job
- `Tasks` has its own inline `+` action beside the section title

## Job Fields

The editor currently saves:

- `name`
- `description`
- `owner`
- `status`
- `additional_notification_recipients`
- `email_failures_only`
- `tasks`

Owner is stored as a user ID, not a free-form text name.

## Task Fields

Each task currently uses:

- `name`
- `description`
- `engine_id`
- `parameters`
- `output_to`
- `max_retries`

`task_order` is assigned from the task list order when the job is saved.

## Editor Behavior

- tasks can be added, removed, and reordered
- engines are loaded from `/api/engines?all=true`
- supported engines now expose parameter helpers directly inside the task card
- the parameters row includes:
  - a `variables` reference link
  - a single `wiz` / `raw` mode button for supported engines
- parameters are still stored in `tasks.parameters` as either:
  - a string
  - a JSON object that is stringified on save
- each task now also stores execution metadata:
  - `qualifier_type`
  - `qualifier_source`
  - `input_mapping`
- `output_to` is optional
- `max_retries` defaults to `0`

## Execution Qualifiers

Each task now includes an `Execution` section.

- `Run once` keeps the original sequential behavior
- `For Each Item in` repeats the task once per item resolved from the source expression

Qualifier sources are source-agnostic. The editor accepts:

- multiline text
- a text file path
- macro-backed values like `{TASK_OUTPUT}`, `{TASK_FILE}`, or a setting token

At runtime, each non-empty line becomes one item and the repeated execution receives:

- `{ITEM}` for the current line value
- `{ITEM_INDEX}` for the zero-based iteration index

## Engine-aware Parameter Helpers

### Python

- data source: `GET /api/task-helpers/python-scripts`
- lets the operator choose a `.py` file from `python/`
- allows additional parameters after the script selection
- serializes back into the existing string parameter format

### Puppeteer

- data source: `GET /api/task-helpers/ui-flows`
- lets the operator choose a saved flow from `ui_flows/`
- allows optional extra runner parameters
- serializes back into the existing string parameter format

### Database Query

- data source: `GET /api/task-helpers/dynamic-tables`
- provides a structured builder for:
  - `select`
  - `insert`
  - `update`
  - `delete`
  - `upload`
- serializes back into the same JSON query object expected by the runtime
- uses raw mode automatically when the stored query contains advanced fields outside the supported helper subset
- use `upload` for CSV-file imports
- use `insert` only when the task already has explicit field values to write

### Run Job

- data source: `GET /api/task-helpers/jobs`
- lets the operator choose another Versa job as the child target
- supports input mapping so the parent task can pass values like `{ITEM}` into the child run
- enqueues the child as a first-class run in the global FIFO run queue
- pauses the parent run until the child completes or times out
- child-run concurrency is ultimately constrained by the `MAX_JOB_RUNNERS` setting
- stores child input values in `run_inputs` so child tasks can reference them with tokens like `{FILE_PATH}`
- loop-qualified `Run Job` tasks persist progress in `run_task_state` so recovery can resume at the next child item

### HTTP Request

- provides a structured builder for:
  - HTTP method
  - URL
  - headers
  - payload
  - timeout
  - response format
  - `Trust CA certificate`
- serializes back into the JSON object expected by the runtime
- supports header and payload values with `{SETTING_KEY}` and other runtime macros
- redacts secret-style headers such as `Authorization` in run logs
- does not log response bodies by default

## Edit / Rehydrate Rules

- reopening a saved job hydrates helper state from the current `task.parameters` value
- if a valid parameter set is too advanced for a helper, the editor keeps that task in raw mode
- helper-only UI state is not saved with the job payload

## Variables Reference

The parameters row now includes a `variables` link.

It opens a compact modal that documents and, in raw mode, can insert:

- `{SETTING_KEY}` values sourced from the Settings table
- `{TASK_OUTPUT}` for the previous successful task's stdout text
- `{TASK_FILE}` for the previous successful task's resolved `output_to` path
- `{RUN_TEMP_DIR}` for the current run working directory
- `{ETC_DIR}` for the shared `etc/` directory
- `{ITEM}` and `{ITEM_INDEX}` for loop-qualified task executions

Insertion is only enabled when the current task is in raw mode, so guided helpers cannot drift out of sync.

## Save Behavior

Jobs are created and updated through `routes/jobs.js`.

On save:
- the job row is inserted or updated
- existing tasks are replaced on update
- each task is inserted with its current index as `task_order`

## PDF Export

The editor can export a PDF summary using:

```text
POST /api/jobs/pdf
```

Implementation:
- generated in `routes/jobs.js`
- uses `pdfkit`
- triggered from the icon-only export action in the editor header when an existing job is open

## Output Files

If a task sets `output_to`:
- absolute paths are used as-is
- relative paths resolve under that run's working directory at execution time in `scheduler.js`
- task processes start with `cwd = logs/tmp/run_<RUN_ID>/`
- `{RUN_TEMP_DIR}` resolves to `.` inside task parameters so shell-style paths stay concise
- `{ETC_DIR}` resolves to the shared `etc/` directory from the current run folder

This resolution does not happen in the job save API itself.

## Example Task Payload

```json
{
  "name": "Export products",
  "description": "Run a dynamic-table query and write the CSV output",
  "engine_id": 3,
  "parameters": "{\n  \"operation\": \"select\",\n  \"table\": \"products\"\n}",
  "output_to": "products.csv",
  "max_retries": 0
}
```

## Notes

- There is no standalone tasks page
- The old `agent` terminology is stale; the implementation uses engines
- During execution, task parameters can use:
  - `{TASK_OUTPUT}` for the previous successful task's stdout
  - `{TASK_FILE}` for the previous successful task's resolved `output_to` path
  - `{RUN_TEMP_DIR}` for the current run working directory
  - `{ETC_DIR}` for the shared `etc/` directory
- The first task in a job cannot use `{TASK_OUTPUT}` or `{TASK_FILE}` because there is no earlier task in that run
- Validation requires:
  - job name
  - job description
  - owner
  - at least one task

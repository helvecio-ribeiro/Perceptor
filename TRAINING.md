# Versa Training Guide

This document is a compact implementation-backed guide for working on the current Versa codebase.

## What Versa Is

Versa is an HTTPS Express application with a vanilla JavaScript SPA frontend and a SQLite database. It manages:

- users and approval/auth
- jobs with ordered tasks
- engines that define task spawn commands
- runs, scheduling, retries, and logs
- dynamic SQLite tables created from spreadsheet uploads
- file-backed prompts and Puppeteer flow definitions
- a Beta recorder backend used by the UI Flows creation flow

## Core Runtime

### Server

- Entry point: `server.js`
- HTTPS only, listens on `3000`
- Starts `scheduler.startScheduler()` after server boot
- Hosts a WebSocket server for connected-user count
- Captures console output into rotating `logs/server.log*`

### Database

- File: `perceptor.db`
- Schema/migrations: `db.js`
- Uses `better-sqlite3`
- Migration style is `CREATE TABLE IF NOT EXISTS` plus many `ALTER TABLE ... ADD COLUMN` calls wrapped in `try/catch`

### Scheduler

- File: `scheduler.js`
- `processScheduledRuns()` every 10 seconds
- `processWaitingRuns()` every 5 seconds
- `processRunQueue()` every 5 seconds
- Recovers runs left in `started` or `running`
- Writes one log file per run: `logs/run_<id>.log`
- Handles retries and repeat scheduling
- Uses one FIFO run queue for both regular runs and child runs
- Run concurrency is controlled by the `MAX_JOB_RUNNERS` setting
- The scheduler prevents two runner slots from picking the same run at the same time

## Main Route Areas

- `routes/auth.js`
  - signup/login/logout
- `routes/jobs.js`
  - job CRUD
  - nested task persistence
  - PDF export with `pdfkit`
- `routes/runs.js`
  - run CRUD
  - repeat fields are stored on create
  - aborted status can trigger notification
- `routes/dynamic-tables.js`
  - upload/preview/create-table
  - row CRUD
  - unified engine query endpoint
- `routes/layouts.js`
  - metadata for dynamic tables
- `routes/files.js`
  - CRUD for `prompts/` and `ui_flows/`
- `routes/ui-flows-beta.js`
  - Puppeteer-backed recording session APIs

## Frontend Structure

- `public/index.html`
  - shell
  - dashboard
  - job editor page
  - page mounts for component views
- `public/app.js`
  - routing
  - fetch helpers
  - data grids
  - charts
  - page-specific UI logic
- `public/components/*/view.html`
  - HTML fragments loaded by the SPA

## Current Product Behavior

### Job Editor

- Dedicated page, not a modal
- Tasks use `engine_id`, not a free-form `agent`
- Task fields:
  - `name`
  - `description`
  - `engine_id`
  - `parameters`
  - `output_to`
  - `max_retries`
- Task parameters are now engine-aware for:
  - `Python`
  - `Puppeteer`
  - `Database Query`
  - `HTTP Request`
- Helper option data comes from `routes/task-helpers.js`
- Helpers must round-trip existing saved values; unsupported advanced values stay in raw mode
- Task parameters now also support run-scoped execution macros:
  - `{TASK_OUTPUT}` for the previous successful task's stdout
  - `{TASK_FILE}` for the previous successful task's resolved `output_to` path
  - `{RUN_TEMP_DIR}` for the current run working directory
  - `{ETC_DIR}` for the shared `etc/` directory
- Tasks now support execution qualifiers:
  - `none`
  - `for_each_item`
- `for_each_item` resolves a source into newline-delimited items and exposes:
  - `{ITEM}`
  - `{ITEM_INDEX}`
- `Run Job` is now a first-class engine that creates child runs in the shared FIFO run queue
- `HTTP Request` is now a first-class engine for structured API/webhook calls
- HTTP URL, header values, and payload strings all pass through the same macro substitution path used by other task parameters
- the HTTP helper also exposes a per-request `Trust CA certificate` toggle for environments where Node TLS trust differs from `curl`
- Child run inputs are persisted in `run_inputs`
- Parent runs yield while waiting on child runs instead of executing them inline
- Waiting parents use `JOB_RUNNING_TIMEOUT` from Settings, default `900` seconds
- Overall queue throughput is bounded by `MAX_JOB_RUNNERS`
- Loop-qualified `Run Job` progress is persisted in `run_task_state`

### Runs

- Run statuses:
  - `scheduled`
  - `started`
  - `running`
  - `finished`
  - `error`
  - `aborted`
- Repeats support:
  - `minutes`
  - `hours`
  - `days`
  - `weeks`
- Repeat continues after `finished` and `error`
- `aborted` does not repeat

### Dynamic Table Query API

Endpoint:

```text
POST /api/dynamic-tables/api/query
```

Operations:
- `select`
- `insert`
- `update`
- `delete`
- `upload`

Practical note:
- `upload` is the file-import path for CSV rows
- `insert` is for explicit value objects, not raw CSV lines

Important limitation:
- table and column names are sanitized to simple identifiers
- current implementation does not support arbitrary SQL expressions or alias syntax in `columns`

### Files and Flows

- Prompt files live in `prompts/`
- Puppeteer flow JSON lives in `ui_flows/`
- `scripts/puppeteer-runner.js` resolves bare flow filenames under `ui_flows/`
- The `UI Flows` add action now routes into the Beta recorder flow first
- From that recorder-backed creation flow, users can switch back to the legacy large JSON modal with the inline `legacy editor` link

### UI Flows Beta Backend

- The user-facing navigation is centered on `UI Flows`
- New-flow creation now routes into the recorder-backed flow instead of a separate menu destination
- Admin-only backend behavior still applies
- Uses Puppeteer on the backend
- Grants geolocation permission per origin and reapplies it on main-frame navigation
- Supports action endpoints for:
  - `click`
  - `type`
  - `validate`
  - `wait-for`
  - `scroll-to`
  - `scroll`
  - `click-on`
  - `click-image`
- Typed action input supports:
  - `{SETTING_KEY}` macros from Settings
  - `{{KEY}}` special tokens that compile into `pressKey` steps
- Frontend currently uses a save modal rather than an always-open side panel
- The save modal can launch a live preview session that reuses the existing session polling flow and shows current screenshots plus step progress before returning to save
- Saving or overwriting a recorded flow triggers a delayed UI reset
- Saves output compatible with the file-backed `ui_flows/` model
- Reusable image templates are managed through the admin-only `Templates` page and stored as SQLite metadata plus `ui_flow_templates/` assets

### Puppeteer Runner Extensions

- `scripts/puppeteer-runner.js` supports additional step types beyond standard Recorder playback:
  - `clickElement`
  - `clickImage`
  - `pressKey`
  - `waitForElement` with `match` and `value`
  - `scrollToElement`
  - `scrollPage`
- The Beta recorder uses those step types when generating flows
- Preview and runtime DOM behavior is shared through `lib/ui-flow-dom-actions.cjs`
- Preview and runtime settle/timing behavior is shared through `lib/ui-flow-runtime-utils.cjs`

## Practical Editing Guidance

### When changing schema

- update `db.js`
- preserve the existing ALTER-based migration style
- think about existing databases, not just fresh installs

### When changing execution behavior

- review both `routes/runs.js` and `scheduler.js`
- verify log output paths
- verify email side effects

### When changing dynamic tables

- review:
  - upload preview flow
  - create-table path
  - row CRUD
  - engine query endpoint

### When changing UI Flows

- standard file CRUD lives in `routes/files.js`
- Beta recorder logic lives in `routes/ui-flows-beta.js`
- Beta template-library routes live in `routes/ui-flows-beta-image-templates.js`
- Beta step replay support lives in `scripts/puppeteer-runner.js`
- shared DOM replay logic lives in `lib/ui-flow-dom-actions.cjs`
- template promotion from temporary captures into the reusable library lives in `lib/ui-image-template-store.js`
- update the shared module first when changing target resolution or click semantics

## Useful Paths

- Server: `server.js`
- Scheduler: `scheduler.js`
- DB: `db.js`
- Jobs: `routes/jobs.js`
- Runs: `routes/runs.js`
- Dynamic tables: `routes/dynamic-tables.js`
- UI Flows Beta: `routes/ui-flows-beta.js`
- Frontend: `public/app.js`

## Related Docs

- [README.md](README.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [JOB_EDITOR_GUIDE.md](JOB_EDITOR_GUIDE.md)
- [REPEAT_RUNS_FEATURE.md](REPEAT_RUNS_FEATURE.md)
- [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md)
- [PUPPETEER_ENGINE.md](PUPPETEER_ENGINE.md)

# Versa MVP

Versa is a Node.js + Express + SQLite application for managing jobs, executing ordered tasks, importing spreadsheet data into dynamic SQLite tables, and monitoring runs through a vanilla JavaScript SPA.

## Quick Start

```bash
npm install
cd scripts && npm install && cd ..
npm start
```

Open `https://localhost:3000`.

Notes:
- The server expects `server.key` and `server.cert` in the project root.
- `npm start` launches `start.js`, which always starts the app and also starts MailDev when `SMTP_HOST=localhost`.
- Puppeteer flows require the `scripts/` dependencies and FFmpeg.
- Python task scripts can use `python/.venv` through `scripts/python-venv-wrapper.sh`.
- In local development, Versa can auto-create `.dev-secrets.json` if `ENCRYPTION_KEY` or `SESSION_SECRET` are not set.

## Runtime Overview

### Backend
- `server.js` runs an HTTPS Express server on port `3000`
- `scheduler.js` handles scheduled runs, run-queue processing, retries, crash recovery, child-run waiting, and run logs
- `db.js` creates tables and applies ALTER-based migrations
- `emailer.js` sends completion emails
- `routes/ui-flows-beta.js` provides the Beta recorder backend using Puppeteer
- `routes/ui-flows-beta-image-templates.js` provides the reusable template-library routes mounted under `/api/ui-flows-beta/image-templates`
- `routes/task-helpers.js` provides job-editor helper data for Python scripts, UI flows, and dynamic tables

### Frontend
- `public/index.html` is the SPA shell
- `public/app.js` loads component views, renders grids/charts, and drives the job editor, runs UI, layouts UI, prompts/UI flows pages, and the recorder-backed UI Flows creation flow
- `public/components/*/view.html` contains the page-level HTML fragments

### Data and Files
- SQLite database: `perceptor.db`
- Run logs and generated assets: `logs/`
- Run-scoped working directories: `logs/tmp/run_<RUN_ID>/`
- Shared job data bucket: `etc/`
- Prompt files: `prompts/`
- Puppeteer flow files: `ui_flows/`

## Current Features

### Jobs and Tasks
- Jobs contain ordered tasks stored in `tasks.task_order`
- The job editor is a dedicated page, not a modal
- The task editor now provides engine-aware parameter helpers for:
  - `Python`
  - `Puppeteer`
  - `Database Query`
  - `HTTP Request`
- Supported helpers open automatically when the matching engine is selected and still allow a raw fallback for advanced values
- The `Parameters` row exposes:
  - a `variables` link for reusable settings and previous-task tokens
  - a single `wiz` / `raw` mode button for supported helpers
- Each task also exposes an `Execution` section:
  - `Run once`
  - `For Each Item in`
- Each task stores:
  - `name`
  - `description`
  - `engine_id`
  - `parameters`
  - `qualifier_type`
  - `qualifier_source`
  - `input_mapping`
  - `output_to`
  - `max_retries`
- During run execution, task parameters can also reference the previous successful task in the same run with:
  - `{TASK_OUTPUT}` for captured stdout text
  - `{TASK_FILE}` for the previous task's resolved `output_to` file path
- Built-in runtime path variables:
  - `{RUN_TEMP_DIR}` for the current run working directory
  - `{ETC_DIR}` for the shared `etc/` directory
- Qualifier-driven iterations also expose:
  - `{ITEM}`
  - `{ITEM_INDEX}`
- `Run Job` is available as an engine for child-run orchestration and can map parent values into child run inputs
- Child input mapping values are stored in `run_inputs`
- Loop-qualified `Run Job` tasks persist iteration progress in `run_task_state`
- Job PDF export is available at `POST /api/jobs/pdf` and is generated with `pdfkit`

### Runs and Scheduling
- Runs can start immediately or be scheduled for later
- The Runs page outcome chart now defaults to the last 20 completed runs across all jobs
- When a job is selected, the outcome chart shows up to 20 completed runs for that job
- When `From run #` is provided for a selected job, the outcome chart shows up to 20 runs starting at that run id
- Scheduler polling:
  - scheduled-run scan every 10 seconds
  - waiting-parent scan every 5 seconds
  - run-queue processing every 5 seconds
- Versa now uses one FIFO run queue for both:
  - regular runs
  - child runs triggered by `Run Job`
- Run concurrency is controlled by `MAX_JOB_RUNNERS`
  - default `1`
  - each runner consumes from the same FIFO queue
  - one run is never processed by more than one runner at the same time
- Run status flow:
  - `scheduled -> started -> running -> finished|error|aborted`
- Parent runs that trigger child jobs now yield back to the queue while waiting for the child run to finish
- Child-run waiting uses the `JOB_RUNNING_TIMEOUT` setting, default `900` seconds
- Repeating runs support:
  - `minutes`
  - `hours`
  - `days`
  - `weeks`
- Repeat scheduling happens after `finished` and `error` runs; `aborted` runs do not repeat
- The next repeated run is calculated from the current run's `scheduled_time`, with fallback to `start_datetime` and then `now`
- Crash recovery rebuilds runnable runs for records left in `started` or `running`

### Retries
- Each task can set `max_retries`
- `max_retries` means retries after the first attempt
- Retry delay is fixed at 5 seconds
- Retry state is in memory only; it is not persisted across restarts
- Run-scoped task outputs for `{TASK_OUTPUT}` and `{TASK_FILE}` are persisted per run so later tasks in the same run can still resolve them correctly
- Tasks now execute with their working directory set to that run's `logs/tmp/run_<RUN_ID>/` folder

### Dynamic Tables
- Admins can upload `.xlsx`, `.xls`, and `.csv` files
- Upload flow:
  - parse first sheet
  - infer column types
  - preview rows and schema
  - rename or remove columns before create
  - create a new SQLite table and register it in `layouts`
- Created tables include:
  - `id` primary key
  - imported columns
  - audit columns when not already present:
    - `created_date`
    - `modified_date`
    - `modified_by`
- Row CRUD is available through `/api/dynamic-tables/:tableName` endpoints
- The table view now also supports exporting all current rows to CSV from the UI
- CSV export is served by `GET /api/dynamic-tables/:tableName/export.csv`

### Database Query Engine
- Full documentation:
  - [`DATABASE_QUERY_ENGINE_GUIDE.md`](./DATABASE_QUERY_ENGINE_GUIDE.md)
- Engine tasks can call the unified endpoint:
  - `POST /api/dynamic-tables/api/query`
- Supported operations:
  - `select`
  - `insert`
  - `update`
  - `delete`
  - `upload`
- Practical usage:
  - use `insert` when the task already has explicit field values
  - use `upload` when importing rows from a CSV file
  - `upload` skips the header row and can auto-fill audit columns like `created_date`, `modified_date`, and `modified_by`
- Important implementation limits:
  - identifiers are sanitized to letters, numbers, and underscores
  - omit `columns` to select `*`
  - if `columns` is provided, use only simple column names
  - SQL expressions, aliases, and dotted identifiers are not supported by the current sanitization logic
- For `upload`, `source` can be:
  - a bare filename resolved from the current run working directory
  - a relative path under `{RUN_TEMP_DIR}`
  - relative paths that stay within the run-scoped working directory

### File-backed Editors
- `routes/files.js` manages file CRUD for:
  - `prompts/`
  - `ui_flows/`
- The UI uses this for the Prompts and UI Flows pages
- In `UI Flows`, clicking `+` now opens the Beta recorder as the default creation flow
- The recorder-backed flow exposes an inline `legacy editor` link that returns to the existing large JSON modal for manual flow creation

### Puppeteer Engine
- Engine spawn should point to:
  - `scripts/puppeteer-wrapper.sh`
- Bare flow filenames resolve under `ui_flows/`
- The runner supports both standard Recorder steps and Versa-added recorder step types:
  - `clickElement`
  - `clickImage`
  - `pressKey`
  - `waitForElement` by match/value
  - `scrollToElement`
  - `scrollPage`
- Preview and runtime now share the same DOM action helpers through `lib/ui-flow-dom-actions.cjs` for:
  - recorded selector resolution
  - `clickElement`
  - `waitForElement`
  - `assertElement`
  - `scrollToElement`
  - `pressKey`
- Preview and runtime also share the same post-step settle behavior through `lib/ui-flow-runtime-utils.cjs`
- Job-triggered outputs are written to `logs/`:
  - `run_<id>.log`
  - `run_<id>_replay*.mp4`
  - `run_<id>_error-step-*.png`
- Downloaded and intermediate task files now default to the run-scoped working directory:
  - `logs/tmp/run_<id>/`
- Standalone manual runs write replay files to the project root

### UI Flows Creation Flow
- `UI Flows` remains the main user-facing page
- Creating a new flow now routes into the recorder-backed experience
- The recorder backend lives at `/api/ui-flows-beta`
- Admins can browse the reusable image-template library from the `Templates` sidebar page, where descriptions can be edited and templates can be deleted
- It uses Puppeteer to open a page, capture screenshots, and build/edit steps
- It also grants geolocation permission per origin and reapplies it on main-frame navigation, matching the playback runner behavior
- Available direct actions currently include:
  - click on preview
  - type
  - clear+type
  - validate by text, id, or class
  - wait for by text, id, or class
  - scroll to element
  - scroll page by direction and pixel delta
  - click on element by text, id, or class
  - click on image using a reusable template from the template library
- The action strip now renders as a responsive icon-and-label toolbar instead of plain text buttons
- When typing into the recorder input, entering `{` opens a settings-key picker sourced from the Settings table
- When typing `{{`, the recorder opens a special-key picker for tokens such as `{{TAB}}`, `{{ENTER}}`, arrow keys, delete, and escape
- Selecting a key inserts `{SETTING_KEY}` into the input and keeps the macro token in the saved flow JSON
- Recorder typing and live preview resolve `{SETTING_KEY}` macros against the Settings table before sending text to the browser, matching runtime playback behavior
- In `Type` and `Clear + Type`, supported `{{KEY}}` tokens are compiled into recorded `pressKey` steps instead of literal text
- `Click Image` supports:
  - capturing a new image template from the live preview
  - saving it into the reusable template library with a required description
  - selecting an existing template by description from the library
- `Click Image` templates are stored as SQLite metadata plus image assets under `ui_flow_templates/`
- Promotion of temporary captures into the reusable library is centralized in `lib/ui-image-template-store.js`
- Stopping a recording opens a save modal that shows the recorded steps
- That save modal also has a `Preview` action that starts a live Puppeteer-backed preview session, shows execution screenshots and step progress in a preview modal, and returns to the save modal when the preview is closed
- Saving or overwriting a flow schedules a UI reset after a short delay
- Saves compatible flow JSON into `ui_flows/`
- There is no separate `UI Flows Beta` sidebar menu entry anymore

### Monitoring
- Dashboard charts use Chart.js loaded from CDN
- Server logs are captured in memory and also written to rotating files
- WebSocket connections are used to track connected-user count
- Runs UI can display:
  - run logs
  - replay videos
  - failure screenshots
  - a single-rail outcomes timeline with green/red status dots and click-through run access
- When the Runs page is filtered to a specific job:
  - admins can `Purge` older runs for that job up to a chosen run id
  - users can start a `Quick Run` from the filter row
- Queue depth shown in the UI reflects queued runs, not queued tasks

### Job Editor Variables
- Supported task engines expose a `wiz` helper mode and a `raw` mode in the job editor
- The `Parameters` row also includes a `variables` link
- That variables panel documents and can insert:
  - `{SETTING_KEY}` values from Settings
  - `{TASK_OUTPUT}` for the previous successful task stdout in the same run
  - `{TASK_FILE}` for the previous successful task `output_to` path in the same run
  - `{RUN_TEMP_DIR}` for the current run working directory
  - `{ETC_DIR}` for the shared `etc/` directory
- The editor blocks `{TASK_OUTPUT}` and `{TASK_FILE}` in the first task because no earlier task exists in that run
- The job editor header uses the shared page-header pattern, and the `Export PDF` action is an icon-only header control shown only when editing an existing job

## Project Structure

```text
.
├── server.js
├── start.js
├── scheduler.js
├── db.js
├── emailer.js
├── routes/
├── public/
├── scripts/
├── python/
├── prompts/
├── ui_flows/
├── logs/
└── static/
```

## Main API Areas

- `/api/auth`
- `/api/jobs`
- `/api/runs`
- `/api/engines`
- `/api/settings`
- `/api/analytics`
- `/api/layouts`
- `/api/dynamic-tables`
- `/api/files`
- `/api/ui-flows-beta`
- `/api/client-logs`
- `/api/connected-users`
- `/api/queue/status`
- `/api/logs`

Access notes:

- `/api/queue/status` is admin-only
- `/api/client-logs` requires login and is rate-limited
- `/api/connected-users` requires login

## Security Configuration

Required environment variables:

- `ENCRYPTION_KEY`
  - required in production for encrypted settings, scheduler macro decryption, the Puppeteer runner, and Python integrations that read credentials from the settings table
- `SESSION_SECRET`
  - required in production
  - if missing in development, Versa loads or creates a stable local value in `.dev-secrets.json`

Development note:

- if settings were still encrypted with the legacy built-in key, Versa migrates them to the active local key on startup

Additional security behavior:

- login, signup, and password-change endpoints are rate-limited
- session cookies are configured with:
  - `httpOnly`
  - `sameSite=lax`
  - bounded lifetime

### HTTP Request Engine

- Supports:
  - method
  - URL
  - headers
  - payload
  - timeout
  - response formatting
  - fail-on-non-2xx
  - per-request `Trust CA certificate`
- URL, header values, and payload values all support the normal `{SETTING_KEY}` and runtime macro substitution path
- Secret-style headers are redacted in logs
- Request URL and payload values are scrubbed from run logs so execution logs do not become a secret sink
- Response bodies are not logged by default
- Response size is capped to avoid unbounded memory use
- Outbound requests are allowed only when the destination matches the admin-managed `HTTP_REQUEST_ALLOWLIST` setting

Design decision:

- Versa intentionally keeps a human in the middle for outbound network access
- `HTTP_REQUEST_ALLOWLIST` is an explicit admin approval list, not an auto-discovered trust model
- if an admin allowlists a hostname, IP, or subnet, Versa treats that as a conscious operational decision and the accountable approval point
- this is a deliberate product choice: hard external-access decisions stay with humans, while the runtime enforces the boundaries they configure
- `trustCaCertificate` is also a deliberate internal-tool tradeoff
- when enabled for a request, Versa accepts the operational risk of skipping normal TLS certificate verification for that allowlisted destination
- this exists to support internal systems, self-signed certificates, and controlled non-public environments where the human operator is expected to make the trust decision explicitly

## Related Docs

- [docs/user/README.md](docs/user/README.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [JOB_EDITOR_GUIDE.md](JOB_EDITOR_GUIDE.md)
- [REPEAT_RUNS_FEATURE.md](REPEAT_RUNS_FEATURE.md)
- [TASK_RETRY_FEATURE.md](TASK_RETRY_FEATURE.md)
- [EXCEL_IMPORT_FEATURE.md](EXCEL_IMPORT_FEATURE.md)
- [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md)
- [DATABASE_QUERY_ENGINE_GUIDE.md](DATABASE_QUERY_ENGINE_GUIDE.md)
- [PUPPETEER_ENGINE.md](PUPPETEER_ENGINE.md)
- [scripts/README.md](scripts/README.md)
- [python/README.md](python/README.md)

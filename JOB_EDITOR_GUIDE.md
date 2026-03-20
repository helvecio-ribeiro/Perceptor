# Job Editor Guide

## Current UI

The job editor is a dedicated page inside the SPA, not a modal.

It is rendered from:
- `public/index.html`
- `public/app.js`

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
- parameters are stored as raw text unless they parse as JSON later
- `output_to` is optional
- `max_retries` defaults to `0`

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

## Output Files

If a task sets `output_to`:
- absolute paths are used as-is
- relative paths resolve under `logs/tmp/` at execution time in `scheduler.js`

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
- Validation requires:
  - job name
  - job description
  - owner
  - at least one task

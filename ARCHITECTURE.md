# Versa Architecture

## Runtime Topology

```text
Browser
  public/index.html
  public/app.js
  public/components/*/view.html
        |
        | HTTPS + JSON + session cookie
        v
server.js
  - Express routes
  - HTTPS listener on :3000
  - WebSocket server for connected-user count
  - rotating server log stream
  - scheduler.startScheduler()
        |
        +--> scheduler.js
        |     - scheduled-run polling
        |     - task queue
        |     - retries
        |     - run logs
        |     - repeat scheduling
        |
        +--> emailer.js
        |
        +--> routes/ui-flows-beta.js
        |     - admin-only Puppeteer recorder backend
        |
        +--> routes/ui-flows-beta-image-templates.js
        |     - reusable image-template library routes
        |
        +--> lib/ui-flow-dom-actions.cjs
        |     - shared DOM target resolution and interaction helpers
        |
        +--> lib/ui-flow-runtime-utils.cjs
        |     - shared preview/runtime settle and timing helpers
        |
        v
SQLite (perceptor.db)
```

## Major Request Flows

### Auth and SPA

1. Browser loads `https://localhost:3000`
2. SPA calls `/api/auth/*`
3. `express-session` stores the logged-in user in `req.session.userId`
4. Protected routes use `requireAuth` or access-control helpers
5. Admin-only pages and APIs require admin access

### Job Execution

1. A run is created in `/api/runs`
2. `scheduler.js` scans for ready `scheduled` runs every 10 seconds
3. Tasks for the run are queued in task order
4. The queue is processed every 5 seconds
5. Each task resolves its engine spawn command and executes
6. Output is written into `logs/run_<id>.log`
7. Optional task output files go to `logs/tmp/<output_to>` unless `output_to` is absolute
8. On completion, the run is marked `finished`, `error`, or `aborted`
9. Email is sent if applicable
10. If repeating is enabled and the run was not aborted, the next run is inserted

### Dynamic Tables

1. Admin uploads spreadsheet to `/api/dynamic-tables/upload`
2. Server parses the first sheet and infers types
3. SPA preview allows column rename and column removal before create
4. `/api/dynamic-tables/create-table` creates the SQLite table and inserts rows
5. `layouts` stores the metadata for the new table
6. CRUD routes operate against the generated table

### UI Flows Beta

1. Admin starts a recorder session through `/api/ui-flows-beta`
2. Backend opens a Puppeteer browser and page
3. SPA polls session state and displays screenshots/steps
4. Actions like click, type, wait, validate, scroll, and click-image are sent through API calls
5. Preview execution and job playback both use the shared DOM action layer for target resolution
6. Reusable image-template capture, save, and library management are served by the dedicated template router
7. Final JSON is saved into `ui_flows/` through the file APIs

## Key Files

- Server entry point: `server.js`
- Database and migrations: `db.js`
- Scheduler and runner logic: `scheduler.js`
- Email delivery: `emailer.js`
- Jobs API: `routes/jobs.js`
- Runs API: `routes/runs.js`
- Dynamic tables: `routes/dynamic-tables.js`
- Layout metadata: `routes/layouts.js`
- File CRUD for prompts and flows: `routes/files.js`
- UI Flows Beta backend: `routes/ui-flows-beta.js`
- UI Flows Beta image-template routes: `routes/ui-flows-beta-image-templates.js`
- Shared UI Flows DOM actions: `lib/ui-flow-dom-actions.cjs`
- Shared UI Flows runtime helpers: `lib/ui-flow-runtime-utils.cjs`
- SPA shell: `public/index.html`
- SPA logic: `public/app.js`
- Global styles: `public/styles.css`

## Important Implementation Notes

- The app serves HTTPS directly; Nginx is optional
- Connected-user count comes from a WebSocket server created in `server.js`
- Server logs are written to rotating files under `logs/`
- Run replay videos and failure screenshots are served through dedicated run asset endpoints
- Dynamic-table query identifiers are sanitized; the current query API supports simple identifiers, not arbitrary SQL expressions

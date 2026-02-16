# Perceptor Architecture (Verified)

## Runtime Topology

```
Browser (SPA)
  public/index.html + public/app.js + public/styles.css
  public/components/*/view.html (async UI components)
        |
        | HTTPS + JSON (session cookie)
        v
server.js (Express + HTTPS)
  - routes/* (REST API)
  - scheduler.js (task queue + runner)
  - emailer.js (SMTP notifications)
        |
        v
SQLite (perceptor.db)
```

## Request Flow (Auth + UI)

1. User opens `https://localhost:3000` (self-signed cert).
2. `public/app.js` calls `/api/auth/login` or `/api/auth/signup`.
3. `express-session` stores `req.session.userId` on login.
4. SPA requests data from `/api/*` endpoints; `requireAuth` protects routes.
5. Admin-only routes (`/api/users`, `/api/settings`, `/api/layouts`, `/api/dynamic-tables`) enforce `requireAdmin`.

## Run Execution Flow (Scheduler)

1. `routes/runs.js` inserts a run with `status = scheduled` (or `started` for immediate runs).
2. `scheduler.js` polls every 10 seconds:
   - enqueues tasks for runs with `scheduled_time <= now`.
   - sets run status to `started`.
3. Task queue processes every 5 seconds:
   - first task flips run to `running`.
   - spawns process using `engine.spawn` and task parameters.
   - writes output to `logs/run_<id>.log`.
   - handles retries (`max_retries`) with a 5-second backoff.
4. When all tasks complete:
   - run status -> `finished` or `error`.
   - log stream closes after `LOG_SYNC_DELAY`.
   - email notification sent via `emailer.js`.

## Dynamic Table Flow (Excel/CSV)

1. Admin uploads file via `/api/dynamic-tables/upload`.
2. Server parses data, infers column types, returns preview to SPA.
3. Admin confirms schema; `/api/dynamic-tables/create-table`:
   - creates SQLite table
   - inserts rows in a transaction
   - stores layout metadata in `layouts` table
4. CRUD operations:
   - `/api/dynamic-tables/:table` for paging/search
   - `/api/dynamic-tables/api/query` for engine-driven JSON SQL

## Key Files (What to Change)

- API + HTTPS server: `server.js`
- DB schema and defaults: `db.js`
- Scheduling and task execution: `scheduler.js`
- Email notifications: `emailer.js`
- Auth/session: `routes/auth.js`
- Jobs + tasks: `routes/jobs.js`
- Runs: `routes/runs.js`
- Dynamic tables: `routes/dynamic-tables.js`, `routes/layouts.js`
- Frontend SPA: `public/index.html`, `public/app.js`, `public/styles.css`

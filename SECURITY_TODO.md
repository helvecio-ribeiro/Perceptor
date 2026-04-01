# Security TODO

This document captures the current defensive hardening plan for Versa based on a code-level security assessment. It is intentionally prioritized so smaller product fixes can proceed first and this work can be resumed later.

## Status Notes

- Per-run working directories are now in place, which reduces accidental file exposure during task execution.
- This does not change the overall assessment below into a sandbox guarantee. Raw `Cmd` and `Bash` tasks are still intentionally powerful and remain part of the hardening scope.
- Recently completed:
  - session cookies are now explicitly configured and hardcoded session secrets were removed
  - `ENCRYPTION_KEY` fallback keys were removed from the main runtime paths
  - legacy local settings encrypted with the old built-in key are now migrated to the active key during startup instead of relying on permanent dual-key runtime support
  - `/api/queue/status` is now admin-only
  - login, signup, and password-change endpoints are now rate-limited
  - `/api/connected-users` and `/api/client-logs` now require authentication, and client logs are rate-limited
- Remaining items below are still open unless marked completed.

## Current Assessment

Overall exposure: moderate, with a few high-priority hardening gaps.

Main reasons:

- session protection defaults are too weak for a system that stores credentials and runs automation
- secret encryption still has a hardcoded fallback key path
- a few routes expose metadata more broadly than they should
- authentication endpoints do not appear to have abuse throttling

## Findings

### 1. Harden session management

Files:

- `server.js`

Problems:

- hardcoded session secret fallback
- no explicit hardened cookie policy
- default session storage behavior is not strong enough for a production trust boundary

Planned fixes:

- require an env-provided session secret outside local development
- set cookie options explicitly:
  - `httpOnly: true`
  - `secure: true` when applicable
  - `sameSite: 'lax'` or stricter if workable
  - bounded `maxAge`
- move to a real session store

Priority: Completed, with follow-up still needed for a stronger session store

### 2. Remove hardcoded encryption-key fallback

Files:

- `routes/settings.js`
- `scheduler.js`
- `scripts/puppeteer-runner.js`

Problems:

- settings encryption/decryption can fall back to a known application-wide default key

Planned fixes:

- require `ENCRYPTION_KEY`
- fail fast on boot if it is missing outside local development
- consider key rotation support later

Priority: Completed for current runtime paths, with key rotation still deferred

### 3. Tighten authorization consistency

Files:

- `server.js`

Problems:

- `/api/queue/status` is exposed to any logged-in user and returns queue metadata across jobs/runs

Planned fixes:

- make `/api/queue/status` admin-only
- or filter queue data to only accessible runs/jobs

Priority: Completed for `/api/queue/status`

### 4. Add authentication abuse controls

Files:

- `routes/auth.js`

Problems:

- no visible rate limiting / lockout on login, signup, or password-change paths

Planned fixes:

- rate-limit `/login`
- rate-limit `/signup`
- rate-limit `/change-password`
- add backoff or temporary lockout for repeated failures
- normalize error behavior where helpful

Priority: Completed for basic rate limiting

### 5. Decide intentionally what should be public

Files:

- `server.js`

Problems:

- public Help and raw docs expose system structure and feature inventory

Planned fixes:

- either keep Help public intentionally and document that choice
- or move raw `/docs` behind auth and expose only a curated public docs/help surface

Priority: Medium

### 6. Close low-value public surfaces

Files:

- `server.js`

Problems:

- `/api/connected-users` is public
- websocket accepts connections without explicit session validation
- `/api/client-logs` accepts anonymous input

Planned fixes:

- require auth for `/api/connected-users` or remove it
- authenticate websocket upgrades if the socket remains in use
- gate, rate-limit, or remove anonymous client-log ingestion

Priority: Partially completed

### 7. Do a second focused authorization review

Targets:

- file operations
- job/run ownership boundaries
- task macro expansion
- child-run input propagation
- UI Flows Beta recorder/session lifecycle
- any path that touches credentials in settings

Priority: Medium

## Suggested Execution Order

### Phase 1

1. Harden sessions in `server.js`
2. Enforce `ENCRYPTION_KEY`
3. Restrict `/api/queue/status`
4. Add auth rate limiting

### Phase 2

1. Decide public docs/help scope
2. Tighten websocket and client-log exposure
3. Review orchestration and access-control boundaries
4. Run a focused internal security pass again

## Notes

- This is a static code assessment plan, not a completed penetration test.
- The system already has meaningful auth/admin boundaries in many routes, so this is a hardening program, not a full security rewrite.

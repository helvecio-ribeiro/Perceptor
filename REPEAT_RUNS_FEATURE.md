# Repeat Runs Feature

## Overview

Runs can be scheduled to repeat automatically after completion.

The current implementation supports repeating every:

- `minutes`
- `hours`
- `days`
- `weeks`

## Data Model

The `runs` table stores:

- `repeat_enabled`
- `repeat_value`
- `repeat_unit`

## UI Behavior

In the Runs page:

1. Open **New Run**
2. Check **Schedule for later**
3. Set the scheduled date/time
4. Optionally enable **Repeat this run**
5. Set the repeat value and unit

Validation:
- repeat value must be at least `1`

## Scheduling Behavior

Implementation lives in `scheduler.js`.

Rules:
- a repeated run is created after `finished`
- a repeated run is also created after `error`
- `aborted` runs do not repeat

Base time:
- uses the current run's `scheduled_time`
- if missing, falls back to `start_datetime`
- if still missing, falls back to `now`

This means repeat intervals are based on the planned run time, not on the completion timestamp.

## Example

If a run is scheduled at `12:00` and repeats every 1 hour:

- current run scheduled time: `12:00`
- current run completes at `12:07`
- next run scheduled time: `13:00`

## Logs and UI Indicators

- `scheduler.js` writes a repeat message into the completed run log
- the Runs UI displays a `🔄` indicator next to scheduled time when repeat is enabled

## Stopping a Repeat Chain

Delete the next scheduled run in the chain. Completed historical runs do not control future scheduling once the next run already exists.

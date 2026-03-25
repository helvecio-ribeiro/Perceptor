# Runs And Monitoring

## What A Run Is

A run is one execution of a job.

Each run has its own:

- status
- logs
- screenshots when errors happen
- replay video for Puppeteer-based flows

## Starting A Run

1. Open `Runs`.
2. Click `+`.
3. Choose a job.
4. Save the run.

## Scheduling A Run

You can also schedule a run for later.

1. Open `Runs`.
2. Click `+`.
3. Choose a job.
4. Enable `Schedule for later`.
5. Choose the date and time.
6. Save the run.

## Repeating Runs

Versa can repeat runs on a schedule. Current repeat units include:

- minutes
- hours
- days
- weeks

Use repeating runs for recurring checks, imports, or monitoring tasks.

## Run Statuses

Common statuses include:

- `scheduled`
- `started`
- `running`
- `finished`
- `error`
- `aborted`

## Reviewing A Run

Open a run when you need to inspect what happened.

Useful run artifacts include:

- logs
- replay videos
- failure screenshots

These are especially helpful for website automation and debugging task failures.

## Outcome Chart

The Runs page shows a simple outcome timeline.

- each dot is one completed run
- green dots indicate passing runs
- red dots indicate failed or aborted runs
- dots are ordered left to right by run history

By default, Versa shows the last 20 completed runs across all jobs.

If you select a job, Versa shows up to 20 completed runs for that job.

If you also enter `From run #`, Versa shows up to 20 runs starting from that run id.

Hover a dot to see the run id, status, and timestamp.

Click a dot to open details for that run.

## When A Run Fails

Start with the logs.

Then, if the run includes Puppeteer automation:

1. review the failure screenshot
2. review the replay video
3. identify the step that failed
4. update the job, settings, or UI flow as needed

## When To Abort A Run

Abort a run when:

- it is clearly stuck
- it should no longer continue
- the external system is in a bad state and you want to stop further actions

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

If the page is already filtered to a specific job, you can also use `Quick Run` from the filter row.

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

Notes:

- `started` currently means the run has been accepted by Versa and is waiting for its turn in the run queue, or is waiting on a child run to finish
- `running` means a runner is actively executing the next task for that run

Versa uses one shared FIFO run queue for:

- regular runs
- child runs triggered by `Run Job`

Run concurrency is controlled by the `MAX_JOB_RUNNERS` setting:

- default `1`
- each runner consumes from the same FIFO run queue
- a single run is never executed by two runners at the same time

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

## Other Runs Actions

When the Runs page is filtered to a specific job:

- `Quick Run` starts a new run for that job immediately
- admins can use `Purge` to delete older runs for that job up to a chosen run id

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

## Child Runs

When a task uses `Run Job`:

- Versa creates a child run
- the child run enters the same FIFO run queue as any other run
- the parent run waits for the child to finish
- if the child takes too long, the parent can fail after `JOB_RUNNING_TIMEOUT`

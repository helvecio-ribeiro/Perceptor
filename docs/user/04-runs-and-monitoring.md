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

The Runs page can display a pass/fail outcome chart for the selected job.

- green dots indicate passing runs
- red dots indicate failed runs

Click a point to open details for that run.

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

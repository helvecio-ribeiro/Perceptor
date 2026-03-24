# Jobs And Tasks

## What A Job Is

A job is a workflow made of ordered tasks. Versa runs the tasks in order from top to bottom.

## Creating A Job

1. Open `Jobs`.
2. Click `+`.
3. Enter the job information.
4. Add one or more tasks.
5. Save the job.

## What You Configure In A Task

Each task can include:

- a name
- a description
- an engine
- task parameters
- an output target
- retry settings

## Task Order

Task order matters. Versa runs tasks in sequence, so downstream tasks can depend on work performed by earlier tasks.

## Choosing An Engine

Use the engine that matches the kind of work you want:

- `Bash`: shell-based commands
- `Python`: Python scripts
- `Puppeteer`: replay a UI flow file
- query or table-related engines when you want to work with dynamic table data

See [Engines, Settings, and Prompts](05-engines-settings-prompts.md) for more guidance.

## Output Handling

Some tasks write output files. Those outputs can then be used by later tasks if the task is configured that way.

## Retries

Tasks can retry after a failure. Retries are useful when a task can fail because of:

- slow external systems
- temporary network issues
- short-lived website problems

Use retries when the failure is likely to be temporary. Do not rely on retries to fix a broken task definition.

## Editing A Job Safely

Before saving major changes:

1. review task order
2. review engine selection
3. review task parameters
4. review any referenced settings or prompt files

If the job calls a UI flow, also confirm the referenced flow still matches the website it automates.

## Good Naming

Use names that tell other users what the job does. Good names are:

- `Login Check - GBM`
- `Import Daily Positions`
- `Export Client Summary`

Avoid vague names like:

- `test`
- `job1`
- `new flow`

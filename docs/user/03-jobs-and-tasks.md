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

For common engines, Versa can help build the parameter value for you instead of requiring raw text every time.

## Task Order

Task order matters. Versa runs tasks in sequence, so downstream tasks can depend on work performed by earlier tasks.

## Choosing An Engine

Use the engine that matches the kind of work you want:

- `Bash`: shell-based commands
- `Python`: Python scripts
- `Puppeteer`: replay a UI flow file
- `Database Query`: read from or write to Versa tables
- `Run Job`: trigger another Versa job as a child run
- `HTTP Request`: call an HTTP endpoint directly from a task

When you choose a supported engine, the `Parameters` area can switch into a helper:

- `Python`: choose a script and add extra arguments
- `Puppeteer`: choose a saved UI flow and add optional extra parameters
- `Database Query`: build a common query through a guided form
- `Run Job`: choose another Versa job and define child input mapping
- `HTTP Request`: configure method, URL, headers, payload, and timeout

## Execution Mode

Each task also has an `Execution` section.

- `Run once` runs the task a single time
- `For Each Item in` repeats the task for every non-empty line from the resolved source

The source can be:

- multiline text
- a text file path
- a macro like `{TASK_OUTPUT}`, `{TASK_FILE}`, or a setting token

During each repeated execution:

- `{ITEM}` is the current line value
- `{ITEM_INDEX}` is the zero-based position

Use the small mode button in the `Parameters` row:

- `wiz` for the guided helper
- `raw` when you want to edit the underlying parameter text directly

The `variables` link beside `Parameters` opens a small reference panel for:

- reusable settings like `{CURP_TEST}`
- previous-task variables like `{TASK_OUTPUT}` and `{TASK_FILE}`
- path variables like `{RUN_TEMP_DIR}` and `{ETC_DIR}`
- loop variables like `{ITEM}` and `{ITEM_INDEX}`

When the task is in raw mode, the same panel can insert those tokens into the parameter field for you.

When you are editing an existing job, the `Job Editor` header also shows an export icon so you can generate a PDF summary of that job.

## Reusing The Previous Task Result

During execution, a task can reference the previous successful task in the same run:

- `{TASK_OUTPUT}` inserts the previous task's captured stdout text
- `{TASK_FILE}` inserts the previous task's resolved output file path when the previous task used `output_to`

Use these when one task should pass a simple result or generated file path to the next task.

These variables only work after another task has already completed in the same run, so they should not be used in the first task of a job.

See [Engines, Settings, and Prompts](05-engines-settings-prompts.md) for more guidance.

## Output Handling

Some tasks write output files. Those outputs can then be used by later tasks if the task is configured that way.

Relative task files now run inside a per-run working directory:

- `logs/tmp/run_<RUN_ID>/`

This means:

- `{RUN_TEMP_DIR}` points at the current run folder
- bare helper-script filenames can resolve inside that run folder
- `{ETC_DIR}` points at the shared `etc/` area for reusable job data files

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

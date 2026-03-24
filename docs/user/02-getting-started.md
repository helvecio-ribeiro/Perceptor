# Getting Started

## First Login

1. Open Versa in your browser.
2. Sign in with your assigned account.
3. After login, use the left menu to move between pages.

## Main Areas Of The App

- `Jobs`: create and edit workflows
- `Runs`: start jobs, schedule jobs, and review outcomes
- `Layouts`: import spreadsheets into Versa
- `Prompts`: manage reusable prompt files
- `UI Flows`: manage web automation flow files and create new flows with the recorder
- `Templates`: manage reusable image templates for `Click Image`
- `Settings`: manage reusable configuration values and secrets

## Your First Useful Workflow

### Option 1: Run an Existing Job

1. Open `Runs`.
2. Click `+`.
3. Choose a job.
4. Save the run.
5. Wait for the run to complete.
6. Open the run logs if you want details.

### Option 2: Create a Simple Job

1. Open `Jobs`.
2. Click `+`.
3. Enter the job details.
4. Add a task.
5. Choose an engine.
6. Enter the task parameters.
7. Save the job.
8. Open `Runs` and create a run for that job.

## Reading The UI

### Page Titles

The title at the top of each page tells you where you are. The `+` button next to the title usually creates a new item in that section.

### Refresh Links

Many pages include a `refresh` link on the right side of the header. Use it when you want to reload the latest data without leaving the page.

### Modals

Versa uses dialogs for actions like:

- creating runs
- reviewing logs
- confirming deletes
- saving recorded UI flows

Read the modal title carefully before saving or deleting.

## Good First Habits

- Use clear names for jobs and flows.
- Keep settings values in `Settings` instead of hardcoding secrets in tasks or flows.
- Review run logs after changes.
- Use `Preview` in `New UI Flow` before saving.

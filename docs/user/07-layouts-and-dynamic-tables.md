# Layouts And Dynamic Tables

## What This Area Does

This area lets admins import spreadsheet data into Versa and create a usable table from it.

## Typical Workflow

1. Open `Layouts`.
2. Upload a spreadsheet or CSV.
3. Review the preview.
4. Rename or remove columns if needed.
5. Create the table.

After that, the imported data is available in Versa as a dynamic table.

## What You Can Do In Preview

Before creating the table, you can:

- inspect the rows
- review the detected column types
- rename columns
- remove columns you do not want

## After The Table Is Created

You can:

- browse rows
- edit rows
- delete rows
- export the current rows to CSV
- use the table in task automation

The table header includes:

- `back to layouts`
- `export to csv`

## How Dynamic Tables Are Used In Tasks

Dynamic tables are not only for viewing data in the UI. Jobs can also use them during execution.

Typical task-level uses include:

- selecting rows to use as workflow input
- inserting new rows created by a task
- updating existing rows as work progresses
- deleting rows that should no longer remain in the dataset
- uploading CSV output from another task into an existing or newly created workflow table

When a task is working from a CSV file:

- use `Database Query` with `upload` to import file rows
- use `insert` only when the task already has explicit field values for one row

Think of a dynamic table as a working data source that Versa jobs can read from and write to.

## Practical Examples

### Example 1: Tracking Processing Status

1. Import a spreadsheet of accounts.
2. Create a job that reads rows from the table.
3. Process each account.
4. Update the row to mark it as completed or failed.

### Example 2: Using A Table As A Lookup Source

1. Store IDs, emails, or account metadata in a dynamic table.
2. Use a task to query the table.
3. Feed the returned values into later tasks or UI flows.

### Example 3: Storing Results From A Workflow

1. A task finds or generates new data.
2. The job inserts that data into a dynamic table.
3. Later jobs read from the same table.

## When To Choose A Dynamic Table Instead Of A Static File

Choose a dynamic table when:

- the data should stay in Versa
- users need to review or edit rows in the UI
- jobs need to update the data over time
- the table should become a reusable operational dataset

## When To Use Dynamic Tables

Use them when your workflow depends on structured data coming from spreadsheets or CSV files.

Examples:

- client lists
- account metadata
- import batches
- monitoring inputs

## Good Practices

- clean column names before final create
- remove columns that should not be stored
- review imported data before relying on it in jobs
- use meaningful columns for workflow state, such as status, timestamps, or notes

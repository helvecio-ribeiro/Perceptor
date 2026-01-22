# Job Editor Guide

## Overview
The job editor has been completely redesigned to support creating jobs with multiple tasks based on the job structure from `job_aseguramiento_di 2.json`.

## Features

### Job Creation
When you click the "+ Add Job" button, you'll see a modal with:

1. **Job Fields**:
   - **Name**: The name of the job (required)
   - **Description**: A description of what the job does
   - **Owner**: The person or team responsible for the job

2. **Tasks Section**:
   - Each job must have at least one task
   - Click "+ Add Task" to add additional tasks
   - Each task has:
     - **Name**: Task name (required)
     - **Description**: What the task does
     - **Agent**: The agent that will execute the task
     - **Parameters**: Can be a JSON object `{"key": "value"}` or a plain string
    - **Output To**: File name or path where task output will be saved (relative to logs/tmp or absolute)
     - **Max Retries**: Number of retry attempts (default: 0)
   - Click "Remove" on any task to delete it

3. **Export PDF**:
   - Click **Export PDF** to download a job summary PDF
   - The PDF includes job metadata and full task details

### Data Structure
When you save a job, it creates this structure:
```json
{
  "name": "Job Name",
  "description": "Job description",
  "owner": "Owner name",
  "tasks": [
    {
      "name": "Task 1",
      "description": "Task description",
      "agent": "agent_name",
      "parameters": {"key": "value"},
      "output_to": "alejandros.csv",
      "max_retries": 0
    }
  ]
}
```

### Backend Integration
- The backend API (`/api/jobs`) automatically handles:
  - Creating the job record
  - Creating all associated task records
  - Linking tasks to the job with proper ordering
  - Cascade deletion (deleting a job removes all its tasks)
  - Resolving the `output_to` field to an absolute path (relative to `logs/tmp` if not absolute) and logging the resolved path in the server logs before writing output

### Database Schema
- **jobs** table: id, user_id, name, description, owner, status, result, audit fields
- **tasks** table: id, job_id, name, description, agent, parameters, output_to, max_retries, task_order
- Tasks are children of jobs with ON DELETE CASCADE

## Usage Example

1. Navigate to the Jobs page
2. Click the "+" button to add a new job
3. Fill in job details (name is required)
4. Add tasks:
   - The modal starts with one empty task row
   - Click "+ Add Task" to add more tasks
   - Fill in task details (name is required)
   - For parameters, you can use JSON format or plain text
   - For **Output To**, enter a file name (e.g., `alejandros.csv`) or an absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`.
5. Click "Ok" to save
6. The job and all its tasks will be created in the database

### Example: Database Query Task with Output To

```json
{
  "name": "Export Products",
  "description": "Export products to CSV",
  "agent": "Database Query",
  "parameters": {
    "operation": "select",
    "table": "products"
  },
  "output_to": "products_export.csv",
  "max_retries": 0
}
```

The output CSV will be written to `logs/tmp/products_export.csv`. The server log will show the resolved absolute path.

## Notes
- Tasks are execution units that run as part of a job
- Tasks no longer have their own standalone UI page
- All task management happens within the job editor
- The task_order field is automatically assigned based on the order of tasks in the modal
- The `output_to` field is recommended for all tasks that produce output files (CSV, logs, etc.).
- For Database Query tasks, SELECT results will be written as CSV to the specified file.
- The system ensures the parent directory exists and logs the resolved output path for traceability.

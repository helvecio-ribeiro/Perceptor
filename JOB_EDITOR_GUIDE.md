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
     - **Output Dir**: Directory where task output will be saved
     - **Max Retries**: Number of retry attempts (default: 0)
   - Click "Remove" on any task to delete it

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
      "output_dir": "/path/to/output",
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

### Database Schema
- **jobs** table: id, user_id, name, description, owner, status, result, audit fields
- **tasks** table: id, job_id, name, description, agent, parameters, output_dir, max_retries, task_order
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
5. Click "Ok" to save
6. The job and all its tasks will be created in the database

## Notes
- Tasks are execution units that run as part of a job
- Tasks no longer have their own standalone UI page
- All task management happens within the job editor
- The task_order field is automatically assigned based on the order of tasks in the modal

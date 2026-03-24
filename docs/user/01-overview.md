# Overview

## What Versa Is

Versa is a web application for building and running repeatable workflows.

You can use it to:

- create jobs made of ordered tasks
- run jobs now or schedule them for later
- automate websites through UI flows
- import spreadsheets into dynamic tables
- manage prompts, settings, and reusable templates
- review logs, screenshots, and replay videos when a run fails

## Main Concepts

### Jobs

A job is a named workflow. Each job contains one or more tasks in a defined order.

### Tasks

A task is one step inside a job. A task uses an engine to do work such as:

- run a shell command
- run a Python script
- replay a Puppeteer flow
- query a dynamic table

### Runs

A run is a single execution of a job. Runs can be:

- started manually
- scheduled for later
- repeated automatically

### Engines

An engine defines how a task runs. Different engines are used for different types of work.

### Settings

Settings hold reusable values such as credentials, API keys, and configuration values. UI flows and tasks can reference them with tokens like `{MY_KEY}`.

### Prompts

Prompts are reusable text files that can be used by AI-related tasks.

### UI Flows

UI Flows automate websites. Versa supports:

- a recorder-backed `New UI Flow` experience
- a legacy JSON editor for manual flow editing

### Templates

Templates are reusable image snippets used by the `Click Image` action in UI Flows.

### Layouts and Dynamic Tables

Layouts and Dynamic Tables let you import spreadsheet data into Versa and work with the resulting table from the UI or from tasks.

## Typical End-To-End Example

1. Create a job.
2. Add one or more tasks.
3. Save the job.
4. Start a run now or schedule it.
5. Review the run logs and results.
6. Adjust the job, settings, or UI flow if needed.

## Who Can Do What

Some areas are admin-only. In most environments, admins manage:

- settings
- layouts and dynamic tables
- templates
- the recorder-backed UI flow creation flow

If you cannot see a menu option, your account may not have access to that feature.

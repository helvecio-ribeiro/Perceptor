# Excel Import Feature

## Overview

Admins can upload spreadsheet data and create a new dynamic SQLite table plus a corresponding `layouts` record.

Implementation:
- `routes/dynamic-tables.js`
- `routes/layouts.js`
- `public/components/layouts/view.html`
- `public/components/dynamic-table/view.html`
- `public/app.js`

## Supported File Types

- `.xlsx`
- `.xls`
- `.csv`

Upload limit:
- 10 MB

## Upload Flow

1. Upload a file through `/api/dynamic-tables/upload`
2. Server parses the first sheet
3. Headers are sanitized into SQLite-safe names
4. Column types are inferred
5. SPA shows a preview
6. User can rename columns and remove columns before create
7. `/api/dynamic-tables/create-table` creates the new table and inserts rows
8. A `layouts` row is created for the table

## Type Inference

The current implementation detects:

- `INTEGER`
- `REAL`
- `TEXT`

Date-like spreadsheet values are converted to Unix epoch seconds and stored as `INTEGER`.

Booleans are also stored as `INTEGER`.

## Table Creation Details

Created tables always include:

- `id INTEGER PRIMARY KEY AUTOINCREMENT`

If not already present in the imported schema, the server also adds:

- `created_date`
- `modified_date`
- `modified_by`

## Row CRUD

Routes:

- `GET /api/dynamic-tables/:tableName`
- `POST /api/dynamic-tables/:tableName/rows`
- `PUT /api/dynamic-tables/:tableName`
- `DELETE /api/dynamic-tables/:tableName/:id`

Notes:
- updates auto-fill `modified_date` and `modified_by`
- deletes require an `id` column in the generated table

## Layout Metadata

The `layouts` table stores:

- `name`
- `description`
- `table_name`
- `column_config`
- audit fields

## Security Model

- all dynamic-table and layout routes require admin access
- identifiers are sanitized before table/column use
- uploads are parsed from a temporary file and then removed

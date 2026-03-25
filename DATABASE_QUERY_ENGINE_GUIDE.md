# Database Query Engine

This document explains the Database Query engine as it is actually implemented in Versa today.

It is intended for engineers and operators who need to configure job tasks that read from or write to dynamic tables.

## What It Is

The Database Query engine is a job-task engine that performs structured CRUD operations against Versa dynamic tables stored in SQLite.

It is not a raw SQL execution engine.

Instead, a task provides JSON in the task `parameters` field, and Versa converts that JSON into a constrained SQL statement internally.

The same query model is used in two places:

- job execution through the scheduler
- the admin API in `routes/dynamic-tables.js`

## How It Runs

At runtime, the scheduler checks the task engine name in [`scheduler.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scheduler.js).

If the engine name is exactly `Database Query`, Versa does not call `spawn()` like it does for shell, Python, or Puppeteer engines.

Instead it routes the task into `executeDatabaseQueryTask()` in [`scheduler.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scheduler.js), which:

1. reads the task `parameters`
2. substitutes `{SETTING_KEY}` macros from the Settings table
3. parses the resulting JSON
4. calls `executeDatabaseQuery()` in [`database-query-executor.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/database-query-executor.js)
5. writes results and errors to the run log

That means this engine runs in-process inside the server scheduler.

## Important Setup Detail

This behavior is keyed off the engine name, not just the engine spawn path.

In practice, the engine record used by the task must have the name:

```text
Database Query
```

The default database seed in [`db.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/db.js) does not create this engine automatically, so it must exist in the Engines table if you want to use it in jobs.

## What Tables It Can Access

The executor only allows access to tables that exist in the `layouts` registry.

Before executing, [`database-query-executor.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/database-query-executor.js) looks up the requested table in `layouts`.

If the table is not registered there, the task fails.

So this engine is intended for Versa-managed dynamic tables, not arbitrary SQLite tables.

## Parameters Format

The task `parameters` field must contain JSON.

Minimum required fields:

```json
{
  "operation": "select",
  "table": "customers"
}
```

The executor requires:

- `operation`
- `table`

Supported operations:

- `select`
- `insert`
- `update`
- `delete`
- `upload`

## Query Model

The query object is a structured representation of a database operation.

Common fields:

- `operation`
- `table`
- `where`
- `limit`
- `offset`

Additional fields depend on the operation.

### WHERE Clause

`where` uses a condition list plus an optional boolean combiner.

Example:

```json
{
  "where": {
    "conditions": [
      { "column": "status", "operator": "=", "value": "active" },
      { "column": "priority", "operator": ">=", "value": 3 }
    ],
    "logic": "AND"
  }
}
```

Supported operators:

- `=`
- `!=`
- `<>`
- `>`
- `<`
- `>=`
- `<=`
- `LIKE`
- `IN`
- `IS NULL`
- `IS NOT NULL`

Notes:

- `IN` requires an array value
- `IS NULL` and `IS NOT NULL` do not use a value

## Identifier Sanitization

Table names and column names are sanitized aggressively in both:

- [`database-query-executor.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/database-query-executor.js)
- [`routes/dynamic-tables.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/routes/dynamic-tables.js)

Sanitization behavior:

- trims the value
- replaces non-alphanumeric characters with `_`
- prefixes an initial digit with `_`
- truncates to 63 characters

Practical consequence:

Use only simple identifiers.

Good:

- `customers`
- `created_date`
- `modified_by`

Do not rely on:

- SQL expressions in `columns`
- aliases such as `COUNT(*) as total`
- dotted identifiers such as `orders.id`
- arbitrary SQL fragments

If you want all columns in a `select`, omit `columns` entirely and the executor will use `*`.

## Supported Operations

### `select`

`select` can use:

- `columns`
- `joins`
- `where`
- `groupBy`
- `orderBy`
- `limit`
- `offset`

Example:

```json
{
  "operation": "select",
  "table": "products",
  "columns": ["id", "name", "price"],
  "where": {
    "conditions": [
      { "column": "price", "operator": ">=", "value": 10 }
    ],
    "logic": "AND"
  },
  "orderBy": [
    { "column": "price", "direction": "ASC" }
  ],
  "limit": 25
}
```

Return shape:

```json
{
  "success": true,
  "operation": "select",
  "rowCount": 25,
  "data": [ ... ]
}
```

During job execution:

- the JSON result is captured
- the rows are also written to the run log as CSV
- if `output_to` is configured on the task, the CSV is written to disk

### `insert`

`insert` requires `values`.

Example:

```json
{
  "operation": "insert",
  "table": "products",
  "values": {
    "name": "Widget",
    "price": 9.99
  }
}
```

Return shape:

```json
{
  "success": true,
  "operation": "insert",
  "insertId": 42,
  "changes": 1
}
```

Value conversion behavior:

- `null` and `undefined` become `NULL`
- booleans become `1` or `0`
- `Date` values become Unix epoch seconds
- objects become JSON strings

### `update`

`update` requires:

- `values`
- usually `where`

Example:

```json
{
  "operation": "update",
  "table": "products",
  "values": {
    "price": 12.5
  },
  "where": {
    "conditions": [
      { "column": "id", "operator": "=", "value": 42 }
    ]
  }
}
```

Return shape:

```json
{
  "success": true,
  "operation": "update",
  "changes": 1
}
```

Important note:

There is a small behavior difference today between the route-layer implementation and the scheduler executor:

- the route version auto-adds `modified_date` and `modified_by` if they are not supplied
- the runtime executor version is simpler and does not fully mirror that audit augmentation

So the engine works, but audit-column behavior is not perfectly identical across both code paths.

### `delete`

`delete` requires a `where` clause.

Example:

```json
{
  "operation": "delete",
  "table": "products",
  "where": {
    "conditions": [
      { "column": "id", "operator": "=", "value": 42 }
    ]
  }
}
```

Return shape:

```json
{
  "success": true,
  "operation": "delete",
  "changes": 1
}
```

Safety rule:

If `where` is omitted, the executor throws an error and refuses to run the delete.

### `upload`

`upload` loads a CSV file into an existing dynamic table.

Example:

```json
{
  "operation": "upload",
  "table": "products",
  "source": "products.csv"
}
```

Rules:

- `source` must end in `.csv`
- absolute file paths are allowed
- relative filenames are resolved under `logs/tmp/`
- the first CSV row is treated as headers and skipped
- row width must match the non-primary-key schema exactly

Return shape:

```json
{
  "success": true,
  "operation": "upload",
  "rowsInserted": 100
}
```

## Join Support

The engine supports structured joins.

Example shape:

```json
{
  "operation": "select",
  "table": "orders",
  "joins": [
    {
      "type": "INNER",
      "table": "customers",
      "on": {
        "left": "customer_id",
        "right": "id"
      }
    }
  ]
}
```

Supported join types:

- `INNER`
- `LEFT`
- `RIGHT`
- `FULL OUTER`

Keep in mind the identifier sanitization limit still applies.

## Task Output Behavior

The task-level `output_to` field is optional.

If it is set for a `select` operation:

- absolute path: Versa writes directly to that path
- relative path: Versa writes to `logs/tmp/<output_to>`

The written file is CSV, not JSON.

This behavior is implemented in [`scheduler.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scheduler.js).

## Logging and Failure Behavior

For a Database Query task, the run log includes:

- task header
- engine name
- start time
- the parsed query JSON
- result summary or error

If the task fails:

- the scheduler logs the error
- retries follow the task `max_retries`
- retry delay is 5 seconds
- after retries are exhausted, the run is marked `error`

## Macro Support

Before the query JSON is parsed, the scheduler runs the task parameters through macro substitution.

That means values like:

```text
{API_KEY}
{CUSTOMER_ID}
```

can be expanded from the Settings table before execution.

This happens in [`scheduler.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/scheduler.js).

## Example Task Payloads

### Select all rows

```json
{
  "operation": "select",
  "table": "customers"
}
```

### Select recent rows

```json
{
  "operation": "select",
  "table": "customers",
  "where": {
    "conditions": [
      { "column": "status", "operator": "=", "value": "active" }
    ]
  },
  "orderBy": [
    { "column": "created_date", "direction": "DESC" }
  ],
  "limit": 50
}
```

### Insert a row

```json
{
  "operation": "insert",
  "table": "customers",
  "values": {
    "email": "user@example.com",
    "status": "active"
  }
}
```

### Update matching rows

```json
{
  "operation": "update",
  "table": "customers",
  "values": {
    "status": "inactive"
  },
  "where": {
    "conditions": [
      { "column": "last_seen", "operator": "<", "value": 1700000000 }
    ]
  }
}
```

### Safe delete

```json
{
  "operation": "delete",
  "table": "customers",
  "where": {
    "conditions": [
      { "column": "status", "operator": "=", "value": "inactive" }
    ]
  }
}
```

### Upload a CSV staged by another task

```json
{
  "operation": "upload",
  "table": "customers",
  "source": "customers.csv"
}
```

## Relationship To The Dynamic Table API

There are two closely related pieces:

- the admin API route in [`routes/dynamic-tables.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/routes/dynamic-tables.js)
- the in-process task executor in [`database-query-executor.js`](/Users/helvecioribeiro/VisualStudio/Perceptor%20VS/database-query-executor.js)

They intentionally share the same overall query model, but they are not a single shared implementation yet.

That means behavior is mostly aligned, but not perfectly deduplicated.

## Practical Guidance

Use this engine when:

- a job needs to read structured data from a dynamic table
- a task needs to insert or update records as part of a workflow
- a CSV produced by another task needs to be imported into a Versa-managed table

Do not treat it as:

- a general-purpose SQL console
- an arbitrary database driver
- a place to use complex SQL expressions in identifiers

For anything more advanced than the supported JSON model, use another engine and manage the SQL yourself in code.

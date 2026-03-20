# Database Query Engine Guide

## What It Is

The Database Query engine lets a task execute JSON-based CRUD operations against a dynamic table through:

```text
POST /api/dynamic-tables/api/query
```

This is handled in `routes/dynamic-tables.js`.

## Supported Operations

- `select`
- `insert`
- `update`
- `delete`
- `upload`

## Important Current Limits

The implementation sanitizes identifiers aggressively.

Use:
- simple table names
- simple column names such as `id`, `price`, `created_date`

Do not rely on:
- SQL expressions in `columns`
- aliases
- dotted identifiers such as `orders.id`
- aggregate expressions such as `SUM(amount) AS total`

If you need all columns, omit `columns` entirely.

## Task Setup

In the Job Editor:

1. Add a task
2. Choose the engine that represents your Database Query engine record
3. Put JSON in the `Parameters` field
4. Optionally set `output_to`

For `select` operations:
- results are logged
- if `output_to` is set, the scheduler writes CSV output to that file

For relative `output_to` values:
- the file is written under `logs/tmp/`

## Examples

### Select All Columns

```json
{
  "operation": "select",
  "table": "products",
  "limit": 10
}
```

### Select Specific Columns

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

### Insert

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

### Update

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
    ],
    "logic": "AND"
  }
}
```

### Delete

```json
{
  "operation": "delete",
  "table": "products",
  "where": {
    "conditions": [
      { "column": "id", "operator": "=", "value": 42 }
    ],
    "logic": "AND"
  }
}
```

### Upload CSV

```json
{
  "operation": "upload",
  "table": "products",
  "source": "products.csv"
}
```

Upload behavior:
- `source` must end in `.csv`
- absolute paths are allowed
- relative filenames are resolved under `logs/tmp/`
- first CSV row is treated as headers and skipped
- each remaining row must match the non-primary-key table column count exactly

## Operators

Current supported operators:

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

Use `logic` as `AND` or `OR`.

## Output File Behavior

When `output_to` is set on the task:

- absolute path: used directly
- relative path: written to `logs/tmp/<output_to>`

For `select`, the scheduler writes CSV rows to the resolved output path.

## Macro Support

Task parameters pass through the scheduler's macro substitution logic first, so values like `{API_KEY}` can be expanded before the query executes.

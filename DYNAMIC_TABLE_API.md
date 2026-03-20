# Dynamic Table Query API

## Endpoint

```text
POST /api/dynamic-tables/api/query
```

Authentication:
- requires a logged-in admin session

Implementation:
- `routes/dynamic-tables.js`

## Supported Operations

```json
{
  "operation": "select|insert|update|delete|upload",
  "table": "table_name"
}
```

## Implementation Constraints

The current code sanitizes table and column identifiers with a strict rule:

- letters, numbers, and underscores only
- leading digits are prefixed with `_`

Because of that, the safe documented usage is:

- simple table names
- simple column names

Do not rely on:

- aliases
- dotted identifiers
- function calls
- arbitrary SQL expressions in `columns`, `groupBy`, `orderBy`, or join keys

If you want all columns in a `select`, omit `columns`.

## Select

### Minimal

```json
{
  "operation": "select",
  "table": "products"
}
```

### With Simple Columns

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
  "limit": 25,
  "offset": 0
}
```

### Joins

The implementation accepts joins, but only with simple sanitized identifiers.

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

Accepted join types in the current code:

- `INNER`
- `LEFT`
- `RIGHT`
- `FULL OUTER`

Note:
- acceptance in validation does not guarantee SQLite will execute every join type the way a full SQL engine would

## Insert

```json
{
  "operation": "insert",
  "table": "products",
  "values": {
    "name": "Widget",
    "price": 9.99,
    "active": true
  }
}
```

Value conversion:
- booleans -> `1` or `0`
- `null` and `undefined` -> `null`
- invalid numbers -> `null`
- objects and arrays -> JSON string

## Update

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

Update automatically adds:
- `modified_date`
- `modified_by`

unless they are already present in `values`.

## Delete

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

Safety rule:
- `delete` requires a `where` clause

## Upload

```json
{
  "operation": "upload",
  "table": "products",
  "source": "products.csv"
}
```

Rules:
- `source` must end in `.csv`
- absolute paths are allowed
- relative paths resolve to `logs/tmp/<source>`
- the first row is skipped as a header row
- the remaining row width must match the destination table's non-primary-key column count

## WHERE Format

```json
{
  "where": {
    "conditions": [
      { "column": "status", "operator": "=", "value": "active" },
      { "column": "price", "operator": ">=", "value": 10 }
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

## Responses

### Select

```json
{
  "success": true,
  "operation": "select",
  "rowCount": 2,
  "data": [
    { "id": 1, "name": "A" },
    { "id": 2, "name": "B" }
  ]
}
```

### Insert

```json
{
  "success": true,
  "operation": "insert",
  "insertId": 42,
  "changes": 1
}
```

### Update or Delete

```json
{
  "success": true,
  "operation": "update",
  "changes": 1
}
```

### Upload

```json
{
  "success": true,
  "operation": "upload",
  "rowsInserted": 12
}
```

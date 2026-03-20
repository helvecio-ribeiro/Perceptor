# Dynamic Table Query API Quick Reference

## Endpoint

```text
POST /api/dynamic-tables/api/query
```

## Use Simple Identifiers

The current implementation only documents these as safe:

- simple table names
- simple column names

If you need all columns, omit `columns`.

## Select

```json
{
  "operation": "select",
  "table": "products",
  "limit": 10
}
```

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
  }
}
```

## Insert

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

## Upload CSV

```json
{
  "operation": "upload",
  "table": "products",
  "source": "products.csv"
}
```

`source` rules:
- absolute path, or
- filename under `logs/tmp/`

## Operators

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

## Output Files in Jobs

When using the Database Query engine from a job task:
- set `output_to` on the task to capture `select` results as CSV
- relative output paths resolve under `logs/tmp/`

See [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md) for details.

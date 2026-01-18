# Dynamic Table API Quick Reference

## Using the Database Query Engine (Easiest Method)

1. Create a task in any job
2. Select **Database Query** as the engine
3. Paste JSON query in **Parameters** field
4. (Recommended) Set **Output To** to a file name (e.g., `results.csv`) or absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. The system logs the resolved absolute path and ensures the parent directory exists.
5. Run the job - results appear in run logs and, if set, in the output file.

### Example Parameters:
```json
{
  "operation": "select",
  "table": "products",
  "where": {
    "conditions": [
      {"column": "price", "operator": "<", "value": 100}
    ]
  },
  "limit": 10
}
```
**Output To:**
```
results.csv
```
The output CSV will be written to `logs/tmp/results.csv`. The server log will show the resolved absolute path.

---

## Endpoint (For Custom Scripts)
```
POST /api/dynamic-tables/api/query
```

## Basic Operations

### SELECT
```json
{
  "operation": "select",
  "table": "table_name",
  "columns": ["col1", "col2"],
  "limit": 10
}
```

### SELECT with WHERE
```json
{
  "operation": "select",
  "table": "table_name",
  "where": {
    "conditions": [
      {"column": "status", "operator": "=", "value": "active"}
    ]
  }
}
```

### SELECT with JOIN
```json
{
  "operation": "select",
  "table": "orders",
  "joins": [
    {
      "type": "INNER",
      "table": "customers",
      "on": {"left": "orders.customer_id", "right": "customers.id"}
    }
  ]
}
```

### INSERT
```json
{
  "operation": "insert",
  "table": "table_name",
  "values": {"col1": "value1", "col2": 123}
}
```

### UPDATE
```json
{
  "operation": "update",
  "table": "table_name",
  "values": {"col1": "new_value"},
  "where": {
    "conditions": [{"column": "id", "operator": "=", "value": 1}]
  }
}
```

### DELETE
```json
{
  "operation": "delete",
  "table": "table_name",
  "where": {
    "conditions": [{"column": "id", "operator": "=", "value": 1}]
  }
}
```

## WHERE Clause

### Single Condition
```json
"where": {
  "conditions": [
    {"column": "price", "operator": ">", "value": 100}
  ]
}
```

### Multiple Conditions (AND)
```json
"where": {
  "conditions": [
    {"column": "price", "operator": ">=", "value": 10},
    {"column": "price", "operator": "<=", "value": 100}
  ],
  "logic": "AND"
}
```

### Multiple Conditions (OR)
```json
"where": {
  "conditions": [
    {"column": "status", "operator": "=", "value": "active"},
    {"column": "status", "operator": "=", "value": "pending"}
  ],
  "logic": "OR"
}
```

### IN Operator
```json
"where": {
  "conditions": [
    {"column": "status", "operator": "IN", "value": ["active", "pending"]}
  ]
}
```

### NULL Check
```json
"where": {
  "conditions": [
    {"column": "deleted_at", "operator": "IS NULL"}
  ]
}
```

## ORDER BY
```json
"orderBy": [
  {"column": "created_date", "direction": "DESC"},
  {"column": "name", "direction": "ASC"}
]
```

## GROUP BY
```json
"groupBy": ["category"],
"columns": ["category", "COUNT(*) as count"]
```

## Operators
- `=`, `!=`, `<>`, `>`, `<`, `>=`, `<=`
- `LIKE`, `IN`
- `IS NULL`, `IS NOT NULL`

## Join Types
- `INNER`, `LEFT`, `RIGHT`, `FULL OUTER`

## Puppeteer Usage
```javascript
async function query(queryObj) {
  const response = await fetch('http://localhost:3000/api/dynamic-tables/api/query', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(queryObj)
  });
  return response.json();
}
```

## Response Format
```json
{
  "success": true,
  "operation": "select",
  "rowCount": 5,
  "data": [...]
}
```

## Error Response
```json
{
  "error": "Error message"
}
```

---

**Full Documentation**: See [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md)

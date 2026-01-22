# Database Query Engine - Quick Start Guide

## What is it?

The **Database Query Engine** is a dedicated task engine that allows you to execute SQL queries on dynamic tables using simple JSON syntax. No coding required - just paste your JSON query and run!

## How to Use

### Step 1: Create or Edit a Job

1. Navigate to the **Jobs** page
2. Click **Add Job** or select an existing job
3. Click **Edit Job** to open the Job Editor

### Step 2: Add a Task

1. Click **Add Task**
2. Fill in the task details:
   - **Name**: Give your task a descriptive name (e.g., "Query Products")
   - **Description**: Optional description
   - **Engine**: Select **Database Query** from the dropdown
   - **Max Retries**: Set retry attempts if desired (default: 0)

### Step 3: Add Your Query

In the **Parameters** field, paste your JSON query. Here are some examples:

**Supported operations:**
- `select`
- `insert`
- `update`
- `delete`
- `upload` (CSV import)

#### Example 1: Simple SELECT
```json
{
  "operation": "select",
  "table": "products",
  "limit": 10
}
  - **Output To**: (Recommended) Enter a file name (e.g., `alejandros.csv`) or an absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. The system logs the resolved absolute path and ensures the parent directory exists.
  - **Max Retries**: Set retry attempts if desired (default: 0)

#### Example 2: SELECT with WHERE
```json
{
#### Example 1: Simple SELECT with Output File
**Parameters:**
  "table": "products",
  "where": {
    "conditions": [
      {"column": "category", "operator": "=", "value": "Electronics"},
      {"column": "price", "operator": "<=", "value": 500}
    ],
    "logic": "AND"
**Output To:**
```
alejandros.csv
```
The output CSV will be written to `logs/tmp/alejandros.csv`. The server log will show the resolved absolute path.
  },
  "orderBy": [{"column": "price", "direction": "ASC"}],
  "limit": 10
}
```

#### Example 3: INSERT
```json
{
  "operation": "insert",
  "table": "products",
  "values": {
    "name": "New Product",
    "price": 99.99,
    "category": "Electronics",
    "in_stock": 1
  }
}
```

#### Example 4: UPDATE
```json
{
  "operation": "update",
  "table": "products",
  "values": {
    "price": 79.99
  },
  "where": {
    "conditions": [
      {"column": "id", "operator": "=", "value": 42}
    ]
  }
}
```

#### Example 5: DELETE
Data (CSV format) written to: logs/tmp/alejandros.csv
```json
{
  "operation": "delete",
  "table": "products",
  "where": {
    "conditions": [
      {"column": "id", "operator": "=", "value": 42}
    ]
  }
}
```

#### Example 6: UPLOAD (CSV)
```json
{
  "operation": "upload",
  "table": "products",
  "source": "products.csv"
}
```

- The first row (headers) is ignored.
- The CSV must match the table schema order (excluding identity/PK columns).
- `source` can be an absolute path or a filename under `logs/tmp/`.
- The source file must end in `.csv`.
- Any SQLite insert error fails the task.

### Step 4: Save and Run

1. Click **Save Task**
2. Save the Job
3. Create a **Run** for the job
4. View the results in the **Run logs**

## What You'll See in the Logs

The run log will show:

### For SELECT queries:
```
[Task #1/1: Query Products]
Engine: Database Query
Started: 2026-01-17T12:00:00.000Z

Query: {
  "operation": "select",
  "table": "products",
  "limit": 10
}

Result:
{
  "success": true,
  "operation": "select",
  "rowCount": 10,
  "data": [...]
}

Rows returned: 10
Data: [array of results]

Task #1 completed successfully
```

### For INSERT queries:
```
Inserted row with ID: 42
```

### For UPDATE queries:
```
Updated 3 row(s)
```

### For DELETE queries:
```
Deleted 5 row(s)
```

## Tips and Best Practices

1. **Test with SELECT first**: Always verify your WHERE conditions with a SELECT before running UPDATE or DELETE
2. **Use LIMIT**: Add `"limit": 10` to SELECT queries to avoid returning thousands of rows
3. **Macro support**: You can use macros like `{API_KEY}` in your query values
4. **Multiple tasks**: You can chain multiple Database Query tasks in one job
5. **Error handling**: Set `max_retries` for queries that might fail due to timing issues

## Common Use Cases

### Log Script Results
```json
{
  "operation": "insert",
  "table": "script_logs",
  "values": {
    "script_name": "data_processor",
    "status": "success",
    "records_processed": 150,
    "timestamp": 1705536000
  }
}
```

### Track Inventory
```json
{
  "operation": "update",
  "table": "inventory",
  "values": {
    "quantity": 95,
    "last_updated": 1705536000
  },
  "where": {
    "conditions": [
      {"column": "product_id", "operator": "=", "value": "PROD-123"}
    ]
  }
}
```

### Generate Reports
```json
{
  "operation": "select",
  "table": "sales",
  "columns": [
    "product_category",
    "COUNT(*) as total_orders",
    "SUM(amount) as total_revenue"
  ],
  "groupBy": ["product_category"],
  "orderBy": [{"column": "total_revenue", "direction": "DESC"}],
  "limit": 10
}
```

### Clean Old Data
```json
{
  "operation": "delete",
  "table": "temporary_data",
  "where": {
    "conditions": [
      {"column": "created_date", "operator": "<", "value": 1672531200}
    ]
  }
}
```

## Supported Operators

- **Comparison**: `=`, `!=`, `<>`, `>`, `<`, `>=`, `<=`
- **Pattern**: `LIKE`
- **Set**: `IN` (value must be an array)
- **Null**: `IS NULL`, `IS NOT NULL` (no value needed)

## Need More Details?

- See [DYNAMIC_TABLE_API.md](DYNAMIC_TABLE_API.md) for complete API reference
- See [DYNAMIC_TABLE_API_QUICK_REF.md](DYNAMIC_TABLE_API_QUICK_REF.md) for quick syntax reference
- Check the **Engines** page in Perceptor to verify the Database Query engine is available

## Troubleshooting

### "Table not found" error
- Verify the table exists in the **Layouts** menu
- Check the table name spelling (case-sensitive)

### "Invalid JSON in parameters" error
- Validate your JSON syntax using a JSON validator
- Check for missing commas or quotes
- Make sure you're using double quotes, not single quotes

### No results returned
- Verify your WHERE conditions
- Check data types match (numbers vs strings)
- Use a simpler query to isolate the issue

### Query successful but no data shown
- For large result sets (>100 rows), only first 5 rows are shown in logs
- Check the "Rows returned" count in the logs
- Consider adding LIMIT to your query

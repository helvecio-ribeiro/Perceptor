# Dynamic Table CRUD API for Engines

## Overview

This API provides a unified endpoint for Puppeteer engines to perform CRUD operations on dynamic tables. The API accepts JSON queries that are safely parameterized to prevent SQL injection while providing the full flexibility of SQL operations.

## Endpoint

```
POST /api/dynamic-tables/api/query
```

**Authentication**: Session-based (same server, no additional security needed)

## Request Structure

All requests use the same endpoint with different JSON structures based on the operation:

```json
{
  "operation": "select|insert|update|delete|upload",
  "table": "table_name",
  ...operation-specific fields
}
```

## Operations

### 1. SELECT

Retrieve data from one or more tables with full SQL SELECT capabilities.

#### Basic SELECT

```json
{
  "operation": "select",
  "table": "users",
  "columns": ["id", "username", "email"],
  "where": {
    "conditions": [
      {"column": "active", "operator": "=", "value": 1}
    ],
    "logic": "AND"
  },
  "orderBy": [
    {"column": "username", "direction": "ASC"}
  ],
  "limit": 10,
  "offset": 0
}
```

#### SELECT with JOIN

```json
{
  "operation": "select",
  "table": "orders",
  "columns": ["orders.id", "orders.total", "customers.name"],
  "joins": [
    {
      "type": "INNER",
      "table": "customers",
      "on": {
        "left": "orders.customer_id",
        "right": "customers.id"
      }
    }
  ],
  "where": {
    "conditions": [
      {"column": "orders.status", "operator": "=", "value": "completed"}
    ]
  },
  "orderBy": [
    {"column": "orders.created_date", "direction": "DESC"}
  ]
}
```

#### SELECT with GROUP BY

```json
{
  "operation": "select",
  "table": "sales",
  "columns": ["product_id", "SUM(amount) as total_sales"],
  "groupBy": ["product_id"],
  "orderBy": [
    {"column": "total_sales", "direction": "DESC"}
  ],
  "limit": 5
}
```

#### SELECT with Multiple WHERE Conditions

```json
{
  "operation": "select",
  "table": "products",
  "columns": ["*"],
  "where": {
    "conditions": [
      {"column": "price", "operator": ">=", "value": 10},
      {"column": "price", "operator": "<=", "value": 100},
      {"column": "category", "operator": "=", "value": "Electronics"}
    ],
    "logic": "AND"
  }
}
```

#### SELECT with IN Operator

```json
{
  "operation": "select",
  "table": "users",
  "columns": ["id", "username"],
  "where": {
    "conditions": [
      {"column": "status", "operator": "IN", "value": ["active", "pending"]}
    ]
  }
}
```

#### SELECT with NULL Check

```json
{
  "operation": "select",
  "table": "tasks",
  "columns": ["*"],
  "where": {
    "conditions": [
      {"column": "completed_date", "operator": "IS NULL"}
    ]
  }
}
```

#### Response Format

```json
{
  "success": true,
  "operation": "select",
  "rowCount": 5,
  "data": [
    {"id": 1, "username": "john", "email": "john@example.com"},
    {"id": 2, "username": "jane", "email": "jane@example.com"}
  ]
}
```

### 2. INSERT

Add new rows to a table.

#### Basic INSERT

```json
{
  "operation": "insert",
  "table": "products",
  "values": {
    "name": "New Product",
    "price": 29.99,
    "category": "Electronics",
    "in_stock": true
  }
}
```

#### Response Format

```json
{
  "success": true,
  "operation": "insert",
  "insertId": 42,
  "changes": 1
}
```

### 3. UPDATE

Modify existing rows in a table.

#### Basic UPDATE

```json
{
  "operation": "update",
  "table": "products",
  "values": {
    "price": 24.99,
    "updated_date": 1705536000
  },
  "where": {
    "conditions": [
      {"column": "id", "operator": "=", "value": 42}
    ]
  }
}
```

#### UPDATE Multiple Rows

```json
{
  "operation": "update",
  "table": "users",
  "values": {
    "status": "inactive"
  },
  "where": {
    "conditions": [
      {"column": "last_login", "operator": "<", "value": 1672531200}
    ]
  }
}
```

#### Response Format

```json
{
  "success": true,
  "operation": "update",
  "changes": 3
}
```

### 4. DELETE

Remove rows from a table. **Requires WHERE clause for safety.**

#### Basic DELETE

```json
{
  "operation": "delete",
  "table": "logs",
  "where": {
    "conditions": [
      {"column": "created_date", "operator": "<", "value": 1672531200}
    ]
  }
}
```

#### DELETE with Multiple Conditions

```json
{
  "operation": "delete",
  "table": "sessions",
  "where": {
    "conditions": [
      {"column": "expired", "operator": "=", "value": 1},
      {"column": "user_id", "operator": "IS NULL"}
    ],
    "logic": "OR"
  }
}
```

#### Response Format

```json
{
  "success": true,
  "operation": "delete",
  "changes": 15
}
```

### 5. UPLOAD

Upload rows from a CSV file into a table. The first row (headers) is ignored.
The CSV must match the table schema order (excluding identity/PK columns).

```json
{
  "operation": "upload",
  "table": "customers",
  "source": "customers.csv"
}
```

#### Response Format

```json
{
  "success": true,
  "operation": "upload",
  "rowsInserted": 120
}
```

## Field Reference

### Common Fields

- **operation** (required): `"select"`, `"insert"`, `"update"`, `"delete"`, or `"upload"`
- **table** (required): Name of the table to operate on

### SELECT Fields

- **columns** (optional): Array of column names. Default: `["*"]`
- **joins** (optional): Array of join objects
- **where** (optional): WHERE clause object
- **groupBy** (optional): Array of column names for GROUP BY
- **orderBy** (optional): Array of order objects
- **limit** (optional): Maximum number of rows to return
- **offset** (optional): Number of rows to skip

### INSERT Fields

- **values** (required): Object with column-value pairs

### UPDATE Fields

- **values** (required): Object with column-value pairs to update
- **where** (optional but recommended): WHERE clause object

### DELETE Fields

- **where** (required): WHERE clause object (required for safety)

### UPLOAD Fields

- **source** (required): CSV file path. Absolute path or filename under `logs/tmp/` (must end in `.csv`)

## WHERE Clause Structure

```json
{
  "conditions": [
    {
      "column": "column_name",
      "operator": "=|!=|<>|>|<|>=|<=|LIKE|IN|IS NULL|IS NOT NULL",
      "value": "any_value"
    }
  ],
  "logic": "AND|OR"
}
```

### Supported Operators

- **Comparison**: `=`, `!=`, `<>`, `>`, `<`, `>=`, `<=`
- **Pattern**: `LIKE`
- **Set**: `IN` (value must be an array)
- **Null**: `IS NULL`, `IS NOT NULL` (no value needed)

### WHERE Logic

- **AND**: All conditions must be true
- **OR**: At least one condition must be true

## JOIN Structure

```json
{
  "type": "INNER|LEFT|RIGHT|FULL OUTER",
  "table": "table_name",
  "on": {
    "left": "table1.column",
    "right": "table2.column"
  }
}
```

### Supported Join Types

- **INNER**: Returns records with matching values in both tables
- **LEFT**: Returns all records from left table, matching from right
- **RIGHT**: Returns all records from right table, matching from left
- **FULL OUTER**: Returns all records when match in either table

## ORDER BY Structure

```json
{
  "column": "column_name",
  "direction": "ASC|DESC"
}
```

## Data Type Conversions

The API automatically converts values for SQLite compatibility:

- **Boolean**: `true` → `1`, `false` → `0`
- **Date objects**: Converted to Unix epoch (seconds)
- **NaN/Infinity**: Converted to `null`
- **BigInt**: Converted to Number or String
- **Objects**: Converted to JSON string
- **null/undefined**: Stored as `NULL`

## Error Handling

All errors return a JSON response with an error message:

```json
{
  "error": "Error message describing what went wrong"
}
```

### Common Errors

- **400 Bad Request**: Missing required fields or invalid operation
- **404 Not Found**: Table doesn't exist in layouts
- **500 Internal Server Error**: Database error or invalid SQL structure

## Security Features

1. **Name Sanitization**: All table and column names are sanitized to prevent SQL injection
2. **Parameterized Queries**: All values use prepared statement parameters
3. **Operator Validation**: Only whitelisted operators are allowed
4. **Join Type Validation**: Only valid SQL join types accepted
5. **DELETE Safety**: DELETE requires WHERE clause to prevent accidental full table deletion

## Usage in Puppeteer Engines

### Method 1: Using the Database Query Engine (Recommended)

The easiest way to query dynamic tables is using the dedicated **Database Query** engine:

#### Step 1: Create a Job with a Task
1. Navigate to **Jobs** page
2. Create or edit a job
3. Add a new task with:
  - **Name**: Query Electronics Products
  - **Engine**: **Database Query**
  - **Parameters**: Paste your JSON query directly
  - **Output To**: (Recommended) Enter a file name (e.g., `electronics.csv`) or an absolute path. If a relative file name is given, output will be written to `logs/tmp/<output_to>`. The system logs the resolved absolute path and ensures the parent directory exists.

#### Step 2: Parameters Field
Paste the JSON query in the Parameters field. For **Output To**, specify the output file name or path as described above.

```json
{
  "operation": "select",
  "table": "products",
  "where": {
    "conditions": [
      {"column": "category", "operator": "=", "value": "Electronics"},
      {"column": "price", "operator": "<=", "value": 500}
    ],
    "logic": "AND"
  },
  "orderBy": [{"column": "price", "direction": "ASC"}],
  "limit": 10
}
```

#### Step 3: Run the Job
- Create a run for the job
- View results in the run logs
- If you set **Output To**, results will also be written as CSV to the specified file (e.g., `logs/tmp/electronics.csv`). The server log will show the resolved absolute path.

#### Output Format
The run log will display:
- Query details
- Success/error status
- For SELECT: row count and data
- For INSERT: inserted row ID
- For UPDATE/DELETE: number of rows affected
- For SELECT: If **Output To** is set, a message indicating the CSV file path (e.g., `Data (CSV format) written to: logs/tmp/electronics.csv`)

### Method 2: Using fetch API (Custom/Puppeteer Engine)

```javascript
async function queryDatabase(queryObj) {
  const response = await fetch('http://localhost:3000/api/dynamic-tables/api/query', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': cookies // Pass session cookies
    },
    body: JSON.stringify(queryObj)
  });
  
  const result = await response.json();
  
  if (!result.success) {
    throw new Error(result.error);
  }
  
  return result;
}

// Example: Select data
const users = await queryDatabase({
  operation: 'select',
  table: 'users',
  where: {
    conditions: [{column: 'active', operator: '=', value: 1}]
  }
});

console.log(`Found ${users.rowCount} active users`);
console.log(users.data);

// Example: Insert data
const insert = await queryDatabase({
  operation: 'insert',
  table: 'logs',
  values: {
    message: 'Script completed',
    timestamp: Math.floor(Date.now() / 1000),
    level: 'info'
  }
});

console.log(`Inserted row with ID: ${insert.insertId}`);

// Example: Update data
const update = await queryDatabase({
  operation: 'update',
  table: 'tasks',
  values: {
    status: 'completed',
    completed_date: Math.floor(Date.now() / 1000)
  },
  where: {
    conditions: [{column: 'id', operator: '=', value: taskId}]
  }
});

console.log(`Updated ${update.changes} rows`);
```

### Using axios (if available)

```javascript
const axios = require('axios');

async function queryDatabase(queryObj) {
  const response = await axios.post(
    'http://localhost:3000/api/dynamic-tables/api/query',
    queryObj,
    {
      headers: {'Content-Type': 'application/json'},
      withCredentials: true
    }
  );
  
  return response.data;
}
```

## Examples by Use Case

### Logging Script Results

```json
{
  "operation": "insert",
  "table": "script_logs",
  "values": {
    "script_name": "data_scraper",
    "status": "success",
    "records_processed": 150,
    "execution_time": 45.2,
    "timestamp": 1705536000
  }
}
```

### Tracking Product Inventory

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

### Cleaning Old Data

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

### Generating Reports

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
  "orderBy": [
    {"column": "total_revenue", "direction": "DESC"}
  ],
  "limit": 10
}
```

### Finding Related Records

```json
{
  "operation": "select",
  "table": "orders",
  "columns": ["orders.*", "customers.name", "customers.email"],
  "joins": [
    {
      "type": "INNER",
      "table": "customers",
      "on": {
        "left": "orders.customer_id",
        "right": "customers.id"
      }
    }
  ],
  "where": {
    "conditions": [
      {"column": "orders.status", "operator": "=", "value": "pending"}
    ]
  }
}
```

## Best Practices

1. **Always use WHERE clauses**: Especially for UPDATE and DELETE to avoid unintended changes
2. **Limit result sets**: Use `limit` to prevent memory issues with large datasets
3. **Use specific columns**: Instead of `SELECT *`, specify only needed columns for better performance
4. **Handle errors**: Always check the `success` field in responses
5. **Use transactions for multiple operations**: If you need atomicity, perform operations in sequence
6. **Index important columns**: For tables queried frequently, consider adding indexes
7. **Use appropriate operators**: Use `IN` for multiple values, `LIKE` for pattern matching
8. **Test queries carefully**: Start with SELECT to verify your WHERE conditions before UPDATE/DELETE

## Troubleshooting

### "Table not found" Error

Ensure the table exists in the layouts table and the name matches exactly (case-sensitive).

### "Invalid operator" Error

Check that your operator is in the list of supported operators. Operators are case-insensitive.

### "DELETE requires WHERE clause" Error

For safety, DELETE operations must include a WHERE clause. To delete all rows:

```json
{
  "operation": "delete",
  "table": "table_name",
  "where": {
    "conditions": [
      {"column": "id", "operator": ">", "value": 0}
    ]
  }
}
```

### "IN operator requires an array value" Error

When using the IN operator, the value must be an array:

```json
{"column": "status", "operator": "IN", "value": ["active", "pending"]}
```

### No Results Returned

- Verify your WHERE conditions are correct
- Check data types match (e.g., numbers vs strings)
- Use simpler queries to isolate the issue
- Check if table has data: `{"operation": "select", "table": "table_name"}`

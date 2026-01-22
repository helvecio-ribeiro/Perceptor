# Dynamic Table CRUD API Implementation Summary

## Overview

Successfully implemented a unified JSON-based CRUD API that allows Puppeteer engines to interact with dynamic tables. This provides full SQL flexibility while preventing SQL injection through parameterized queries and JSON structure validation.

## What Was Implemented

### 1. Unified API Endpoint

**Location**: `routes/dynamic-tables.js`

**Endpoint**: `POST /api/dynamic-tables/api/query`

**Authentication**: Session-based (no additional security needed as engines run on same server)

### 2. Core Operations

All operations use the same endpoint with different JSON structures:

#### SELECT
- Full column selection with wildcards or specific columns
- WHERE clause with multiple conditions (AND/OR logic)
- JOIN support (INNER, LEFT, RIGHT, FULL OUTER)
- GROUP BY for aggregations
- ORDER BY with ASC/DESC
- LIMIT and OFFSET for pagination
- Parameterized queries prevent SQL injection

#### INSERT
- Add new rows with automatic type conversion
- Handles: booleans → 0/1, dates → epoch, NaN/Infinity → null
- Returns insertId and changes count

#### UPDATE
- Update specific rows using WHERE clause
- Same type conversion as INSERT
- Returns changes count

#### DELETE
- Remove rows (requires WHERE clause for safety)
- Prevents accidental full table deletion
- Returns changes count

#### UPLOAD
- Upload CSV rows into a table (headers ignored)
- CSV must match table schema order (excluding identity/PK columns)
- Returns rowsInserted count

#### UPLOAD
- Upload CSV rows (ignores header)
- CSV must match table schema order
- Inserts one row per CSV row
- Returns rowsInserted count

### 3. Security Features

1. **Name Sanitization**: All table/column names sanitized to prevent SQL injection
2. **Parameterized Queries**: All values use prepared statement parameters
3. **Operator Validation**: Whitelist of allowed operators
4. **Join Type Validation**: Only valid SQL join types accepted
5. **DELETE Safety**: Requires WHERE clause to prevent accidental data loss

### 4. Helper Functions

- `buildWhereClause(where)`: Constructs parameterized WHERE clauses from JSON
- `handleSelect(query, tableName)`: Processes SELECT operations with joins
- `handleInsert(query, tableName)`: Processes INSERT with type conversion
- `handleUpdate(query, tableName)`: Processes UPDATE operations
- `handleDelete(query, tableName)`: Processes DELETE with safety checks
- `handleUpload(query, tableName)`: Processes CSV upload into a table

### 5. Documentation

Created comprehensive documentation:

1. **DYNAMIC_TABLE_API.md** (24KB)
   - Complete API reference
   - JSON structure for all operations
   - Field reference and examples
   - WHERE clause syntax
   - JOIN structure
   - Error handling
   - Security features
   - Usage in Puppeteer engines
   - Examples by use case
   - Best practices
   - Troubleshooting guide

2. **scripts/database-crud-demo.json**
   - Example Puppeteer engine script
   - Demonstrates all CRUD operations
   - Shows real-world use cases:
     - Inserting multiple products
     - Querying with filters
     - Updating prices and stock
     - Deleting rows
     - Aggregations with GROUP BY
     - Price range queries

3. **test-dynamic-table-api.js**
   - Simple Node.js test script
   - Tests all operations
   - Verifies API responses
   - Useful for development/debugging

### 6. Documentation Updates

Updated existing documentation:

1. **TRAINING.md**
   - Added unified CRUD API to routes/dynamic-tables.js section
   - Listed all helper functions
   - Documented engine API endpoint
   - Added reference to DYNAMIC_TABLE_API.md

2. **README.md**
   - Added "Engine Integration" bullet under Excel Import feature
   - Listed SQL capabilities (JOINs, WHERE, GROUP BY, ORDER BY)
   - Added link to DYNAMIC_TABLE_API.md

## JSON Structure Examples

### Simple SELECT
```json
{
  "operation": "select",
  "table": "users",
  "columns": ["id", "username", "email"],
  "where": {
    "conditions": [
      {"column": "active", "operator": "=", "value": 1}
    ]
  },
  "limit": 10
}
```

### SELECT with JOIN
```json
{
  "operation": "select",
  "table": "orders",
  "columns": ["orders.id", "customers.name"],
  "joins": [
    {
      "type": "INNER",
      "table": "customers",
      "on": {
        "left": "orders.customer_id",
        "right": "customers.id"
      }
    }
  ]
}
```

### INSERT
```json
{
  "operation": "insert",
  "table": "products",
  "values": {
    "name": "New Product",
    "price": 29.99,
    "in_stock": true
  }
}
```

### UPDATE
```json
{
  "operation": "update",
  "table": "products",
  "values": {"price": 24.99},
  "where": {
    "conditions": [
      {"column": "id", "operator": "=", "value": 42}
    ]
  }
}
```

### DELETE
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

## Usage in Puppeteer Engines

Engines can use standard fetch API:

```javascript
async function queryDatabase(queryObj) {
  const response = await fetch('http://localhost:3000/api/dynamic-tables/api/query', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': cookies // Session cookies
    },
    body: JSON.stringify(queryObj)
  });
  
  const result = await response.json();
  
  if (!result.success) {
    throw new Error(result.error);
  }
  
  return result;
}

// Use it
const users = await queryDatabase({
  operation: 'select',
  table: 'users',
  where: {
    conditions: [{column: 'active', operator: '=', value: 1}]
  }
});

console.log(`Found ${users.rowCount} active users`);
```

## Supported Operators

- **Comparison**: `=`, `!=`, `<>`, `>`, `<`, `>=`, `<=`
- **Pattern**: `LIKE`
- **Set**: `IN` (requires array value)
- **Null**: `IS NULL`, `IS NOT NULL` (no value needed)

## Supported Join Types

- **INNER**: Returns matching records from both tables
- **LEFT**: Returns all from left table, matching from right
- **RIGHT**: Returns all from right table, matching from left
- **FULL OUTER**: Returns all records when match in either table

## Data Type Conversions

Automatic conversion for SQLite compatibility:

- **Boolean**: `true` → 1, `false` → 0
- **Date objects**: Converted to Unix epoch (seconds)
- **NaN/Infinity**: Converted to `null`
- **BigInt**: Converted to Number or String
- **Objects**: Converted to JSON string
- **null/undefined**: Stored as `NULL`

## Error Responses

All errors return JSON with error message:

```json
{
  "error": "Error message describing what went wrong"
}
```

Common HTTP status codes:
- **400**: Bad Request (invalid operation or missing fields)
- **404**: Table not found in layouts
- **500**: Internal Server Error (database error)

## Testing

1. **Manual Testing**:
   ```bash
   node test-dynamic-table-api.js
   ```

2. **Using curl**:
   ```bash
   curl -X POST http://localhost:3000/api/dynamic-tables/api/query \
     -H "Content-Type: application/json" \
     -d '{"operation":"select","table":"demo_products","limit":5}'
   ```

3. **In Puppeteer Engine**:
   - Use scripts/database-crud-demo.json as reference
   - Run through job editor as custom engine tasks

## Files Modified/Created

### Modified
- `routes/dynamic-tables.js` - Added unified API endpoint and helper functions
- `TRAINING.md` - Updated routes/dynamic-tables.js section
- `README.md` - Added engine integration details

### Created
- `DYNAMIC_TABLE_API.md` - Complete API documentation (24KB)
- `scripts/database-crud-demo.json` - Example Puppeteer engine script
- `test-dynamic-table-api.js` - Simple test script
- `DYNAMIC_TABLE_CRUD_SUMMARY.md` - This summary document

## Next Steps

To use this API in production:

1. **Create Dynamic Tables**: Use Excel import feature to create tables
2. **Test API**: Run test-dynamic-table-api.js to verify functionality
3. **Create Engine Scripts**: Use database-crud-demo.json as template
4. **Add to Jobs**: Create jobs with tasks that use the custom engine
5. **Monitor Results**: Check run logs for query results

## Best Practices

1. **Always use WHERE clauses**: Especially for UPDATE and DELETE
2. **Limit result sets**: Use `limit` to prevent memory issues
3. **Use specific columns**: Instead of `SELECT *` for better performance
4. **Handle errors**: Always check the `success` field in responses
5. **Test queries carefully**: Start with SELECT before UPDATE/DELETE
6. **Use appropriate operators**: Use `IN` for multiple values, `LIKE` for patterns
7. **Index important columns**: For frequently queried tables

## Security Considerations

1. All table/column names are sanitized
2. All values are parameterized
3. Only whitelisted operators allowed
4. Only valid join types accepted
5. DELETE requires WHERE clause
6. No raw SQL injection possible
7. Session-based authentication (already logged in user)

## Performance Notes

- Synchronous SQLite operations (better-sqlite3)
- Prepared statements cached by SQLite
- Efficient for moderate data volumes
- Consider indexing for large tables
- Use LIMIT/OFFSET for pagination

## Limitations

1. No support for sub-queries (can be added if needed)
2. No support for UNION/INTERSECT/EXCEPT (can be added)
3. No transaction support across multiple operations
4. Limited to single database (perceptor.db)
5. No schema modifications (CREATE/ALTER/DROP table)

## Future Enhancements

Possible additions if needed:

1. Transaction support for atomic multi-operation queries
2. Batch operations (multiple queries in one request)
3. Sub-query support
4. UNION/INTERSECT operations
5. Custom SQL functions
6. Query result caching
7. Async operations for long-running queries
8. WebSocket support for real-time updates

## Support

For questions or issues:
- See DYNAMIC_TABLE_API.md for complete documentation
- Check test-dynamic-table-api.js for working examples
- Review scripts/database-crud-demo.json for Puppeteer usage
- Consult TRAINING.md for codebase context

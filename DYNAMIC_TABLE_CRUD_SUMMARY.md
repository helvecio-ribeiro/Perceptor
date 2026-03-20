# Dynamic Table Query API Summary

The current implementation provides a unified JSON endpoint for CRUD-style operations on dynamic tables:

```text
POST /api/dynamic-tables/api/query
```

Implemented operations:

- `select`
- `insert`
- `update`
- `delete`
- `upload`

Key implementation facts:

- table existence is checked against the `layouts` table
- values are parameterized
- identifiers are sanitized to simple names
- `delete` requires a `where` clause
- `update` auto-populates `modified_date` and `modified_by`
- `upload` reads CSV from an absolute path or from `logs/tmp/`

Important limitation:

- the current sanitization logic does not support arbitrary SQL expressions, aliases, or dotted identifiers in the documented-safe path

Primary implementation file:

- `routes/dynamic-tables.js`

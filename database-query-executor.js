const db = require('./db');
const fs = require('fs');
const path = require('path');

function resolveRuntimeFilePath(filePath, options = {}) {
  const candidate = String(filePath || '').trim();
  if (!candidate) return candidate;

  if (path.isAbsolute(candidate)) {
    throw new Error('Absolute paths are not allowed. Use a path relative to the run temp directory.');
  }

  if (!path.dirname(candidate) || path.dirname(candidate) === '.') {
    if (options.runTempDir) {
      return path.resolve(options.runTempDir, candidate);
    }
    return path.resolve(__dirname, 'logs', 'tmp', candidate);
  }

  if (/^\.?\/?logs\/tmp\//.test(candidate) && options.runTempDir) {
    const relativeToTmp = candidate.replace(/^\.?\/?logs\/tmp\//, '');
    return path.resolve(options.runTempDir, relativeToTmp);
  }

  if (options.runTempDir) {
    return path.resolve(options.runTempDir, candidate);
  }
  return path.resolve(__dirname, 'logs', 'tmp', candidate);
}

// Sanitize table/column names
function sanitizeName(name) {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^[0-9]/, '_$&')
    .substring(0, 63);
}

// Helper function to build WHERE clause
function buildWhereClause(where) {
  if (!where || !where.conditions || where.conditions.length === 0) {
    return { clause: '', params: [] };
  }
  
  const logic = where.logic || 'AND';
  const conditions = [];
  const params = [];
  
  for (const condition of where.conditions) {
    const column = sanitizeName(condition.column);
    const operator = condition.operator || '=';
    
    // Validate operator
    const validOperators = ['=', '!=', '<>', '>', '<', '>=', '<=', 'LIKE', 'IN', 'IS NULL', 'IS NOT NULL'];
    if (!validOperators.includes(operator.toUpperCase())) {
      throw new Error(`Invalid operator: ${operator}`);
    }
    
    if (operator.toUpperCase() === 'IS NULL' || operator.toUpperCase() === 'IS NOT NULL') {
      conditions.push(`${column} ${operator}`);
    } else if (operator.toUpperCase() === 'IN') {
      if (!Array.isArray(condition.value)) {
        throw new Error('IN operator requires an array value');
      }
      const placeholders = condition.value.map(() => '?').join(', ');
      conditions.push(`${column} IN (${placeholders})`);
      params.push(...condition.value);
    } else {
      conditions.push(`${column} ${operator} ?`);
      params.push(condition.value);
    }
  }
  
  const clause = conditions.length > 0 ? `WHERE ${conditions.join(` ${logic} `)}` : '';
  return { clause, params };
}

// Helper function to handle SELECT
function handleSelect(query, tableName) {
  // Build column list
  let columns = '*';
  if (query.columns && Array.isArray(query.columns) && query.columns.length > 0) {
    columns = query.columns.map(col => sanitizeName(col)).join(', ');
  }
  
  // Start building the query
  let sql = `SELECT ${columns} FROM ${tableName}`;
  const params = [];
  
  // Handle JOINs
  if (query.joins && Array.isArray(query.joins)) {
    for (const join of query.joins) {
      const joinType = (join.type || 'INNER').toUpperCase();
      const joinTable = sanitizeName(join.table);
      
      // Validate join type
      const validJoinTypes = ['INNER', 'LEFT', 'RIGHT', 'FULL OUTER'];
      if (!validJoinTypes.includes(joinType)) {
        throw new Error(`Invalid join type: ${joinType}`);
      }
      
      // Build ON clause
      const leftCol = sanitizeName(join.on.left);
      const rightCol = sanitizeName(join.on.right);
      
      sql += ` ${joinType} JOIN ${joinTable} ON ${leftCol} = ${rightCol}`;
    }
  }
  
  // Handle WHERE clause
  if (query.where) {
    const { clause, params: whereParams } = buildWhereClause(query.where);
    if (clause) {
      sql += ` ${clause}`;
      params.push(...whereParams);
    }
  }
  
  // Handle GROUP BY
  if (query.groupBy && Array.isArray(query.groupBy) && query.groupBy.length > 0) {
    const groupColumns = query.groupBy.map(col => sanitizeName(col)).join(', ');
    sql += ` GROUP BY ${groupColumns}`;
  }
  
  // Handle ORDER BY
  if (query.orderBy && Array.isArray(query.orderBy) && query.orderBy.length > 0) {
    const orderClauses = query.orderBy.map(order => {
      const column = sanitizeName(order.column);
      const direction = (order.direction || 'ASC').toUpperCase();
      if (direction !== 'ASC' && direction !== 'DESC') {
        throw new Error(`Invalid order direction: ${direction}`);
      }
      return `${column} ${direction}`;
    });
    sql += ` ORDER BY ${orderClauses.join(', ')}`;
  }
  
  // Handle LIMIT and OFFSET
  if (query.limit !== undefined) {
    sql += ` LIMIT ?`;
    params.push(query.limit);
  }
  if (query.offset !== undefined) {
    sql += ` OFFSET ?`;
    params.push(query.offset);
  }
  
  // Execute query
  const stmt = db.prepare(sql);
  const rows = stmt.all(...params);
  
  return {
    success: true,
    operation: 'select',
    rowCount: rows.length,
    data: rows
  };
}

// Helper function to handle INSERT
function handleInsert(query, tableName) {
  if (!query.values || typeof query.values !== 'object') {
    throw new Error('INSERT requires values object');
  }
  
  const columns = Object.keys(query.values).map(col => sanitizeName(col));
  const placeholders = columns.map(() => '?').join(', ');
  const values = Object.values(query.values);
  
  // Convert values
  const convertedValues = values.map(val => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (val instanceof Date) return Math.floor(val.getTime() / 1000);
    if (typeof val === 'bigint') {
      const num = Number(val);
      return Number.isFinite(num) ? num : val.toString();
    }
    if (typeof val === 'number') {
      if (isNaN(val) || !isFinite(val)) return null;
      return val;
    }
    if (typeof val === 'object') return JSON.stringify(val);
    return val;
  });
  
  const sql = `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
  const stmt = db.prepare(sql);
  const result = stmt.run(...convertedValues);
  
  return {
    success: true,
    operation: 'insert',
    insertId: result.lastInsertRowid,
    changes: result.changes
  };
}

// Helper function to handle UPDATE
function handleUpdate(query, tableName) {
  if (!query.values || typeof query.values !== 'object') {
    throw new Error('UPDATE requires values object');
  }
  
  const setClauses = [];
  const params = [];
  
  for (const [column, value] of Object.entries(query.values)) {
    setClauses.push(`${sanitizeName(column)} = ?`);
    
    // Convert value
    let convertedValue = value;
    if (value === null || value === undefined) convertedValue = null;
    else if (typeof value === 'boolean') convertedValue = value ? 1 : 0;
    else if (value instanceof Date) convertedValue = Math.floor(value.getTime() / 1000);
    else if (typeof value === 'bigint') {
      const num = Number(value);
      convertedValue = Number.isFinite(num) ? num : value.toString();
    }
    else if (typeof value === 'number') {
      if (isNaN(value) || !isFinite(value)) convertedValue = null;
      else convertedValue = value;
    } else if (typeof value === 'object') convertedValue = JSON.stringify(value);
    
    params.push(convertedValue);
  }
  
  let sql = `UPDATE ${tableName} SET ${setClauses.join(', ')}`;
  
  // Handle WHERE clause
  if (query.where) {
    const { clause, params: whereParams } = buildWhereClause(query.where);
    if (clause) {
      sql += ` ${clause}`;
      params.push(...whereParams);
    }
  }
  
  const stmt = db.prepare(sql);
  const result = stmt.run(...params);
  
  return {
    success: true,
    operation: 'update',
    changes: result.changes
  };
}

// Helper function to handle DELETE
function handleDelete(query, tableName) {
  let sql = `DELETE FROM ${tableName}`;
  const params = [];
  
  // Handle WHERE clause
  if (query.where) {
    const { clause, params: whereParams } = buildWhereClause(query.where);
    if (clause) {
      sql += ` ${clause}`;
      params.push(...whereParams);
    }
  } else {
    // Require WHERE clause for DELETE to prevent accidental full table deletion
    throw new Error('DELETE requires WHERE clause for safety. Use where: {conditions: [{column: "id", operator: ">", value: 0}]} to delete all rows.');
  }
  
  const stmt = db.prepare(sql);
  const result = stmt.run(...params);
  
  return {
    success: true,
    operation: 'delete',
    changes: result.changes
  };
}

function parseCsv(content) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];

    if (inQuotes) {
      if (char === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char === '\r') {
      if (content[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw new Error('Invalid CSV format: unmatched quote');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function coerceCsvValue(value) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function handleUpload(query, tableName, options = {}) {
  if (!query.source || typeof query.source !== 'string') {
    throw new Error('UPLOAD requires source CSV path');
  }
  
  if (!query.source.toLowerCase().endsWith('.csv')) {
    throw new Error('UPLOAD source must be a .csv file');
  }

  const resolvedSourcePath = resolveRuntimeFilePath(query.source, options);
  if (options.runTempDir) {
    const relativeToRunTemp = path.relative(options.runTempDir, resolvedSourcePath);
    if (relativeToRunTemp.startsWith('..') || path.isAbsolute(relativeToRunTemp)) {
      throw new Error('UPLOAD source must stay within the run temp directory.');
    }
  }

  if (!fs.existsSync(resolvedSourcePath)) {
    throw new Error(`CSV source not found: ${resolvedSourcePath}`);
  }

  const csvContent = fs.readFileSync(resolvedSourcePath, 'utf8');
  const rows = parseCsv(csvContent);
  if (rows.length <= 1) {
    return { success: true, operation: 'upload', rowsInserted: 0 };
  }

  const columns = db.prepare(`PRAGMA table_info(${tableName})`)
    .all()
    .filter(col => col.pk === 0)
    .map(col => sanitizeName(col.name));
  if (columns.length === 0) {
    throw new Error(`Table ${tableName} has no columns`);
  }

  const auditColumns = ['created_date', 'modified_date', 'modified_by'];
  const uploadColumns = columns.filter(column => !auditColumns.includes(column.toLowerCase()));
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
  const stmt = db.prepare(sql);
  const now = Math.floor(Date.now() / 1000);

  let inserted = 0;
  const dataRows = rows.slice(1).filter(row => row.some(cell => String(cell || '').trim() !== ''));

  for (const row of dataRows) {
    let values;

    if (row.length === columns.length) {
      values = row.map(coerceCsvValue);
    } else if (row.length === uploadColumns.length) {
      const baseValues = row.map(coerceCsvValue);
      values = columns.map((column) => {
        const lowerColumn = column.toLowerCase();
        const uploadIndex = uploadColumns.findIndex((uploadColumn) => uploadColumn === column);
        if (uploadIndex >= 0) {
          return baseValues[uploadIndex];
        }
        if (lowerColumn === 'created_date' || lowerColumn === 'modified_date') {
          return now;
        }
        if (lowerColumn === 'modified_by') {
          return query.userId || null;
        }
        return null;
      });
    } else {
      throw new Error(
        `CSV column count (${row.length}) does not match table schema (${columns.length}). `
        + `Expected either ${uploadColumns.length} business columns (${uploadColumns.join(', ')}) `
        + `or ${columns.length} full columns (${columns.join(', ')})`
      );
    }
    const result = stmt.run(...values);
    inserted += result.changes;
  }

  return {
    success: true,
    operation: 'upload',
    rowsInserted: inserted
  };
}

// Main execution function
function executeDatabaseQuery(query, options = {}) {
  if (!query || !query.operation || !query.table) {
    throw new Error('Missing required fields: operation and table');
  }
  
  const operation = query.operation.toLowerCase();
  const tableName = sanitizeName(query.table);
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  if (!layout) {
    throw new Error(`Table ${tableName} not found`);
  }
  
  switch (operation) {
    case 'select':
      return handleSelect(query, tableName);
    case 'insert':
      return handleInsert(query, tableName);
    case 'update':
      return handleUpdate(query, tableName);
    case 'delete':
      return handleDelete(query, tableName);
    case 'upload':
      return handleUpload(query, tableName, options);
    default:
      throw new Error(`Invalid operation: ${operation}`);
  }
}

module.exports = { executeDatabaseQuery };

const db = require('./db');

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
    if (typeof val === 'number') {
      if (isNaN(val) || !isFinite(val)) return null;
      if (typeof val === 'bigint') {
        const num = Number(val);
        return isFinite(num) ? num : val.toString();
      }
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
    else if (typeof value === 'number') {
      if (isNaN(value) || !isFinite(value)) convertedValue = null;
      else if (typeof value === 'bigint') {
        const num = Number(value);
        convertedValue = isFinite(num) ? num : value.toString();
      } else convertedValue = value;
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

// Main execution function
function executeDatabaseQuery(query) {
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
    default:
      throw new Error(`Invalid operation: ${operation}`);
  }
}

module.exports = { executeDatabaseQuery };

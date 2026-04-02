const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const path = require('path');
const fs = require('fs');
const { requireAdmin, requireAuth } = require('./access-control');

// Configure multer for file upload
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
      cb(null, true);
    } else {
      cb(new Error('Only Excel files (.xlsx, .xls) and CSV files are allowed'));
    }
  }
});

router.use(requireAuth);
router.use(requireAdmin);

// Sanitize table/column names
function sanitizeName(name) {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_') // Replace non-alphanumeric with underscore
    .replace(/^[0-9]/, '_$&') // Prefix with underscore if starts with number
    .substring(0, 63); // SQLite identifier limit
}

// Check if Excel cell contains a date
function isExcelDate(cell) {
  if (!cell || !cell.w) return false;
  // Check for common date patterns in formatted value
  const datePattern = /\d{1,4}[-\/]\d{1,2}[-\/]\d{1,4}|\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}/;
  return datePattern.test(cell.w);
}

// Convert Excel serial date number to Unix epoch (seconds)
function excelDateToUnixEpoch(excelDate) {
  // Excel epoch: January 1, 1900 (with 1900 leap year bug)
  // Unix epoch: January 1, 1970
  const excelEpoch = new Date(1899, 11, 30); // Dec 30, 1899 (accounts for Excel bug)
  const msPerDay = 24 * 60 * 60 * 1000;
  const date = new Date(excelEpoch.getTime() + excelDate * msPerDay);
  return Math.floor(date.getTime() / 1000);
}

// Infer column type from sample values
function inferColumnType(values, isDateColumn = false) {
  // Filter out null, undefined, empty strings, and invalid numbers
  const sample = values.slice(0, 100).filter(v => {
    if (v == null || v === '') return false;
    // Filter out NaN, Infinity, -Infinity
    if (typeof v === 'number' && !isFinite(v)) return false;
    return true;
  });
  
  if (sample.length === 0) return 'TEXT';
  
  // If marked as date column, it's INTEGER (Unix epoch)
  if (isDateColumn) return 'INTEGER';
  
  // Check if all values are booleans (treat as INTEGER in SQLite)
  const allBooleans = sample.every(v => typeof v === 'boolean');
  if (allBooleans) return 'INTEGER';
  
  // Check if all values look like Unix epoch timestamps (10 digits)
  const allEpochTimestamps = sample.every(v => {
    if (typeof v === 'number') {
      return Number.isInteger(v) && v >= 946684800 && v <= 4102444800; // Years 2000-2100
    }
    return false;
  });
  if (allEpochTimestamps) return 'INTEGER';
  
  // Check if all values are integers
  const allIntegers = sample.every(v => {
    if (typeof v === 'number') return Number.isInteger(v) && v <= Number.MAX_SAFE_INTEGER;
    if (typeof v === 'string') {
      const num = parseFloat(v);
      return !isNaN(num) && Number.isInteger(num) && num <= Number.MAX_SAFE_INTEGER && !v.startsWith('0');
    }
    if (typeof v === 'bigint') return true;
    return false;
  });
  
  if (allIntegers) return 'INTEGER';
  
  // Check if all values are numbers (float/real)
  const allNumbers = sample.every(v => {
    if (typeof v === 'number') return true;
    if (typeof v === 'string') return !isNaN(parseFloat(v));
    return false;
  });
  
  if (allNumbers) return 'REAL';
  
  // Default to TEXT
  return 'TEXT';
}

function escapeCsvValue(value) {
  if (value == null) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

// Parse Excel file and extract data
function parseExcelFile(filePath) {
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0]; // Use first sheet
  const sheet = workbook.Sheets[sheetName];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  
  // Extract headers from first row
  const headers = [];
  for (let col = range.s.c; col <= range.e.c; col++) {
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c: col })];
    const headerName = cell ? String(cell.v).trim() : `Column${col + 1}`;
    headers.push(sanitizeName(headerName));
  }
  
  // Extract data rows
  const rows = [];
  const dateColumns = new Set(); // Track which columns contain dates
  
  for (let row = range.s.r + 1; row <= range.e.r; row++) {
    const rowData = {};
    let hasData = false;
    
    for (let col = range.s.c; col <= range.e.c; col++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })];
      const header = headers[col];
      
      if (!cell || cell.t === 'e') {
        rowData[header] = null;
      } else {
        let value = cell.v;
        
        // Detect and convert dates to Unix epoch
        // Excel dates: cell.t === 'd' or cell.t === 'n' with date format
        if (cell.t === 'd' || (cell.t === 'n' && cell.w && isExcelDate(cell))) {
          dateColumns.add(header);
          // Convert JavaScript Date to Unix epoch (seconds)
          if (value instanceof Date) {
            value = Math.floor(value.getTime() / 1000);
          } else if (typeof value === 'number') {
            // Excel serial date number to Unix epoch
            value = Math.floor(excelDateToUnixEpoch(value));
          }
        }
        
        rowData[header] = value;
        hasData = true;
      }
    }
    
    if (hasData) rows.push(rowData);
  }
  
  // Infer types based on actual values
  const columnTypes = {};
  headers.forEach(header => {
    const values = rows.map(r => r[header]);
    const isDateColumn = dateColumns.has(header);
    columnTypes[header] = inferColumnType(values, isDateColumn);
  });
  
  return { headers, rows, columnTypes, dateColumns: Array.from(dateColumns) };
}

// Upload and parse Excel file
router.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  
  try {
    const name = req.body.name;
    const description = req.body.description || '';
    
    if (!name) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Layout name is required' });
    }
    
    const { headers, rows, columnTypes, dateColumns } = parseExcelFile(req.file.path);
    
    // Clean up uploaded file
    fs.unlinkSync(req.file.path);
    
    // Generate table name from layout name
    const table_name = sanitizeName(name);
    
    // Count formulas (if any) - not critical for this implementation
    const hasFormulas = false; // Excel library gives computed values only
    
    res.json({
      success: true,
      name,
      description,
      table_name,
      headers,
      columnTypes,
      dateColumns, // List of columns containing dates
      sampleRows: rows.slice(0, 5), // First 5 rows for preview
      rows, // Full dataset for table creation
      totalRows: rows.length,
      hasFormulas,
      data: rows // Send all data for table creation
    });
  } catch (error) {
    // Clean up file on error
    if (req.file) {
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    }
    res.status(500).json({ error: error.message });
  }
});

// Create table from parsed data
router.post('/create-table', (req, res) => {
  const { name, description, tableName, columns, data } = req.body;
  
  if (!tableName || !columns || !data) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  
  try {
    console.log('Creating table with columns:', JSON.stringify(columns));
    console.log('Sample data row:', JSON.stringify(data[0]));
    
    const now = Math.floor(Date.now() / 1000);
    const safeTableName = sanitizeName(tableName);
    
    const auditColumns = [
      { name: 'created_date', type: 'INTEGER' },
      { name: 'modified_date', type: 'INTEGER' },
      { name: 'modified_by', type: 'INTEGER' },
    ];
    const normalizedInputColumns = columns.map(col => ({
      ...col,
      name: col.name.trim()
    }));
    const inputColumnNames = normalizedInputColumns.map(col => col.name.toLowerCase());
    const auditDefs = auditColumns
      .filter(col => !inputColumnNames.includes(col.name))
      .map(col => `${col.name} ${col.type}`);

    // Build CREATE TABLE statement
    const columnDefs = normalizedInputColumns.map(col => `${col.name} ${col.type}`).join(', ');
    const allDefs = [columnDefs, ...auditDefs].filter(Boolean).join(', ');
    const createTableSQL = `CREATE TABLE ${safeTableName} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${allDefs})`;
    
    // Create the table
    db.prepare(createTableSQL).run();
    
    // Insert data
    if (data.length > 0) {
      const columnNames = normalizedInputColumns.map(c => c.name);
      const hasCreatedDate = columnNames.some(name => name.toLowerCase() === 'created_date');
      const hasModifiedDate = columnNames.some(name => name.toLowerCase() === 'modified_date');
      const hasModifiedBy = columnNames.some(name => name.toLowerCase() === 'modified_by');
      const insertColumns = [...columnNames];
      if (!hasCreatedDate) insertColumns.push('created_date');
      if (!hasModifiedDate) insertColumns.push('modified_date');
      if (!hasModifiedBy) insertColumns.push('modified_by');
      const placeholders = columnNames.map(() => '?').join(', ');
      const allPlaceholders = insertColumns.map(() => '?').join(', ');
      const insertSQL = `INSERT INTO ${safeTableName} (${insertColumns.join(', ')}) VALUES (${allPlaceholders})`;
      const insertStmt = db.prepare(insertSQL);
      
      // Batch insert
      const insert = db.transaction((rows) => {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          try {
            const values = columnNames.map(col => {
              let val = row[col];
              
              // Handle undefined and null
              if (val === undefined || val === null) {
                return null;
              }
              
              // Convert booleans to 0/1 for SQLite
              if (typeof val === 'boolean') {
                return val ? 1 : 0;
              }
              
              // Handle numbers with edge cases
              if (typeof val === 'number') {
                // NaN, Infinity, -Infinity are not valid in SQLite
                if (!isFinite(val)) {
                  console.warn(`Row ${i}, column ${col}: Invalid number (${val}), converting to null`);
                  return null;
                }
                return val;
              }
              
              // Handle BigInt - convert to number if safe, otherwise string
              if (typeof val === 'bigint') {
                if (val <= Number.MAX_SAFE_INTEGER && val >= Number.MIN_SAFE_INTEGER) {
                  return Number(val);
                }
                return val.toString();
              }
              
              // Handle Date objects that weren't converted during parsing
              if (val instanceof Date) {
                if (isNaN(val.getTime())) {
                  console.warn(`Row ${i}, column ${col}: Invalid date, converting to null`);
                  return null;
                }
                return Math.floor(val.getTime() / 1000); // Convert to Unix epoch
              }
              
              // Handle strings (including empty strings - they're valid)
              if (typeof val === 'string') {
                return val;
              }
              
              // Convert objects/arrays to JSON strings for SQLite compatibility
              if (typeof val === 'object') {
                return JSON.stringify(val);
              }
              
              // Handle any other type (Symbol, Function, etc.) - convert to string
              console.warn(`Row ${i}, column ${col}: Unexpected type ${typeof val}, converting to string`);
              return String(val);
            });
            if (!hasCreatedDate) values.push(now);
            if (!hasModifiedDate) values.push(now);
            if (!hasModifiedBy) values.push(req.session.userId);
            insertStmt.run(...values);
          } catch (err) {
            console.error(`Error inserting row ${i}:`, err.message);
            console.error('Row data:', JSON.stringify(row));
            console.error('Column names:', columnNames);
            throw err;
          }
        }
      });
      
      insert(data);
    }
    
    // Store layout metadata
    console.log('Storing layout metadata...');
    const columnConfig = JSON.stringify(columns);
    const layoutStmt = db.prepare('INSERT INTO layouts (name, description, table_name, column_config, created_date, modified_date, modified_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const result = layoutStmt.run(name, description, safeTableName, columnConfig, now, now, req.session.userId);
    
    res.json({ 
      success: true, 
      layoutId: result.lastInsertRowid,
      tableName: safeTableName,
      rowsInserted: data.length
    });
  } catch (error) {
    // Rollback: drop table if it was created
    try {
      db.prepare(`DROP TABLE IF EXISTS ${sanitizeName(tableName)}`).run();
    } catch (e) {}
    
    res.status(500).json({ error: error.message });
  }
});

// Get data from a dynamic table
router.get('/:tableName/export.csv', (req, res) => {
  const { tableName } = req.params;

  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  if (!layout) {
    return res.status(404).json({ error: 'Table not found' });
  }

  try {
    const columns = db.prepare(`PRAGMA table_info(${tableName})`).all().map(col => col.name);
    const rows = db.prepare(`SELECT * FROM ${tableName}`).all();
    const csvLines = [
      columns.map(escapeCsvValue).join(','),
      ...rows.map((row) => columns.map((column) => escapeCsvValue(row[column])).join(',')),
    ];
    const fileName = `${sanitizeName(tableName) || 'layout'}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(csvLines.join('\n'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/:tableName', (req, res) => {
  const { tableName } = req.params;
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  
  if (!layout) {
    return res.status(404).json({ error: 'Table not found' });
  }
  
  try {
    // Support ?all=true
    if (req.query.all === 'true') {
      const data = db.prepare(`SELECT * FROM ${tableName}`).all();
      return res.json(data);
    }
    
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 50;
    const offset = (page - 1) * pageSize;
    
    const totalCount = db.prepare(`SELECT COUNT(*) as count FROM ${tableName}`).get().count;
    const data = db.prepare(`SELECT * FROM ${tableName} LIMIT ? OFFSET ?`).all(pageSize, offset);
    
    res.json({ data, total: totalCount });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Add a new row to a dynamic table
router.post('/:tableName/rows', (req, res) => {
  const { tableName } = req.params;
  const rowData = req.body;
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  
  if (!layout) {
    return res.status(404).json({ error: 'Table not found' });
  }
  
  try {
    // Build INSERT statement
    const columns = Object.keys(rowData).filter(key => key.toLowerCase() !== 'id'); // Exclude ID, it's auto-generated
    const placeholders = columns.map(() => '?').join(', ');
    const columnNames = columns.map(col => sanitizeName(col)).join(', ');
    const values = columns.map(col => rowData[col]);
    
    const stmt = db.prepare(`INSERT INTO ${tableName} (${columnNames}) VALUES (${placeholders})`);
    const result = stmt.run(...values);
    
    res.json({ message: 'Row added successfully', id: result.lastInsertRowid });
  } catch (error) {
    console.error('Error adding row:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update a row in a dynamic table
router.put('/:tableName', (req, res) => {
  const { tableName } = req.params;
  const rowData = req.body;
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  
  if (!layout) {
    return res.status(404).json({ error: 'Table not found' });
  }
  
  try {
    const now = Math.floor(Date.now() / 1000);
    // Find the ID column (case insensitive)
    const columns = Object.keys(rowData);
    const idColumn = columns.find(col => col.toLowerCase() === 'id');
    
    if (!idColumn) {
      return res.status(400).json({ error: 'Row must have an ID field' });
    }
    
    const idValue = rowData[idColumn];
    
    // Build UPDATE statement
    const updateColumns = columns.filter(col => col.toLowerCase() !== 'id');
    const lowerColumns = updateColumns.map(col => col.toLowerCase());
    if (!lowerColumns.includes('modified_date')) {
      updateColumns.push('modified_date');
      rowData.modified_date = now;
    }
    if (!lowerColumns.includes('modified_by')) {
      updateColumns.push('modified_by');
      rowData.modified_by = req.session.userId;
    }
    const setClause = updateColumns.map(col => `${sanitizeName(col)} = ?`).join(', ');
    const values = updateColumns.map(col => rowData[col]);
    
    const stmt = db.prepare(`UPDATE ${tableName} SET ${setClause} WHERE ${sanitizeName(idColumn)} = ?`);
    const result = stmt.run(...values, idValue);
    
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Row not found' });
    }
    
    res.json({ message: 'Row updated successfully', changes: result.changes });
  } catch (error) {
    console.error('Error updating row:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete a row from a dynamic table
router.delete('/:tableName/:id', (req, res) => {
  const { tableName, id } = req.params;
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  
  if (!layout) {
    return res.status(404).json({ error: 'Table not found' });
  }
  
  try {
    // Try to find the ID column in the table
    const tableInfo = db.prepare(`PRAGMA table_info(${tableName})`).all();
    const idColumn = tableInfo.find(col => col.name.toLowerCase() === 'id');
    
    if (!idColumn) {
      return res.status(400).json({ error: 'Table has no ID column' });
    }
    
    const stmt = db.prepare(`DELETE FROM ${tableName} WHERE ${sanitizeName(idColumn.name)} = ?`);
    const result = stmt.run(id);
    
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Row not found' });
    }
    
    res.json({ message: 'Row deleted successfully', changes: result.changes });
  } catch (error) {
    console.error('Error deleting row:', error);
    res.status(500).json({ error: error.message });
  }
});

// Unified CRUD API for engines
// Accepts JSON query structure to perform any SQL operation safely
router.post('/api/query', (req, res) => {
  const query = req.body;
  
  if (!query || !query.operation || !query.table) {
    return res.status(400).json({ error: 'Missing required fields: operation and table' });
  }
  
  const operation = query.operation.toLowerCase();
  const tableName = sanitizeName(query.table);
  
  // Verify table exists in layouts
  const layout = db.prepare('SELECT * FROM layouts WHERE table_name = ?').get(tableName);
  if (!layout) {
    return res.status(404).json({ error: `Table ${tableName} not found` });
  }
  
  try {
    let result;
    
    switch (operation) {
      case 'select':
        result = handleSelect(query, tableName);
        break;
      case 'insert':
        result = handleInsert(query, tableName);
        break;
      case 'update':
        result = handleUpdate({ ...query, userId: req.session.userId }, tableName);
        break;
      case 'delete':
        result = handleDelete(query, tableName);
        break;
      case 'upload':
        result = handleUpload(query, tableName);
        break;
      default:
        return res.status(400).json({ error: `Invalid operation: ${operation}` });
    }
    
    res.json(result);
  } catch (error) {
    console.error('Error executing query:', error);
    res.status(500).json({ error: error.message });
  }
});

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
  
  // Convert values (same logic as in create-table endpoint)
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
  const now = Math.floor(Date.now() / 1000);
  const valuesWithAudit = { ...query.values };
  const valueKeys = Object.keys(valuesWithAudit).map(key => key.toLowerCase());
  if (!valueKeys.includes('modified_date')) {
    valuesWithAudit.modified_date = now;
  }
  if (!valueKeys.includes('modified_by')) {
    valuesWithAudit.modified_by = query.userId || null;
  }
  
  for (const [column, value] of Object.entries(valuesWithAudit)) {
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

function handleUpload(query, tableName) {
  if (!query.source || typeof query.source !== 'string') {
    throw new Error('UPLOAD requires source CSV path');
  }

  if (!query.source.toLowerCase().endsWith('.csv')) {
    throw new Error('UPLOAD source must be a .csv file');
  }

  const sourcePath = path.isAbsolute(query.source)
    ? query.source
    : path.join(__dirname, '..', 'logs', 'tmp', query.source);
  const resolvedSourcePath = path.resolve(sourcePath);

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

module.exports = router;

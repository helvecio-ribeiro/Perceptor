const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const path = require('path');
const fs = require('fs');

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

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

function requireAdmin(req, res, next) {
  const user = db.prepare('SELECT admin FROM users WHERE id = ?').get(req.session.userId);
  if (user && user.admin) next();
  else res.status(403).json({ error: 'Admin access required' });
}

router.use(requireAuth);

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
    
    // Build CREATE TABLE statement
    const columnDefs = columns.map(col => `${col.name} ${col.type}`).join(', ');
    const createTableSQL = `CREATE TABLE ${safeTableName} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${columnDefs})`;
    
    // Create the table
    db.prepare(createTableSQL).run();
    
    // Insert data
    if (data.length > 0) {
      const columnNames = columns.map(c => c.name);
      const placeholders = columnNames.map(() => '?').join(', ');
      const insertSQL = `INSERT INTO ${safeTableName} (${columnNames.join(', ')}) VALUES (${placeholders})`;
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
    // Find the ID column (case insensitive)
    const columns = Object.keys(rowData);
    const idColumn = columns.find(col => col.toLowerCase() === 'id');
    
    if (!idColumn) {
      return res.status(400).json({ error: 'Row must have an ID field' });
    }
    
    const idValue = rowData[idColumn];
    
    // Build UPDATE statement
    const updateColumns = columns.filter(col => col.toLowerCase() !== 'id');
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

module.exports = router;

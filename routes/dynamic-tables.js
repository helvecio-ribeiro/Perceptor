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

// Infer column type from sample values
function inferColumnType(values) {
  const sample = values.slice(0, 100).filter(v => v != null && v !== '');
  
  if (sample.length === 0) return 'TEXT';
  
  // Check if all values are integers
  const allIntegers = sample.every(v => {
    if (typeof v === 'number') return Number.isInteger(v) && v <= Number.MAX_SAFE_INTEGER;
    if (typeof v === 'string') {
      const num = parseFloat(v);
      return !isNaN(num) && Number.isInteger(num) && num <= Number.MAX_SAFE_INTEGER && !v.startsWith('0');
    }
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
  for (let row = range.s.r + 1; row <= range.e.r; row++) {
    const rowData = {};
    let hasData = false;
    
    for (let col = range.s.c; col <= range.e.c; col++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })];
      const header = headers[col];
      
      if (!cell || cell.t === 'e') {
        rowData[header] = null;
      } else {
        rowData[header] = cell.v;
        hasData = true;
      }
    }
    
    if (hasData) rows.push(rowData);
  }
  
  // Infer types based on actual values
  const columnTypes = {};
  headers.forEach(header => {
    const values = rows.map(r => r[header]);
    columnTypes[header] = inferColumnType(values);
  });
  
  return { headers, rows, columnTypes };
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
    
    const { headers, rows, columnTypes } = parseExcelFile(req.file.path);
    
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
        for (const row of rows) {
          const values = columnNames.map(col => row[col] ?? null);
          insertStmt.run(...values);
        }
      });
      
      insert(data);
    }
    
    // Store layout metadata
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

module.exports = router;

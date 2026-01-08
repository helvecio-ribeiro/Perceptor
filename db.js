const Database = require('better-sqlite3');
const db = new Database('perceptor.db');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password_hash TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  name TEXT,
  config TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER,
  status TEXT DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  result TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);

CREATE TABLE IF NOT EXISTS engines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  description TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  value TEXT
);
`);

try {
  db.exec(`ALTER TABLE users ADD COLUMN admin INTEGER DEFAULT 0;`);
} catch (e) {
  // Column might already exist
}

try {
  db.exec(`ALTER TABLE users ADD COLUMN name TEXT;`);
} catch (e) {
  // Column might already exist
}

try {
  db.exec(`ALTER TABLE users ADD COLUMN picture TEXT;`);
} catch (e) {
  // Column might already exist
}

try {
  db.exec(`ALTER TABLE users ADD COLUMN approved INTEGER DEFAULT 0;`);
} catch (e) {
  // Column might already exist
}

// Add audit columns to users
try {
  db.exec(`ALTER TABLE users ADD COLUMN created_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE users ADD COLUMN modified_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE users ADD COLUMN modified_by INTEGER;`);
} catch (e) {}

// Add audit columns to tasks
try {
  db.exec(`ALTER TABLE tasks ADD COLUMN created_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN modified_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN modified_by INTEGER;`);
} catch (e) {}

// Add audit columns to jobs
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN created_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE jobs ADD COLUMN modified_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE jobs ADD COLUMN modified_by INTEGER;`);
} catch (e) {}

// Add audit columns to engines
try {
  db.exec(`ALTER TABLE engines ADD COLUMN created_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE engines ADD COLUMN modified_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE engines ADD COLUMN modified_by INTEGER;`);
} catch (e) {}

// Add audit columns to settings
try {
  db.exec(`ALTER TABLE settings ADD COLUMN created_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE settings ADD COLUMN modified_date INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE settings ADD COLUMN modified_by INTEGER;`);
} catch (e) {}

db.exec(`UPDATE users SET approved = 1 WHERE username = 'admin';`);

module.exports = db;
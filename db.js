const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');
const { getRequiredEncryptionKey, LEGACY_ENCRYPTION_KEY } = require('./lib/security-config');

const dbPath = path.join(__dirname, 'perceptor.db');
const db = new Database(dbPath);

// Enable WAL mode for better concurrency
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password_hash TEXT,
  email TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  name TEXT,
  description TEXT,
  owner INTEGER,
  execute_access_user_ids TEXT,
  status TEXT DEFAULT 'enabled' CHECK(status IN ('enabled', 'disabled')),
  additional_notification_recipients TEXT,
  email_failures_only INTEGER DEFAULT 0,
  result TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (owner) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER,
  name TEXT,
  description TEXT,
  agent TEXT,
  parameters TEXT,
  output_to TEXT,
  max_retries INTEGER DEFAULT 0,
  task_order INTEGER,
  qualifier_type TEXT DEFAULT 'none',
  qualifier_source TEXT,
  input_mapping TEXT,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS layouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  description TEXT,
  table_name TEXT,
  column_config TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER,
  start_datetime INTEGER,
  end_datetime INTEGER,
  last_task_id INTEGER,
  scheduled_time INTEGER DEFAULT 0,
  status TEXT DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'started', 'running', 'aborted', 'finished', 'error')),
  result TEXT,
  additional_notification_recipients TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER,
  FOREIGN KEY (job_id) REFERENCES jobs(id),
  FOREIGN KEY (last_task_id) REFERENCES tasks(id)
);

CREATE TABLE IF NOT EXISTS ui_image_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  image_path TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  click_offset_x INTEGER NOT NULL,
  click_offset_y INTEGER NOT NULL,
  source_url TEXT,
  is_active INTEGER DEFAULT 1,
  created_date INTEGER,
  modified_date INTEGER,
  created_by INTEGER,
  modified_by INTEGER
);

CREATE TABLE IF NOT EXISTS run_task_outputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  task_name TEXT,
  output_text TEXT,
  output_file TEXT,
  created_date INTEGER,
  UNIQUE(run_id, task_id)
);

CREATE TABLE IF NOT EXISTS run_inputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  created_date INTEGER,
  UNIQUE(run_id, key)
);

CREATE TABLE IF NOT EXISTS run_task_state (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  state_json TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  UNIQUE(run_id, task_id)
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

try {
  db.exec(`ALTER TABLE users ADD COLUMN email TEXT;`);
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

// Add user_id to jobs if missing
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN user_id INTEGER;`);
} catch (e) {}

// Add name column to jobs if missing
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN name TEXT;`);
} catch (e) {}

// Migrate owner from TEXT to INTEGER (for existing databases)
// Note: SQLite doesn't support ALTER COLUMN TYPE, so we keep it as-is
// New installations will have INTEGER from the start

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

// Add additional_notification_recipients to jobs if missing
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN additional_notification_recipients TEXT;`);
} catch (e) {}

// Add email_failures_only to jobs if missing
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN email_failures_only INTEGER DEFAULT 0;`);
} catch (e) {}

// Add execute_access_user_ids to jobs if missing
try {
  db.exec(`ALTER TABLE jobs ADD COLUMN execute_access_user_ids TEXT;`);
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

// Add scheduled_time to runs if missing
try {
  db.exec(`ALTER TABLE runs ADD COLUMN scheduled_time INTEGER DEFAULT 0;`);
} catch (e) {}

// Add additional_notification_recipients to runs if missing
try {
  db.exec(`ALTER TABLE runs ADD COLUMN additional_notification_recipients TEXT;`);
} catch (e) {}

// Add last_task_executed_id to runs if missing
try {
  db.exec(`ALTER TABLE runs ADD COLUMN last_task_executed_id INTEGER;`);
} catch (e) {}

// Add last_task_name to runs if missing
try {
  db.exec(`ALTER TABLE runs ADD COLUMN last_task_name TEXT;`);
} catch (e) {}

// Add spawn column to engines if missing
try {
  db.exec(`ALTER TABLE engines ADD COLUMN spawn TEXT;`);
} catch (e) {}

// Add engine_id column to tasks if missing
try {
  db.exec(`ALTER TABLE tasks ADD COLUMN engine_id INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN qualifier_type TEXT DEFAULT 'none';`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN qualifier_source TEXT;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE tasks ADD COLUMN input_mapping TEXT;`);
} catch (e) {}

// Add repeat columns to runs table
try {
  db.exec(`ALTER TABLE runs ADD COLUMN repeat_enabled INTEGER DEFAULT 0;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN repeat_value INTEGER DEFAULT 0;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN repeat_unit TEXT DEFAULT 'hours';`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN waiting_on_run_id INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN waiting_started_at INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN waiting_task_id INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN waiting_fail_on_child_error INTEGER DEFAULT 1;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN parent_run_id INTEGER;`);
} catch (e) {}

try {
  db.exec(`ALTER TABLE runs ADD COLUMN parent_task_id INTEGER;`);
} catch (e) {}

db.exec(`UPDATE users SET approved = 1 WHERE username = 'admin';`);

function normalizeExecuteAccessUserIds(rawValue, authorId) {
  const ids = new Set();
  if (Array.isArray(rawValue)) {
    rawValue.forEach((value) => {
      const parsed = Number.parseInt(value, 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        ids.add(parsed);
      }
    });
  } else if (typeof rawValue === 'string' && rawValue.trim()) {
    try {
      normalizeExecuteAccessUserIds(JSON.parse(rawValue), authorId).forEach((id) => ids.add(id));
    } catch (_) {
      rawValue.split(/[,\s]+/).forEach((value) => {
        const parsed = Number.parseInt(value, 10);
        if (Number.isInteger(parsed) && parsed > 0) {
          ids.add(parsed);
        }
      });
    }
  }

  const normalizedAuthorId = Number.parseInt(authorId, 10);
  if (Number.isInteger(normalizedAuthorId) && normalizedAuthorId > 0) {
    ids.add(normalizedAuthorId);
  }

  return Array.from(ids).sort((a, b) => a - b);
}

function backfillJobExecuteAccess() {
  try {
    const jobs = db.prepare('SELECT id, user_id, owner, execute_access_user_ids FROM jobs').all();
    const updateStmt = db.prepare('UPDATE jobs SET execute_access_user_ids = ? WHERE id = ?');

    jobs.forEach((job) => {
      const authorId = job.user_id || job.owner || null;
      const normalized = normalizeExecuteAccessUserIds(job.execute_access_user_ids, authorId);
      updateStmt.run(JSON.stringify(normalized), job.id);
    });
  } catch (error) {
    console.error('[Database] Failed to backfill job execute access:', error.message);
  }
}

backfillJobExecuteAccess();

function backfillDynamicTableAuditColumns() {
  try {
    const layoutsTable = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='layouts'"
    ).get();
    if (!layoutsTable) return;

    const rows = db.prepare('SELECT table_name FROM layouts').all();
    const now = Math.floor(Date.now() / 1000);
    const fallbackUserId = 1;

    rows.forEach(row => {
      const tableName = row.table_name;
      if (!tableName || !/^[A-Za-z0-9_]+$/.test(tableName)) {
        console.warn(`[Database] Skipping audit migration for unsafe table name: ${tableName}`);
        return;
      }

      const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
      const columnNames = columns.map(col => col.name.toLowerCase());

      if (!columnNames.includes('created_date')) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN created_date INTEGER;`);
        db.prepare(`UPDATE ${tableName} SET created_date = ? WHERE created_date IS NULL;`).run(now);
      }
      if (!columnNames.includes('modified_date')) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN modified_date INTEGER;`);
        db.prepare(`UPDATE ${tableName} SET modified_date = ? WHERE modified_date IS NULL;`).run(now);
      }
      if (!columnNames.includes('modified_by')) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN modified_by INTEGER;`);
        db.prepare(`UPDATE ${tableName} SET modified_by = ? WHERE modified_by IS NULL;`).run(fallbackUserId);
      }
    });
  } catch (error) {
    console.error('[Database] Failed to backfill dynamic table audit columns:', error.message);
  }
}

backfillDynamicTableAuditColumns();

function dropLegacyRatingsCreatedAtColumn() {
  try {
    const ratingsTable = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='Ratings'"
    ).get();
    if (!ratingsTable) return;

    const columns = db.prepare("PRAGMA table_info(Ratings)").all();
    const columnNames = columns.map(col => String(col.name || '').toLowerCase());
    if (!columnNames.includes('created_at')) return;

    const migrate = db.transaction(() => {
      db.exec(`
        CREATE TABLE Ratings__tmp (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ratings TEXT,
          count TEXT,
          platform TEXT,
          created_date INTEGER,
          modified_date INTEGER,
          modified_by INTEGER
        );
      `);
      db.exec(`
        INSERT INTO Ratings__tmp (id, ratings, count, platform, created_date, modified_date, modified_by)
        SELECT id, ratings, count, platform, created_date, modified_date, modified_by
        FROM Ratings;
      `);
      db.exec(`DROP TABLE Ratings;`);
      db.exec(`ALTER TABLE Ratings__tmp RENAME TO Ratings;`);
    });

    migrate();
    console.log('[Database] Removed legacy Ratings.created_at column.');
  } catch (error) {
    console.error('[Database] Failed to remove legacy Ratings.created_at column:', error.message);
  }
}

dropLegacyRatingsCreatedAtColumn();

function decryptWithKey(encrypted, keySeed) {
  const parts = String(encrypted || '').split(':');
  if (parts.length !== 3) {
    return String(encrypted || '');
  }
  const [ivHex, tagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');
  const key = crypto.scryptSync(keySeed, 'salt', 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function encryptWithKey(plaintext, keySeed) {
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(keySeed, 'salt', 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function migrateLegacySettingsEncryption() {
  let activeKey;
  try {
    activeKey = getRequiredEncryptionKey('database settings migration');
  } catch (error) {
    console.warn(`[Database] Skipping settings encryption migration: ${error.message}`);
    return;
  }

  if (!activeKey || activeKey === LEGACY_ENCRYPTION_KEY) {
    return;
  }

  const rows = db.prepare('SELECT id, key, value FROM settings').all();
  const updates = [];

  for (const row of rows) {
    const rawValue = String(row.value || '');
    if (rawValue.split(':').length !== 3) {
      continue;
    }
    try {
      decryptWithKey(rawValue, activeKey);
      continue;
    } catch (_) {
      // Try legacy key next.
    }

    try {
      const plaintext = decryptWithKey(rawValue, LEGACY_ENCRYPTION_KEY);
      updates.push({
        id: row.id,
        key: row.key,
        value: encryptWithKey(plaintext, activeKey),
      });
    } catch (_) {
      // Leave unreadable rows untouched; runtime will surface the real issue.
    }
  }

  if (!updates.length) {
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const updateStmt = db.prepare('UPDATE settings SET value = ?, modified_date = ? WHERE id = ?');
  const transaction = db.transaction((records) => {
    records.forEach((record) => {
      updateStmt.run(record.value, now, record.id);
    });
  });
  transaction(updates);
  console.log(`[Database] Re-encrypted ${updates.length} setting(s) with the active encryption key.`);
}

migrateLegacySettingsEncryption();

function ensureDefaultEncryptedSetting(key, plainValue) {
  try {
    const existing = db.prepare('SELECT id FROM settings WHERE key = ?').get(key);
    if (existing) {
      return;
    }
    const encryptedValue = encryptWithKey(String(plainValue), getRequiredEncryptionKey(`default setting ${key}`));
    const now = Math.floor(Date.now() / 1000);
    db.prepare(`
      INSERT INTO settings (key, value, created_date, modified_date)
      VALUES (?, ?, ?, ?)
    `).run(key, encryptedValue, now, now);
  } catch (error) {
    console.warn(`[Database] Failed to ensure default setting ${key}: ${error.message}`);
  }
}

ensureDefaultEncryptedSetting('LOG_SYNC_DELAY', '300');
ensureDefaultEncryptedSetting('JOB_RUNNING_TIMEOUT', '900');
ensureDefaultEncryptedSetting('MAX_JOB_RUNNERS', '1');

// Initialize default engines if table is empty
const engineCount = db.prepare('SELECT COUNT(*) as count FROM engines').get();
if (engineCount.count === 0) {
  const now = Math.floor(Date.now() / 1000);
  const insertEngine = db.prepare(`
    INSERT INTO engines (name, description, spawn, created_date, modified_date)
    VALUES (?, ?, ?, ?, ?)
  `);
  
  insertEngine.run('Cmd', 'Driver to execute Shell scripts', 'scripts/bash-wrapper.sh', now, now);
  insertEngine.run('Puppeteer', 'Driver to execute Puppeteer scripts', 'scripts/puppeteer-wrapper.sh', now, now);
  insertEngine.run('Python', 'Driver to execute Python scripts using the default system installation', 'python3', now, now);
  insertEngine.run('Node', 'Driver to execute Node scripts using the default system installation', 'node', now, now);
  insertEngine.run('Run Job', 'Driver to execute another Versa job as a child run', '__run_job__', now, now);
  insertEngine.run('HTTP Request', 'Driver to execute HTTP requests with structured headers and payloads', '__http_request__', now, now);
  
  console.log('[Database] Initialized default engines: Cmd, Puppeteer, Python, Node, Run Job, HTTP Request');
}

try {
  const existing = db.prepare("SELECT id FROM engines WHERE name = 'Run Job'").get();
  if (!existing) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(`
      INSERT INTO engines (name, description, spawn, created_date, modified_date)
      VALUES (?, ?, ?, ?, ?)
    `).run('Run Job', 'Driver to execute another Versa job as a child run', '__run_job__', now, now);
  }
} catch (e) {}

try {
  const existing = db.prepare("SELECT id FROM engines WHERE name = 'HTTP Request'").get();
  if (!existing) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(`
      INSERT INTO engines (name, description, spawn, created_date, modified_date)
      VALUES (?, ?, ?, ?, ?)
    `).run('HTTP Request', 'Driver to execute HTTP requests with structured headers and payloads', '__http_request__', now, now);
  }
} catch (e) {}

module.exports = db;

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { getRequiredEncryptionKey } = require('../lib/security-config');

const rootDir = path.resolve(__dirname, '..');
const dbPath = process.env.PERCEPTOR_DB || path.join(rootDir, 'perceptor.db');
const sqlPath = path.join(__dirname, 'bootstrap-db.sql');

if (!fs.existsSync(sqlPath)) {
  console.error('[bootstrap-db] Missing scripts/bootstrap-db.sql');
  process.exit(1);
}

if (fs.existsSync(dbPath)) {
  console.log(`[bootstrap-db] ${dbPath} already exists. Skipping bootstrap.`);
  process.exit(0);
}

console.log(`[bootstrap-db] Bootstrapping new database at ${dbPath}...`);

const sql = fs.readFileSync(sqlPath, 'utf8');
const db = new Database(dbPath);

try {
  db.exec(sql);
  const keySeed = getRequiredEncryptionKey('database bootstrap');
  const key = crypto.scryptSync(keySeed, 'salt', 32);
  const now = Math.floor(Date.now() / 1000);

  const encrypt = (text) => {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let encrypted = cipher.update(String(text), 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
  };

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, created_date, modified_date)
    VALUES (?, ?, ?, ?)
  `);
  insertSetting.run('LOG_SYNC_DELAY', encrypt('300'), now, now);
  insertSetting.run('GRID_PAGE_SIZE', encrypt('50'), now, now);
  insertSetting.run('JOB_RUNNING_TIMEOUT', encrypt('900'), now, now);
  insertSetting.run('MAX_JOB_RUNNERS', encrypt('1'), now, now);

  console.log(`[bootstrap-db] Initialized ${dbPath}`);
} catch (err) {
  console.error('[bootstrap-db] Failed:', err.message);
  process.exit(1);
} finally {
  db.close();
}

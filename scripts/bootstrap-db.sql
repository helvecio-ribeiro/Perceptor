PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password_hash TEXT,
  email TEXT,
  admin INTEGER DEFAULT 0,
  name TEXT,
  picture TEXT,
  approved INTEGER DEFAULT 0,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  name TEXT,
  description TEXT,
  owner INTEGER,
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
  engine_id INTEGER,
  qualifier_type TEXT DEFAULT 'none',
  qualifier_source TEXT,
  input_mapping TEXT,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS engines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  description TEXT,
  spawn TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  value TEXT,
  created_date INTEGER,
  modified_date INTEGER,
  modified_by INTEGER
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
  last_task_executed_id INTEGER,
  repeat_enabled INTEGER DEFAULT 0,
  repeat_value INTEGER DEFAULT 0,
  repeat_unit TEXT DEFAULT 'hours',
  waiting_on_run_id INTEGER,
  waiting_started_at INTEGER,
  waiting_task_id INTEGER,
  waiting_fail_on_child_error INTEGER DEFAULT 1,
  parent_run_id INTEGER,
  parent_task_id INTEGER,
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

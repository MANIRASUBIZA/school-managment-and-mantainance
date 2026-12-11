import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';

function resolveWritableDataDir(): string {
  const preferred = path.resolve(process.cwd(), 'data');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.R_OK | fs.constants.W_OK);
    for (const name of ['school.db', 'school.db-wal', 'school.db-shm']) {
      const target = path.join(preferred, name);
      if (fs.existsSync(target)) {
        fs.accessSync(target, fs.constants.R_OK | fs.constants.W_OK);
      }
    }
    return preferred;
  } catch {
    const fallback = path.resolve(os.tmpdir(), 'school-management-data');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export const DATA_DIR = resolveWritableDataDir();
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const DB_PATH = path.resolve(DATA_DIR, 'school.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH, { timeout: 5000 });
db.pragma('busy_timeout = 5000');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'teacher', 'headteacher', 'admin')),
      class_name TEXT NOT NULL DEFAULT 'Senior 5',
      dob TEXT,
      gender TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      department TEXT NOT NULL,
      class_name TEXT NOT NULL DEFAULT 'Senior 5',
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      topic TEXT NOT NULL,
      content TEXT NOT NULL,
      file_name TEXT,
      stored_file TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploader_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      topic TEXT NOT NULL,
      total_marks INTEGER NOT NULL DEFAULT 100,
      questions_json TEXT NOT NULL DEFAULT '[]',
      file_name TEXT,
      stored_file TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploader_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      exam_type TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 90,
      total_marks INTEGER NOT NULL DEFAULT 100,
      instructions TEXT NOT NULL,
      file_name TEXT,
      stored_file TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploader_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      assessment_title TEXT NOT NULL,
      assessment_type TEXT NOT NULL CHECK(assessment_type IN ('Quiz', 'Exam', 'Assignment')),
      total_marks INTEGER NOT NULL DEFAULT 100,
      score REAL NOT NULL,
      grade TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Pass', 'Fail')),
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS teacher_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Late', 'Absent', 'On Leave')),
      classes_taught INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS financial_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      record_type TEXT NOT NULL CHECK(record_type IN ('Income', 'Expense')),
      amount REAL NOT NULL,
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS backup_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      format TEXT NOT NULL,
      total_records INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  migrateDatabase();
}

function migrateDatabase(): void {
  // Ensure phone column exists on existing databases
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === 'phone')) {
    db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  }

  // Drop deprecated messaging table if present
  db.exec('DROP TABLE IF EXISTS messages');

  // One-time pre-publish reset: remove all demo/test records once while preserving future live data
  const cleanLaunch = db
    .prepare("SELECT value FROM app_settings WHERE key = 'clean_launch_v3'")
    .get() as { value: string } | undefined;

  if (!cleanLaunch) {
    const tx = db.transaction(() => {
      db.exec(`
        DELETE FROM results;
        DELETE FROM teacher_attendance;
        DELETE FROM financial_records;
        DELETE FROM backup_logs;
        DELETE FROM notes;
        DELETE FROM quizzes;
        DELETE FROM exams;
        DELETE FROM subjects;
        DELETE FROM users;
        DELETE FROM sqlite_sequence;
      `);
      db.prepare('DELETE FROM app_settings').run();
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('migrated_v2_school_management', 'true')"
      ).run();
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('clean_launch_v3', 'true')"
      ).run();
    });
    tx();
  }

  // Enforce at the database level that at most one Admin and at most one Headteacher exist
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_single_admin
      ON users(role) WHERE role = 'admin';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_single_headteacher
      ON users(role) WHERE role = 'headteacher';
  `);
}

export function generateNextCode(role: string): string {
  const prefix =
    role === 'student'
      ? 'STD'
      : role === 'teacher'
      ? 'TCH'
      : role === 'headteacher'
      ? 'HT'
      : 'ADM';
  const row = db
    .prepare('SELECT COUNT(*) as count FROM users WHERE role = ?')
    .get(role) as { count: number };
  let num = (row?.count ?? 0) + 1;
  while (true) {
    const candidate = `${prefix}${String(num).padStart(3, '0')}`;
    const exists = db.prepare('SELECT id FROM users WHERE student_code = ?').get(candidate);
    if (!exists) return candidate;
    num += 1;
  }
}

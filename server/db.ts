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
      role TEXT NOT NULL CHECK(role IN ('student', 'teacher', 'dos', 'headteacher', 'admin')),
      class_name TEXT NOT NULL DEFAULT 'Senior 5',
      academic_year TEXT NOT NULL DEFAULT '2026',
      entry_marks REAL,
      admission_status TEXT NOT NULL DEFAULT 'Approved' CHECK(admission_status IN ('Pending', 'Approved', 'Rejected')),
      admission_letter_code TEXT,
      approved_by TEXT,
      approved_at TEXT,
      admission_remarks TEXT,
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
      academic_term TEXT NOT NULL DEFAULT 'Term 1',
      academic_year TEXT NOT NULL DEFAULT '2026',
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

    CREATE TABLE IF NOT EXISTS student_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'Late', 'Excused')),
      remarks TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      recorder_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(student_id, subject_name, class_name, date)
    );

    CREATE INDEX IF NOT EXISTS idx_student_attendance_lookup
      ON student_attendance(date, class_name, subject_name);

    CREATE INDEX IF NOT EXISTS idx_student_attendance_student
      ON student_attendance(student_id, date);

    CREATE TABLE IF NOT EXISTS timetables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_name TEXT NOT NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      subject_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      day_of_week TEXT NOT NULL CHECK(day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT '',
      academic_term TEXT NOT NULL DEFAULT 'Term 1',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Published' CHECK(status IN ('Published', 'Draft')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      creator_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_timetables_teacher
      ON timetables(teacher_id, day_of_week, start_time);

    CREATE INDEX IF NOT EXISTS idx_timetables_class
      ON timetables(class_name, day_of_week, start_time);

    CREATE TABLE IF NOT EXISTS headteacher_handover_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      previous_name TEXT NOT NULL,
      previous_email TEXT NOT NULL,
      new_name TEXT NOT NULL,
      new_email TEXT NOT NULL,
      reason TEXT NOT NULL,
      changed_by_name TEXT NOT NULL,
      changed_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS student_promotion_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_code TEXT NOT NULL,
      student_name TEXT NOT NULL,
      from_year TEXT NOT NULL,
      to_year TEXT NOT NULL,
      from_class TEXT NOT NULL,
      to_class TEXT NOT NULL,
      entered_marks REAL NOT NULL,
      database_marks REAL,
      required_marks REAL NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('Promoted', 'Denied - Wrong Marks', 'Denied - Below Threshold')),
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_student_promotion_logs_student
      ON student_promotion_logs(student_id, created_at);

    CREATE TABLE IF NOT EXISTS teacher_dos_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_name TEXT NOT NULL,
      teacher_code TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026',
      academic_term TEXT NOT NULL DEFAULT 'Term 1',
      class_name TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      report_title TEXT NOT NULL,
      report_type TEXT NOT NULL DEFAULT 'Term Academic Report',
      students_assessed INTEGER NOT NULL DEFAULT 0,
      average_score REAL,
      pass_rate REAL,
      summary_notes TEXT NOT NULL,
      challenges_recommendations TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted', 'Reviewed by DOS')),
      dos_feedback TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_teacher_dos_reports_teacher
      ON teacher_dos_reports(teacher_id, academic_term, created_at);

    CREATE TABLE IF NOT EXISTS dos_headteacher_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dos_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      dos_name TEXT NOT NULL,
      dos_code TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026',
      academic_term TEXT NOT NULL DEFAULT 'Term 1',
      report_title TEXT NOT NULL,
      report_category TEXT NOT NULL DEFAULT 'Term Study & Academic Report',
      total_teacher_reports INTEGER NOT NULL DEFAULT 0,
      school_average REAL,
      overall_pass_rate REAL,
      executive_summary TEXT NOT NULL,
      key_findings TEXT NOT NULL DEFAULT '',
      recommendations TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted', 'Acknowledged')),
      headteacher_remarks TEXT NOT NULL DEFAULT '',
      acknowledged_by TEXT,
      acknowledged_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_dos_headteacher_reports_term
      ON dos_headteacher_reports(academic_term, created_at);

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
  // Ensure phone and admission/academic year columns exist on existing databases
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const colNames = new Set(columns.map((c) => c.name));
  if (!colNames.has('phone')) {
    db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  }
  if (!colNames.has('academic_year')) {
    db.exec("ALTER TABLE users ADD COLUMN academic_year TEXT NOT NULL DEFAULT '2026'");
  }
  if (!colNames.has('entry_marks')) {
    db.exec('ALTER TABLE users ADD COLUMN entry_marks REAL');
  }
  if (!colNames.has('admission_status')) {
    db.exec("ALTER TABLE users ADD COLUMN admission_status TEXT NOT NULL DEFAULT 'Approved'");
  }
  if (!colNames.has('admission_letter_code')) {
    db.exec('ALTER TABLE users ADD COLUMN admission_letter_code TEXT');
  }
  if (!colNames.has('approved_by')) {
    db.exec('ALTER TABLE users ADD COLUMN approved_by TEXT');
  }
  if (!colNames.has('approved_at')) {
    db.exec('ALTER TABLE users ADD COLUMN approved_at TEXT');
  }
  if (!colNames.has('admission_remarks')) {
    db.exec('ALTER TABLE users ADD COLUMN admission_remarks TEXT');
  }

  const resultCols = db.prepare('PRAGMA table_info(results)').all() as Array<{ name: string }>;
  const resultColNames = new Set(resultCols.map((c) => c.name));
  if (!resultColNames.has('academic_term')) {
    db.exec("ALTER TABLE results ADD COLUMN academic_term TEXT NOT NULL DEFAULT 'Term 1'");
  }
  if (!resultColNames.has('academic_year')) {
    db.exec("ALTER TABLE results ADD COLUMN academic_year TEXT NOT NULL DEFAULT '2026'");
  }

  // Upgrade users role CHECK constraint safely to include 'dos' on existing databases
  const usersTableSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;

  if (usersTableSql?.sql && !usersTableSql.sql.includes("'dos'")) {
    db.pragma('foreign_keys = OFF');
    try {
      const rebuildUsers = db.transaction(() => {
        db.exec(`
          CREATE TABLE users_migrated_dos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_code TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            phone TEXT,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('student', 'teacher', 'dos', 'headteacher', 'admin')),
            class_name TEXT NOT NULL DEFAULT 'Senior 5',
            academic_year TEXT NOT NULL DEFAULT '2026',
            entry_marks REAL,
            admission_status TEXT NOT NULL DEFAULT 'Approved' CHECK(admission_status IN ('Pending', 'Approved', 'Rejected')),
            admission_letter_code TEXT,
            approved_by TEXT,
            approved_at TEXT,
            admission_remarks TEXT,
            dob TEXT,
            gender TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          INSERT INTO users_migrated_dos (
            id, student_code, full_name, email, phone, password_hash, role, class_name,
            academic_year, entry_marks, admission_status, admission_letter_code, approved_by, approved_at, admission_remarks,
            dob, gender, created_at
          )
          SELECT id, student_code, full_name, email, phone, password_hash, role, class_name,
                 academic_year, entry_marks, admission_status, admission_letter_code, approved_by, approved_at, admission_remarks,
                 dob, gender, created_at
          FROM users;
          DROP TABLE users;
          ALTER TABLE users_migrated_dos RENAME TO users;
        `);
      });
      rebuildUsers();
    } finally {
      db.pragma('foreign_keys = ON');
    }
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
        DELETE FROM student_attendance;
        DELETE FROM timetables;
        DELETE FROM headteacher_handover_logs;
        DELETE FROM student_promotion_logs;
        DELETE FROM teacher_dos_reports;
        DELETE FROM dos_headteacher_reports;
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
      : role === 'dos'
      ? 'DOS'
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

export function generateAdmissionLetterCode(academicYear: string, studentCode: string): string {
  const safeYear = academicYear.replace(/[^0-9A-Za-z]/g, '') || '2026';
  const safeCode = studentCode.replace(/[^0-9A-Za-z]/g, '') || 'STD';
  return `ADM-${safeYear}-${safeCode}`;
}

import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AdmissionStatus,
  DayOfWeek,
  PromotionPolicy,
  QuizQuestion,
  StudyMode,
  StudySystemSettings,
  User,
  UserRole,
} from './src/types.ts';
import {
  computeDivision,
  computeGradeAndStatus,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
} from './server/auth.ts';
import {
  db,
  generateAdmissionLetterCode,
  generateNextCode,
  initializeDatabase,
  UPLOADS_DIR,
} from './server/db.ts';

dotenv.config();
initializeDatabase();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md', '.doc', '.docx', '.csv']);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.txt';
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Unsupported file type. Allowed: PDF, TXT, MD, DOC, DOCX, CSV.'));
      return;
    }
    cb(null, true);
  },
});

interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = payload;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

function requireApprovedStudent(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.auth.role !== 'student') {
    next();
    return;
  }
  const row = db
    .prepare('SELECT admission_status FROM users WHERE id = ?')
    .get(req.auth.uid) as { admission_status?: string } | undefined;
  const status = row?.admission_status ?? 'Pending';
  if (status !== 'Approved') {
    res.status(403).json({
      error:
        status === 'Rejected'
          ? 'Your student registration was declined. Open Admission & Renewal to review details.'
          : 'Your student registration is pending Administrator confirmation. Once confirmed, you will receive your Admission Letter and unlock full access.',
    });
    return;
  }
  next();
}

function sanitizeUserRow(row: Record<string, unknown>): User {
  const rawStatus = String(row.admission_status ?? 'Approved');
  const admissionStatus: AdmissionStatus =
    rawStatus === 'Pending' || rawStatus === 'Rejected' || rawStatus === 'Approved'
      ? rawStatus
      : 'Approved';

  const rawMarks = row.entry_marks;
  const entryMarks =
    rawMarks !== null && rawMarks !== undefined && rawMarks !== '' && !Number.isNaN(Number(rawMarks))
      ? Number(rawMarks)
      : null;

  return {
    id: Number(row.id),
    student_code: String(row.student_code),
    full_name: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: row.role as UserRole,
    class_name: String(row.class_name),
    academic_year: row.academic_year ? String(row.academic_year) : '2026',
    entry_marks: entryMarks,
    admission_status: admissionStatus,
    admission_letter_code: row.admission_letter_code ? String(row.admission_letter_code) : null,
    approved_by: row.approved_by ? String(row.approved_by) : null,
    approved_at: row.approved_at ? String(row.approved_at) : null,
    admission_remarks: row.admission_remarks ? String(row.admission_remarks) : null,
    dob: row.dob ? String(row.dob) : null,
    gender: row.gender ? String(row.gender) : null,
    created_at: String(row.created_at),
  };
}

function isAdminClaimed(excludeUserId?: number): boolean {
  const row = (
    excludeUserId !== undefined
      ? db
          .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND id != ?")
          .get(excludeUserId)
      : db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get()
  ) as { count: number };
  return (row?.count ?? 0) > 0;
}

function isHeadteacherRegistered(excludeUserId?: number): boolean {
  const row = (
    excludeUserId !== undefined
      ? db
          .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'headteacher' AND id != ?")
          .get(excludeUserId)
      : db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'headteacher'").get()
  ) as { count: number };
  return (row?.count ?? 0) > 0;
}

function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 6);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPhone(phone: string): boolean {
  if (!/^[+]?[0-9\s().-]{7,25}$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

function normalizeClassKey(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const shortMatch = cleaned.match(/^(?:s|senior)\s*([1-6])$/i);
  if (shortMatch) return `senior ${shortMatch[1]}`;
  return cleaned;
}

const VALID_DAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const VALID_STUDY_MODES: StudyMode[] = [
  'Regular Classes',
  'Revision Week',
  'Examination Period',
  'Holiday / Suspended',
];

const DEFAULT_STUDY_SETTINGS: StudySystemSettings = {
  academic_year: '2026',
  current_term: 'Term 1',
  study_mode: 'Regular Classes',
  pass_mark_percent: 50,
  daily_start_time: '08:00',
  daily_end_time: '16:30',
  period_duration_minutes: 60,
  allow_note_uploads: true,
  allow_quiz_publishing: true,
  allow_exam_publishing: true,
  allow_online_quiz_submissions: true,
  dos_directive: '',
  updated_at: '',
  updated_by: 'System',
};

function getStudySettings(): StudySystemSettings {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'dos_study_settings'")
    .get() as { value: string } | undefined;
  if (!row?.value) return { ...DEFAULT_STUDY_SETTINGS };
  try {
    const parsed = JSON.parse(row.value) as Partial<StudySystemSettings>;
    return {
      ...DEFAULT_STUDY_SETTINGS,
      ...parsed,
      pass_mark_percent:
        typeof parsed.pass_mark_percent === 'number' &&
        parsed.pass_mark_percent >= 1 &&
        parsed.pass_mark_percent <= 100
          ? parsed.pass_mark_percent
          : 50,
      period_duration_minutes:
        typeof parsed.period_duration_minutes === 'number' &&
        parsed.period_duration_minutes >= 15 &&
        parsed.period_duration_minutes <= 180
          ? parsed.period_duration_minutes
          : 60,
      allow_note_uploads:
        typeof parsed.allow_note_uploads === 'boolean' ? parsed.allow_note_uploads : true,
      allow_quiz_publishing:
        typeof parsed.allow_quiz_publishing === 'boolean' ? parsed.allow_quiz_publishing : true,
      allow_exam_publishing:
        typeof parsed.allow_exam_publishing === 'boolean' ? parsed.allow_exam_publishing : true,
      allow_online_quiz_submissions:
        typeof parsed.allow_online_quiz_submissions === 'boolean'
          ? parsed.allow_online_quiz_submissions
          : true,
    };
  } catch {
    return { ...DEFAULT_STUDY_SETTINGS };
  }
}

const DEFAULT_PROMOTION_POLICY: PromotionPolicy = {
  academic_year: '2026',
  min_promotion_marks: 50,
  min_entry_marks: 50,
  class_thresholds: {
    'Senior 1': 50,
    'Senior 2': 50,
    'Senior 3': 50,
    'Senior 4': 50,
    'Senior 5': 50,
    'Senior 6': 50,
  },
  allow_student_annual_update: true,
  updated_at: '',
  updated_by: 'System',
};

function getPromotionPolicy(): PromotionPolicy {
  const studySettings = getStudySettings();
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'promotion_policy'")
    .get() as { value: string } | undefined;
  if (!row?.value) {
    return {
      ...DEFAULT_PROMOTION_POLICY,
      academic_year: studySettings.academic_year || '2026',
    };
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<PromotionPolicy>;
    const classThresholds: Record<string, number> = {
      ...DEFAULT_PROMOTION_POLICY.class_thresholds,
    };
    if (parsed.class_thresholds && typeof parsed.class_thresholds === 'object') {
      for (const [cls, val] of Object.entries(parsed.class_thresholds)) {
        const num = Number(val);
        if (!Number.isNaN(num) && num >= 0 && num <= 100) {
          classThresholds[cls] = Math.round(num * 10) / 10;
        }
      }
    }
    const minPromo = Number(parsed.min_promotion_marks);
    const minEntry = Number(parsed.min_entry_marks);
    return {
      academic_year: String(parsed.academic_year || studySettings.academic_year || '2026').trim(),
      min_promotion_marks:
        !Number.isNaN(minPromo) && minPromo >= 0 && minPromo <= 100
          ? Math.round(minPromo * 10) / 10
          : 50,
      min_entry_marks:
        !Number.isNaN(minEntry) && minEntry >= 0 && minEntry <= 100
          ? Math.round(minEntry * 10) / 10
          : 50,
      class_thresholds: classThresholds,
      allow_student_annual_update:
        typeof parsed.allow_student_annual_update === 'boolean'
          ? parsed.allow_student_annual_update
          : true,
      updated_at: parsed.updated_at ? String(parsed.updated_at) : '',
      updated_by: parsed.updated_by ? String(parsed.updated_by) : 'System',
    };
  } catch {
    return {
      ...DEFAULT_PROMOTION_POLICY,
      academic_year: studySettings.academic_year || '2026',
    };
  }
}

function getRequiredPromotionMarks(
  policy: PromotionPolicy,
  fromClass: string,
  toClass: string
): number {
  const toKey = normalizeClassKey(toClass);
  const fromKey = normalizeClassKey(fromClass);
  for (const [cls, val] of Object.entries(policy.class_thresholds)) {
    if (normalizeClassKey(cls) === toKey) return val;
  }
  for (const [cls, val] of Object.entries(policy.class_thresholds)) {
    if (normalizeClassKey(cls) === fromKey) return val;
  }
  return policy.min_promotion_marks;
}

function verifyCallerPassword(uid: number, role: UserRole, providedPassword: string): boolean {
  if (!providedPassword) return false;
  const userRow = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(uid) as { password_hash: string } | undefined;
  if (!userRow) return false;

  if (
    role === 'admin' &&
    userRow.password_hash === 'ENV_MANAGED' &&
    isEnvAdminConfigured()
  ) {
    const configured = process.env.ADMIN_PASSCODE!.trim();
    const a = Buffer.from(providedPassword, 'utf8');
    const b = Buffer.from(configured, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return verifyPassword(providedPassword, String(userRow.password_hash));
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Public summary & bootstrap status (no private data exposed)
  app.get('/api/public/summary', (_req, res) => {
    const counts = {
      students: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student'").get() as { c: number }).c,
      teachers: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'teacher'").get() as { c: number }).c,
      dos: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'dos'").get() as { c: number }).c,
      subjects: (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c,
      notes: (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c,
      quizzes: (db.prepare('SELECT COUNT(*) as c FROM quizzes').get() as { c: number }).c,
      exams: (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c,
    };

    const pendingAdmissions = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND admission_status = 'Pending'")
        .get() as { c: number }
    ).c;

    const envConfigured = isEnvAdminConfigured();
    const claimed = isAdminClaimed();

    res.json({
      counts,
      pendingAdmissions,
      adminClaimRequired: !envConfigured && !claimed,
      adminExists: envConfigured || claimed,
      headteacherExists: isHeadteacherRegistered(),
      envAdminPasscodeConfigured: envConfigured,
    });
  });

  // One-time first-run Administrator claim route (strictly one admin)
  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (isEnvAdminConfigured()) {
      res.status(403).json({
        error: 'An Administrator account is already managed via server environment settings. Only one Administrator is allowed.',
      });
      return;
    }
    if (isAdminClaimed()) {
      res.status(409).json({
        error: 'An Administrator account already exists. Only one Administrator is allowed.',
      });
      return;
    }

    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (fullName.length < 2 || fullName.length > 60) {
      res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'That email address is already registered.' });
      return;
    }

    const code = generateNextCode('admin');
    const hash = hashPassword(password);
    try {
      const info = db
        .prepare(
          `INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name)
           VALUES (?, ?, ?, NULL, ?, 'admin', 'System Administration')`
        )
        .run(code, fullName, email, hash);

      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      const user = sanitizeUserRow(userRow);
      const token = signSessionToken({
        uid: user.id,
        email: user.email,
        role: user.role,
        name: user.full_name,
      });

      res.status(201).json({ user, token });
    } catch {
      res.status(409).json({
        error: 'An Administrator account already exists. Only one Administrator is allowed.',
      });
    }
  });

  // Register new account (student, teacher with required phone, or single headteacher)
  app.post('/api/auth/register', (req, res) => {
    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phoneRaw = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const requestedRole = String(req.body?.role ?? 'student').toLowerCase();
    const className = String(req.body?.class_name ?? 'Senior 5').trim() || 'Senior 5';
    const dob = req.body?.dob ? String(req.body.dob).trim() : null;
    const gender = req.body?.gender ? String(req.body.gender).trim() : null;

    if (requestedRole === 'admin') {
      res.status(409).json({
        error:
          isAdminClaimed() || isEnvAdminConfigured()
            ? 'An Administrator account already exists. Only one Administrator is allowed.'
            : 'Administrator access must be set up through the one-time Claim Admin form.',
      });
      return;
    }

    const allowedSelfRoles: UserRole[] = ['student', 'teacher', 'dos', 'headteacher'];
    if (!allowedSelfRoles.includes(requestedRole as UserRole)) {
      res.status(400).json({
        error: 'Please select Student, Teacher, DOS (Director of Studies), or Headteacher.',
      });
      return;
    }
    const role = requestedRole as UserRole;

    if (role === 'headteacher' && isHeadteacherRegistered()) {
      res.status(409).json({
        error: 'A Headteacher account already exists. Only one Headteacher is allowed.',
      });
      return;
    }

    if (!/^[A-Za-z\s'-]{2,60}$/.test(fullName)) {
      res.status(400).json({
        error: 'Name should be 2–60 characters containing letters and spaces.',
      });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    if (role === 'teacher') {
      if (!phoneRaw) {
        res.status(400).json({ error: 'Phone number is required when registering as a Teacher.' });
        return;
      }
      if (!isValidPhone(phoneRaw)) {
        res.status(400).json({
          error: 'Please enter a valid phone number (7 to 15 digits).',
        });
        return;
      }
    } else if (phoneRaw && !isValidPhone(phoneRaw)) {
      res.status(400).json({
        error: 'Please enter a valid phone number (7 to 15 digits).',
      });
      return;
    }

    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      res.status(400).json({
        error: 'Password must be at least 8 characters and include both letters and numbers.',
      });
      return;
    }

    let entryMarks: number | null = null;
    if (role === 'student') {
      const rawEntryMarks = req.body?.entry_marks;
      if (
        rawEntryMarks === undefined ||
        rawEntryMarks === null ||
        String(rawEntryMarks).trim() === ''
      ) {
        res.status(400).json({
          error: 'Prior / entry marks (0–100%) are required when registering as a Student.',
        });
        return;
      }
      const parsedMarks = Number(rawEntryMarks);
      if (Number.isNaN(parsedMarks) || parsedMarks < 0 || parsedMarks > 100) {
        res.status(400).json({
          error: 'Entry marks must be a valid percentage between 0 and 100.',
        });
        return;
      }
      entryMarks = Math.round(parsedMarks * 10) / 10;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const studySettings = getStudySettings();
    const academicYear = studySettings.academic_year || '2026';
    const admissionStatus: AdmissionStatus = role === 'student' ? 'Pending' : 'Approved';

    const code = generateNextCode(role);
    const hash = hashPassword(password);
    try {
      const info = db
        .prepare(
          `INSERT INTO users (
            student_code, full_name, email, phone, password_hash, role, class_name,
            academic_year, entry_marks, admission_status, dob, gender
          )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          fullName,
          email,
          phoneRaw || null,
          hash,
          role,
          className,
          academicYear,
          entryMarks,
          admissionStatus,
          dob,
          gender
        );

      const newUserId = Number(info.lastInsertRowid);
      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(newUserId) as Record<string, unknown>;
      const user = sanitizeUserRow(userRow);
      const token = signSessionToken({
        uid: user.id,
        email: user.email,
        role: user.role,
        name: user.full_name,
      });

      res.status(201).json({ user, token });
    } catch {
      if (role === 'headteacher' && isHeadteacherRegistered()) {
        res.status(409).json({
          error: 'A Headteacher account already exists. Only one Headteacher is allowed.',
        });
        return;
      }
      res.status(409).json({ error: 'An account with this email already exists.' });
    }
  });

  // Login route
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    // Optional server-configured ADMIN_PASSCODE override (uses the single admin record)
    if (isEnvAdminConfigured() && email === 'admin@school.edu') {
      const configuredPasscode = process.env.ADMIN_PASSCODE!.trim();
      const providedBuf = Buffer.from(password, 'utf8');
      const expectedBuf = Buffer.from(configuredPasscode, 'utf8');
      if (
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        let adminRow = db
          .prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1")
          .get() as Record<string, unknown> | undefined;
        if (!adminRow) {
          const code = generateNextCode('admin');
          const info = db
            .prepare(
              `INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name)
               VALUES (?, 'System Administrator', ?, NULL, 'ENV_MANAGED', 'admin', 'System Administration')`
            )
            .run(code, email);
          adminRow = db
            .prepare('SELECT * FROM users WHERE id = ?')
            .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
        }
        const user = sanitizeUserRow(adminRow);
        const token = signSessionToken({
          uid: user.id,
          email: user.email,
          role: user.role,
          name: user.full_name,
        });
        res.json({ user, token });
        return;
      }
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email) as Record<string, unknown> | undefined;

    if (!userRow || !verifyPassword(password, String(userRow.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = sanitizeUserRow(userRow);
    const token = signSessionToken({
      uid: user.id,
      email: user.email,
      role: user.role,
      name: user.full_name,
    });

    res.json({ user, token });
  });

  // Current authenticated session profile
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.auth!.uid) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    res.json({ user: sanitizeUserRow(row) });
  });

  // Directory (sanitized user list for academic dropdowns)
  app.get('/api/directory', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.auth!.role === 'student') {
      const selfRow = db
        .prepare(
          `SELECT id, student_code, full_name, email, phone, role, class_name,
                  academic_year, entry_marks, admission_status, admission_letter_code,
                  approved_by, approved_at, admission_remarks, dob, gender, created_at
           FROM users WHERE id = ?`
        )
        .get(req.auth!.uid) as Record<string, unknown> | undefined;
      if (!selfRow || String(selfRow.admission_status) !== 'Approved') {
        res.json({ users: selfRow ? [sanitizeUserRow(selfRow)] : [] });
        return;
      }
    }

    const rows = db
      .prepare(
        `SELECT id, student_code, full_name, email, phone, role, class_name,
                academic_year, entry_marks, admission_status, admission_letter_code,
                approved_by, approved_at, admission_remarks, dob, gender, created_at
         FROM users ORDER BY role ASC, full_name ASC`
      )
      .all() as Record<string, unknown>[];
    res.json({ users: rows.map(sanitizeUserRow) });
  });

  // ===================== SUBJECTS =====================
  app.get('/api/subjects', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, u.full_name as teacher_name
         FROM subjects s
         LEFT JOIN users u ON u.id = s.teacher_id
         ORDER BY s.name ASC`
      )
      .all();
    res.json({ subjects: rows });
  });

  app.post('/api/subjects', requireAuth, requireRoles('admin', 'headteacher', 'dos'), (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const department = String(req.body?.department ?? 'General').trim();
    const className = String(req.body?.class_name ?? 'Senior 5').trim();
    const teacherId = req.body?.teacher_id ? Number(req.body.teacher_id) : null;

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Subject name is required (at least 2 characters).' });
      return;
    }
    const finalCode =
      code || `${name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'SUB'}-${Math.floor(100 + Math.random() * 899)}`;

    try {
      const info = db
        .prepare(
          `INSERT INTO subjects (code, name, department, class_name, teacher_id)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(finalCode, name, department, className, teacherId);
      const created = db
        .prepare(
          `SELECT s.*, u.full_name as teacher_name
           FROM subjects s LEFT JOIN users u ON u.id = s.teacher_id
           WHERE s.id = ?`
        )
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ subject: created });
    } catch {
      res.status(409).json({ error: 'A subject with that name or code already exists.' });
    }
  });

  app.put('/api/subjects/:id', requireAuth, requireRoles('admin', 'headteacher', 'dos'), (req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const department = String(req.body?.department ?? 'General').trim();
    const className = String(req.body?.class_name ?? 'Senior 5').trim();
    const teacherId = req.body?.teacher_id ? Number(req.body.teacher_id) : null;

    if (!Number.isInteger(id) || !name) {
      res.status(400).json({ error: 'Valid subject ID and name are required.' });
      return;
    }
    try {
      db.prepare(
        `UPDATE subjects SET code = ?, name = ?, department = ?, class_name = ?, teacher_id = ? WHERE id = ?`
      ).run(code, name, department, className, teacherId, id);
      const updated = db
        .prepare(
          `SELECT s.*, u.full_name as teacher_name
           FROM subjects s LEFT JOIN users u ON u.id = s.teacher_id
           WHERE s.id = ?`
        )
        .get(id);
      res.json({ subject: updated });
    } catch {
      res.status(409).json({ error: 'Subject name or code conflicts with an existing subject.' });
    }
  });

  app.delete('/api/subjects/:id', requireAuth, requireRoles('admin', 'dos'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid subject ID.' });
      return;
    }
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== NOTES =====================
  app.get('/api/notes', requireAuth, requireApprovedStudent, (_req, res) => {
    const rows = db.prepare('SELECT * FROM notes ORDER BY created_at DESC, id DESC').all();
    res.json({ notes: rows });
  });

  app.post(
    '/api/notes',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
      const studySettings = getStudySettings();
      if (req.auth!.role === 'teacher' && !studySettings.allow_note_uploads) {
        res.status(403).json({
          error: 'Note uploads are currently paused by the Director of Studies (DOS).',
        });
        return;
      }
      const title = String(req.body?.title ?? '').trim();
      const subjectName = String(req.body?.subject_name ?? 'General').trim();
      const className = String(req.body?.class_name ?? 'Senior 5').trim();
      const topic = String(req.body?.topic ?? 'Lecture Notes').trim();
      const content = String(req.body?.content ?? '').trim() || `Study notes for ${title} (${topic}).`;
      const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

      if (!title) {
        res.status(400).json({ error: 'Note title is required.' });
        return;
      }

      const fileName = req.file ? req.file.originalname : `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.txt`;
      const storedFile = req.file ? req.file.filename : null;

      const info = db
        .prepare(
          `INSERT INTO notes (title, subject_id, subject_name, class_name, topic, content, file_name, stored_file, uploaded_by, uploader_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          subjectId,
          subjectName,
          className,
          topic,
          content,
          fileName,
          storedFile,
          req.auth!.uid,
          req.auth!.name
        );

      const created = db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json({ note: created });
    }
  );

  app.get('/api/notes/:id/download', requireAuth, requireApprovedStudent, (req, res) => {
    const id = Number(req.params.id);
    const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!note) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }

    const safeDownloadName = String(note.file_name || `note_${id}.txt`).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (note.stored_file) {
      const resolved = path.resolve(UPLOADS_DIR, String(note.stored_file));
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        res.download(resolved, safeDownloadName);
        return;
      }
    }

    const textPayload = `${note.title}\nSubject: ${note.subject_name}\nClass: ${note.class_name}\nTopic: ${note.topic}\nUploaded By: ${note.uploader_name}\n\n${note.content}\n`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.send(textPayload);
  });

  app.delete('/api/notes/:id', requireAuth, requireRoles('teacher', 'dos', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM notes WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== QUIZZES =====================
  app.get('/api/quizzes', requireAuth, requireApprovedStudent, (_req, res) => {
    const rows = db.prepare('SELECT * FROM quizzes ORDER BY created_at DESC, id DESC').all() as Record<string, unknown>[];
    const quizzes = rows.map((row) => {
      let questions: QuizQuestion[] = [];
      try {
        questions = JSON.parse(String(row.questions_json || '[]'));
      } catch {
        questions = [];
      }
      return {
        id: row.id,
        title: row.title,
        subject_id: row.subject_id,
        subject_name: row.subject_name,
        class_name: row.class_name,
        topic: row.topic,
        total_marks: row.total_marks,
        questions,
        file_name: row.file_name,
        uploaded_by: row.uploaded_by,
        uploader_name: row.uploader_name,
        created_at: row.created_at,
      };
    });
    res.json({ quizzes });
  });

  app.post(
    '/api/quizzes',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
      const studySettings = getStudySettings();
      if (req.auth!.role === 'teacher' && !studySettings.allow_quiz_publishing) {
        res.status(403).json({
          error: 'Quiz publishing is currently paused by the Director of Studies (DOS).',
        });
        return;
      }
      const title = String(req.body?.title ?? '').trim();
      const subjectName = String(req.body?.subject_name ?? 'General').trim();
      const className = String(req.body?.class_name ?? 'Senior 5').trim();
      const topic = String(req.body?.topic ?? 'Assessment').trim();
      const totalMarks = Number(req.body?.total_marks) || 100;
      const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

      if (!title) {
        res.status(400).json({ error: 'Quiz title is required.' });
        return;
      }

      let parsedQuestions: QuizQuestion[] = [];
      if (req.body?.questions_json) {
        try {
          const raw = JSON.parse(String(req.body.questions_json));
          if (Array.isArray(raw)) {
            parsedQuestions = raw.filter(
              (q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2
            );
          }
        } catch {
          parsedQuestions = [];
        }
      }

      const fileName = req.file ? req.file.originalname : `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.txt`;
      const storedFile = req.file ? req.file.filename : null;

      const info = db
        .prepare(
          `INSERT INTO quizzes (title, subject_id, subject_name, class_name, topic, total_marks, questions_json, file_name, stored_file, uploaded_by, uploader_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          subjectId,
          subjectName,
          className,
          topic,
          totalMarks,
          JSON.stringify(parsedQuestions),
          fileName,
          storedFile,
          req.auth!.uid,
          req.auth!.name
        );

      const created = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json({
        quiz: {
          ...created,
          questions: parsedQuestions,
        },
      });
    }
  );

  app.post('/api/quizzes/:id/submit', requireAuth, requireApprovedStudent, (req: AuthenticatedRequest, res) => {
    const studySettings = getStudySettings();
    if (req.auth!.role === 'student' && !studySettings.allow_online_quiz_submissions) {
      res.status(403).json({
        error: 'Online quiz submissions are currently paused by the Director of Studies (DOS).',
      });
      return;
    }
    const id = Number(req.params.id);
    const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    let questions: QuizQuestion[] = [];
    try {
      questions = JSON.parse(String(quiz.questions_json || '[]'));
    } catch {
      questions = [];
    }

    if (questions.length === 0) {
      res.status(400).json({ error: 'This quiz does not contain interactive questions.' });
      return;
    }

    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    let correctCount = 0;
    questions.forEach((q, index) => {
      if (Number(answers[index]) === Number(q.correctIndex)) {
        correctCount += 1;
      }
    });

    const totalMarks = Number(quiz.total_marks) || 100;
    const score = Math.round((correctCount / questions.length) * totalMarks);
    const { grade, status, percentage } = computeGradeAndStatus(
      score,
      totalMarks,
      studySettings.pass_mark_percent
    );

    const info = db
      .prepare(
        `INSERT INTO results (student_id, subject_id, subject_name, assessment_title, assessment_type, total_marks, score, grade, status, academic_term, academic_year, recorded_by)
         VALUES (?, ?, ?, ?, 'Quiz', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.auth!.uid,
        quiz.subject_id ?? null,
        String(quiz.subject_name),
        String(quiz.title),
        totalMarks,
        score,
        grade,
        status,
        studySettings.current_term || 'Term 1',
        studySettings.academic_year || '2026',
        quiz.uploaded_by ?? req.auth!.uid
      );

    res.status(201).json({
      resultId: Number(info.lastInsertRowid),
      correctCount,
      totalQuestions: questions.length,
      score,
      totalMarks,
      percentage,
      grade,
      status,
    });
  });

  app.get('/api/quizzes/:id/download', requireAuth, requireApprovedStudent, (req, res) => {
    const id = Number(req.params.id);
    const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const safeDownloadName = String(quiz.file_name || `quiz_${id}.txt`).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (quiz.stored_file) {
      const resolved = path.resolve(UPLOADS_DIR, String(quiz.stored_file));
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        res.download(resolved, safeDownloadName);
        return;
      }
    }

    let questions: QuizQuestion[] = [];
    try {
      questions = JSON.parse(String(quiz.questions_json || '[]'));
    } catch {
      questions = [];
    }

    const questionLines = questions
      .map(
        (q, i) =>
          `Q${i + 1}. ${q.question}\n${q.options.map((o, oi) => `   ${String.fromCharCode(65 + oi)}) ${o}`).join('\n')}`
      )
      .join('\n\n');

    const textPayload = `${quiz.title}\nSubject: ${quiz.subject_name} | Class: ${quiz.class_name}\nTopic: ${quiz.topic} | Total Marks: ${quiz.total_marks}\nUploaded By: ${quiz.uploader_name}\n\n${questionLines || 'Refer to teacher classroom instructions.'}\n`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.send(textPayload);
  });

  app.delete('/api/quizzes/:id', requireAuth, requireRoles('teacher', 'dos', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== EXAMS =====================
  app.get('/api/exams', requireAuth, requireApprovedStudent, (_req, res) => {
    const rows = db.prepare('SELECT * FROM exams ORDER BY exam_date ASC, id DESC').all();
    res.json({ exams: rows });
  });

  app.post(
    '/api/exams',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
      const studySettings = getStudySettings();
      if (req.auth!.role === 'teacher' && !studySettings.allow_exam_publishing) {
        res.status(403).json({
          error: 'Exam publishing is currently paused by the Director of Studies (DOS).',
        });
        return;
      }
      const title = String(req.body?.title ?? '').trim();
      const subjectName = String(req.body?.subject_name ?? 'General').trim();
      const className = String(req.body?.class_name ?? 'Senior 5').trim();
      const examType = String(req.body?.exam_type ?? 'End of Term Exam').trim();
      const examDate = String(req.body?.exam_date ?? '2026-12-20').trim();
      const durationMinutes = Number(req.body?.duration_minutes) || 90;
      const totalMarks = Number(req.body?.total_marks) || 100;
      const instructions =
        String(req.body?.instructions ?? '').trim() ||
        'Complete all required sections within the allotted time.';
      const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

      if (!title) {
        res.status(400).json({ error: 'Exam title is required.' });
        return;
      }

      const fileName = req.file ? req.file.originalname : `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.txt`;
      const storedFile = req.file ? req.file.filename : null;

      const info = db
        .prepare(
          `INSERT INTO exams (title, subject_id, subject_name, class_name, exam_type, exam_date, duration_minutes, total_marks, instructions, file_name, stored_file, uploaded_by, uploader_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          subjectId,
          subjectName,
          className,
          examType,
          examDate,
          durationMinutes,
          totalMarks,
          instructions,
          fileName,
          storedFile,
          req.auth!.uid,
          req.auth!.name
        );

      const created = db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json({ exam: created });
    }
  );

  app.get('/api/exams/:id/download', requireAuth, requireApprovedStudent, (req, res) => {
    const id = Number(req.params.id);
    const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!exam) {
      res.status(404).json({ error: 'Examination paper not found.' });
      return;
    }

    const safeDownloadName = String(exam.file_name || `exam_${id}.txt`).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (exam.stored_file) {
      const resolved = path.resolve(UPLOADS_DIR, String(exam.stored_file));
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        res.download(resolved, safeDownloadName);
        return;
      }
    }

    const textPayload = `OFFICIAL EXAMINATION PAPER\n==========================\nTitle: ${exam.title}\nSubject: ${exam.subject_name}\nClass: ${exam.class_name}\nExam Type: ${exam.exam_type}\nDate: ${exam.exam_date}\nDuration: ${exam.duration_minutes} minutes\nTotal Marks: ${exam.total_marks}\nExaminer: ${exam.uploader_name}\n\nInstructions:\n${exam.instructions}\n`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.send(textPayload);
  });

  app.delete('/api/exams/:id', requireAuth, requireRoles('teacher', 'dos', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM exams WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== RESULTS =====================
  app.get('/api/results', requireAuth, requireApprovedStudent, (req: AuthenticatedRequest, res) => {
    const requestedStudentId = req.query.studentId ? Number(req.query.studentId) : null;

    if (req.auth!.role === 'student') {
      const rows = db
        .prepare(
          `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
           FROM results r
           JOIN users u ON u.id = r.student_id
           WHERE r.student_id = ?
           ORDER BY r.created_at DESC, r.id DESC`
        )
        .all(req.auth!.uid);
      res.json({ results: rows });
      return;
    }

    if (requestedStudentId && Number.isInteger(requestedStudentId)) {
      const rows = db
        .prepare(
          `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
           FROM results r
           JOIN users u ON u.id = r.student_id
           WHERE r.student_id = ?
           ORDER BY r.created_at DESC, r.id DESC`
        )
        .all(requestedStudentId);
      res.json({ results: rows });
      return;
    }

    const rows = db
      .prepare(
        `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
         FROM results r
         JOIN users u ON u.id = r.student_id
         ORDER BY r.created_at DESC, r.id DESC`
      )
      .all();
    res.json({ results: rows });
  });

  app.post('/api/results', requireAuth, requireRoles('teacher', 'dos', 'admin', 'headteacher'), (req: AuthenticatedRequest, res) => {
    const studentId = Number(req.body?.student_id);
    const subjectName = String(req.body?.subject_name ?? '').trim();
    const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;
    const assessmentTitle = String(req.body?.assessment_title ?? 'Assessment').trim();
    const assessmentType = String(req.body?.assessment_type ?? 'Exam');
    const totalMarks = Number(req.body?.total_marks) || 100;
    const score = Number(req.body?.score);

    if (!Number.isInteger(studentId) || !subjectName || Number.isNaN(score) || score < 0 || score > totalMarks) {
      res.status(400).json({ error: 'Valid student, subject, and score (0 to total marks) are required.' });
      return;
    }
    if (!['Quiz', 'Exam', 'Assignment'].includes(assessmentType)) {
      res.status(400).json({ error: 'Invalid assessment type.' });
      return;
    }

    const studySettings = getStudySettings();
    const academicTerm =
      String(req.body?.academic_term ?? studySettings.current_term ?? 'Term 1').trim().slice(0, 40) ||
      'Term 1';
    const academicYear =
      String(req.body?.academic_year ?? studySettings.academic_year ?? '2026').trim().slice(0, 20) ||
      '2026';
    const { grade, status } = computeGradeAndStatus(
      score,
      totalMarks,
      studySettings.pass_mark_percent
    );

    const info = db
      .prepare(
        `INSERT INTO results (student_id, subject_id, subject_name, assessment_title, assessment_type, total_marks, score, grade, status, academic_term, academic_year, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        studentId,
        subjectId,
        subjectName,
        assessmentTitle,
        assessmentType,
        totalMarks,
        score,
        grade,
        status,
        academicTerm,
        academicYear,
        req.auth!.uid
      );

    const created = db
      .prepare(
        `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
         FROM results r JOIN users u ON u.id = r.student_id
         WHERE r.id = ?`
      )
      .get(Number(info.lastInsertRowid));
    res.status(201).json({ result: created });
  });

  // ===================== STUDENT CLASS & SUBJECT ATTENDANCE =====================
  app.get('/api/student-attendance', requireAuth, requireApprovedStudent, (req: AuthenticatedRequest, res) => {
    const dateFilter = String(req.query.date ?? '').trim();
    const classFilter = String(req.query.className ?? '').trim();
    const subjectFilter = String(req.query.subjectName ?? '').trim();

    if (req.auth!.role === 'student') {
      const rows = db
        .prepare(
          `SELECT sa.*, u.student_code, u.full_name as student_name
           FROM student_attendance sa
           JOIN users u ON u.id = sa.student_id
           WHERE sa.student_id = ?
           ORDER BY sa.date DESC, sa.subject_name ASC, sa.id DESC
           LIMIT 500`
        )
        .all(req.auth!.uid);
      res.json({ attendance: rows });
      return;
    }

    const conditions: string[] = [];
    const params: Array<string> = [];

    if (dateFilter) {
      conditions.push('sa.date = ?');
      params.push(dateFilter);
    }
    if (classFilter) {
      conditions.push('LOWER(TRIM(sa.class_name)) = LOWER(TRIM(?))');
      params.push(classFilter);
    }
    if (subjectFilter) {
      conditions.push('LOWER(TRIM(sa.subject_name)) = LOWER(TRIM(?))');
      params.push(subjectFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT sa.*, u.student_code, u.full_name as student_name
         FROM student_attendance sa
         JOIN users u ON u.id = sa.student_id
         ${whereClause}
         ORDER BY sa.date DESC, sa.class_name ASC, sa.subject_name ASC, u.full_name ASC
         LIMIT 1000`
      )
      .all(...params);

    res.json({ attendance: rows });
  });

  app.post(
    '/api/student-attendance',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin', 'headteacher'),
    (req: AuthenticatedRequest, res) => {
      const subjectName = String(req.body?.subject_name ?? '').trim();
      const className = String(req.body?.class_name ?? '').trim();
      const date = String(req.body?.date ?? '').trim();
      const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;
      const records = Array.isArray(req.body?.records) ? req.body.records : [];

      if (!subjectName || subjectName.length > 100) {
        res.status(400).json({ error: 'Please select a valid subject name.' });
        return;
      }
      if (!className || className.length > 60) {
        res.status(400).json({ error: 'Please select a valid class (e.g. Senior 1–Senior 6).' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        res.status(400).json({ error: 'Please provide a valid date (YYYY-MM-DD).' });
        return;
      }
      if (records.length === 0 || records.length > 500) {
        res.status(400).json({ error: 'Please include at least one student attendance entry.' });
        return;
      }

      let resolvedSubjectId: number | null = null;
      if (rawSubjectId && Number.isInteger(rawSubjectId) && rawSubjectId > 0) {
        const subRow = db.prepare('SELECT id FROM subjects WHERE id = ?').get(rawSubjectId) as
          | { id: number }
          | undefined;
        if (subRow) resolvedSubjectId = subRow.id;
      }
      if (resolvedSubjectId === null) {
        const subByName = db
          .prepare('SELECT id FROM subjects WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))')
          .get(subjectName) as { id: number } | undefined;
        if (subByName) resolvedSubjectId = subByName.id;
      }

      const validStatuses = new Set(['Present', 'Absent', 'Late', 'Excused']);
      const normalizedEntries: Array<{
        studentId: number;
        studentClass: string;
        status: string;
        remarks: string;
      }> = [];
      const checkStudent = db.prepare(
        "SELECT id, class_name FROM users WHERE id = ? AND role = 'student'"
      );

      for (const item of records) {
        const studentId = Number(item?.student_id);
        const status = String(item?.status ?? 'Present').trim();
        const remarks = String(item?.remarks ?? '').trim().slice(0, 200);
        const itemClass = String(item?.class_name ?? '').trim();

        if (!Number.isInteger(studentId) || studentId <= 0) {
          res.status(400).json({ error: 'Invalid student entry in attendance submission.' });
          return;
        }
        if (!validStatuses.has(status)) {
          res.status(400).json({ error: `Invalid attendance status: ${status}` });
          return;
        }
        const studentRow = checkStudent.get(studentId) as
          | { id: number; class_name: string }
          | undefined;
        if (!studentRow) {
          res.status(400).json({ error: `Student #${studentId} was not found.` });
          return;
        }
        const resolvedClass =
          className === 'ALL_CLASSES'
            ? itemClass || studentRow.class_name || 'Senior 5'
            : className;
        normalizedEntries.push({ studentId, studentClass: resolvedClass, status, remarks });
      }

      const upsertStmt = db.prepare(`
        INSERT INTO student_attendance (
          student_id, subject_id, subject_name, class_name, date, status, remarks, recorded_by, recorder_name
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, subject_name, class_name, date)
        DO UPDATE SET
          subject_id = excluded.subject_id,
          status = excluded.status,
          remarks = excluded.remarks,
          recorded_by = excluded.recorded_by,
          recorder_name = excluded.recorder_name,
          updated_at = CURRENT_TIMESTAMP
      `);

      const saveTx = db.transaction(() => {
        for (const entry of normalizedEntries) {
          upsertStmt.run(
            entry.studentId,
            resolvedSubjectId,
            subjectName,
            entry.studentClass,
            date,
            entry.status,
            entry.remarks,
            req.auth!.uid,
            req.auth!.name
          );
        }
      });
      saveTx();

      const saved =
        className === 'ALL_CLASSES'
          ? db
              .prepare(
                `SELECT sa.*, u.student_code, u.full_name as student_name
                 FROM student_attendance sa
                 JOIN users u ON u.id = sa.student_id
                 WHERE sa.date = ?
                   AND LOWER(TRIM(sa.subject_name)) = LOWER(TRIM(?))
                 ORDER BY sa.class_name ASC, u.full_name ASC`
              )
              .all(date, subjectName)
          : db
              .prepare(
                `SELECT sa.*, u.student_code, u.full_name as student_name
                 FROM student_attendance sa
                 JOIN users u ON u.id = sa.student_id
                 WHERE sa.date = ?
                   AND LOWER(TRIM(sa.class_name)) = LOWER(TRIM(?))
                   AND LOWER(TRIM(sa.subject_name)) = LOWER(TRIM(?))
                 ORDER BY u.full_name ASC`
              )
              .all(date, className, subjectName);

      res.status(201).json({ attendance: saved, savedCount: normalizedEntries.length });
    }
  );

  app.delete(
    '/api/student-attendance/:id',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin', 'headteacher'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid attendance record ID.' });
        return;
      }
      const existing = db
        .prepare('SELECT id, recorded_by FROM student_attendance WHERE id = ?')
        .get(id) as { id: number; recorded_by: number | null } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }
      if (req.auth!.role === 'teacher' && existing.recorded_by !== req.auth!.uid) {
        res.status(403).json({ error: 'You can only delete attendance entries that you recorded.' });
        return;
      }
      db.prepare('DELETE FROM student_attendance WHERE id = ?').run(id);
      res.json({ deleted: true });
    }
  );

  // ===================== ADMIN USER MANAGEMENT =====================
  app.get('/api/admin/users', requireAuth, requireRoles('admin', 'headteacher'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, student_code, full_name, email, phone, role, class_name,
                academic_year, entry_marks, admission_status, admission_letter_code,
                approved_by, approved_at, admission_remarks, dob, gender, created_at
         FROM users ORDER BY id DESC`
      )
      .all() as Record<string, unknown>[];
    res.json({ users: rows.map(sanitizeUserRow) });
  });

  app.post('/api/admin/users', requireAuth, requireRoles('admin'), (req: AuthenticatedRequest, res) => {
    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phoneRaw = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role = String(req.body?.role ?? 'student').toLowerCase() as UserRole;
    const className = String(req.body?.class_name ?? 'Senior 5').trim() || 'Senior 5';
    const academicYear =
      String(req.body?.academic_year ?? getStudySettings().academic_year ?? '2026').trim() || '2026';

    let entryMarks: number | null = null;
    if (
      req.body?.entry_marks !== undefined &&
      req.body?.entry_marks !== null &&
      String(req.body.entry_marks).trim() !== ''
    ) {
      const parsed = Number(req.body.entry_marks);
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
        res.status(400).json({ error: 'Entry marks must be between 0 and 100.' });
        return;
      }
      entryMarks = Math.round(parsed * 10) / 10;
    }

    const rawAdmissionStatus = String(req.body?.admission_status ?? 'Approved').trim();
    const admissionStatus: AdmissionStatus =
      rawAdmissionStatus === 'Pending' || rawAdmissionStatus === 'Rejected'
        ? rawAdmissionStatus
        : 'Approved';

    if (!['student', 'teacher', 'dos', 'headteacher', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }
    if (role === 'admin' && (isAdminClaimed() || isEnvAdminConfigured())) {
      res.status(409).json({
        error: 'An Administrator account already exists. Only one Administrator is allowed.',
      });
      return;
    }
    if (role === 'headteacher' && isHeadteacherRegistered()) {
      res.status(409).json({
        error: 'A Headteacher account already exists. Only one Headteacher is allowed.',
      });
      return;
    }
    if (role === 'teacher') {
      if (!phoneRaw) {
        res.status(400).json({ error: 'Phone number is required for Teacher accounts.' });
        return;
      }
      if (!isValidPhone(phoneRaw)) {
        res.status(400).json({ error: 'Please enter a valid phone number (7 to 15 digits).' });
        return;
      }
    } else if (phoneRaw && !isValidPhone(phoneRaw)) {
      res.status(400).json({ error: 'Please enter a valid phone number (7 to 15 digits).' });
      return;
    }
    if (!fullName || !isValidEmail(email) || password.length < 8) {
      res.status(400).json({ error: 'Full name, valid email, and password (8+ chars) are required.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'Email address is already registered.' });
      return;
    }

    const code = generateNextCode(role);
    const hash = hashPassword(password);
    const letterCode =
      role === 'student' && admissionStatus === 'Approved'
        ? generateAdmissionLetterCode(academicYear, code)
        : null;
    const approvedBy = role === 'student' && admissionStatus === 'Approved' ? req.auth!.name : null;
    const approvedAt =
      role === 'student' && admissionStatus === 'Approved' ? new Date().toISOString() : null;

    try {
      const info = db
        .prepare(
          `INSERT INTO users (
            student_code, full_name, email, phone, password_hash, role, class_name,
            academic_year, entry_marks, admission_status, admission_letter_code, approved_by, approved_at
          )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          fullName,
          email,
          phoneRaw || null,
          hash,
          role,
          className,
          academicYear,
          entryMarks,
          admissionStatus,
          letterCode,
          approvedBy,
          approvedAt
        );

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json({ user: sanitizeUserRow(created) });
    } catch {
      res.status(409).json({ error: 'Unable to create user due to an existing email or unique role limit.' });
    }
  });

  app.put('/api/admin/users/:id', requireAuth, requireRoles('admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phoneRaw = String(req.body?.phone ?? '').trim();
    const role = String(req.body?.role ?? 'student').toLowerCase() as UserRole;
    const className = String(req.body?.class_name ?? 'Senior 5').trim();

    if (!Number.isInteger(id) || !fullName || !isValidEmail(email)) {
      res.status(400).json({ error: 'Valid user ID, name, and email are required.' });
      return;
    }
    const existingRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    if (!['student', 'teacher', 'dos', 'headteacher', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    if (role === 'admin' && isAdminClaimed(id)) {
      res.status(409).json({
        error: 'An Administrator account already exists. Only one Administrator is allowed.',
      });
      return;
    }
    if (role === 'headteacher' && isHeadteacherRegistered(id)) {
      res.status(409).json({
        error: 'A Headteacher account already exists. Only one Headteacher is allowed.',
      });
      return;
    }
    if (role === 'teacher') {
      if (!phoneRaw) {
        res.status(400).json({ error: 'Phone number is required for Teacher accounts.' });
        return;
      }
      if (!isValidPhone(phoneRaw)) {
        res.status(400).json({ error: 'Please enter a valid phone number (7 to 15 digits).' });
        return;
      }
    } else if (phoneRaw && !isValidPhone(phoneRaw)) {
      res.status(400).json({ error: 'Please enter a valid phone number (7 to 15 digits).' });
      return;
    }

    const academicYear =
      req.body?.academic_year !== undefined
        ? String(req.body.academic_year).trim() || String(existingRow.academic_year || '2026')
        : String(existingRow.academic_year || '2026');

    let entryMarks: number | null =
      existingRow.entry_marks !== null && existingRow.entry_marks !== undefined
        ? Number(existingRow.entry_marks)
        : null;
    if (req.body?.entry_marks !== undefined) {
      if (req.body.entry_marks === null || String(req.body.entry_marks).trim() === '') {
        entryMarks = null;
      } else {
        const parsed = Number(req.body.entry_marks);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
          res.status(400).json({ error: 'Entry marks must be between 0 and 100.' });
          return;
        }
        entryMarks = Math.round(parsed * 10) / 10;
      }
    }

    const admissionStatus =
      req.body?.admission_status &&
      ['Pending', 'Approved', 'Rejected'].includes(String(req.body.admission_status))
        ? String(req.body.admission_status)
        : String(existingRow.admission_status || 'Approved');

    const letterCode =
      role === 'student' && admissionStatus === 'Approved'
        ? existingRow.admission_letter_code
          ? String(existingRow.admission_letter_code)
          : generateAdmissionLetterCode(academicYear, String(existingRow.student_code))
        : existingRow.admission_letter_code
        ? String(existingRow.admission_letter_code)
        : null;
    const approvedBy =
      role === 'student' && admissionStatus === 'Approved'
        ? String(existingRow.approved_by || req.auth!.name)
        : existingRow.approved_by
        ? String(existingRow.approved_by)
        : null;
    const approvedAt =
      role === 'student' && admissionStatus === 'Approved'
        ? String(existingRow.approved_at || new Date().toISOString())
        : existingRow.approved_at
        ? String(existingRow.approved_at)
        : null;

    try {
      db.prepare(
        `UPDATE users
         SET full_name = ?, email = ?, phone = ?, role = ?, class_name = ?,
             academic_year = ?, entry_marks = ?, admission_status = ?,
             admission_letter_code = ?, approved_by = ?, approved_at = ?
         WHERE id = ?`
      ).run(
        fullName,
        email,
        phoneRaw || null,
        role,
        className,
        academicYear,
        entryMarks,
        admissionStatus,
        letterCode,
        approvedBy,
        approvedAt,
        id
      );
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
      res.json({ user: sanitizeUserRow(updated) });
    } catch {
      res.status(409).json({ error: 'Email or unique role conflicts with another user.' });
    }
  });

  app.delete('/api/admin/users/:id', requireAuth, requireRoles('admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (id === req.auth!.uid) {
      res.status(400).json({ error: 'You cannot delete your currently signed-in account.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== HEADTEACHER & ADMIN REPORTS =====================
  app.get('/api/reports/overview', requireAuth, requireRoles('headteacher', 'admin'), (_req, res) => {
    const students = db
      .prepare(
        `SELECT u.id as student_id, u.student_code, u.full_name, u.class_name,
                COUNT(r.id) as assessments,
                COALESCE(SUM(r.score), 0) as total_score,
                COALESCE(SUM(r.total_marks), 0) as total_marks
         FROM users u
         LEFT JOIN results r ON r.student_id = u.id
         WHERE u.role = 'student'
         GROUP BY u.id
         ORDER BY total_score DESC, u.full_name ASC`
      )
      .all() as Array<{
      student_id: number;
      student_code: string;
      full_name: string;
      class_name: string;
      assessments: number;
      total_score: number;
      total_marks: number;
    }>;

    const studentPerformance = students.map((s) => {
      const pct = s.total_marks > 0 ? Math.round((s.total_score / s.total_marks) * 1000) / 10 : 0;
      return {
        ...s,
        percentage: pct,
        division: s.assessments > 0 ? computeDivision(pct) : 'No Assessments Yet',
        status: (s.assessments > 0 && pct >= 50 ? 'Pass' : 'Fail') as 'Pass' | 'Fail',
      };
    });

    const subjectPerformance = db
      .prepare(
        `SELECT subject_name,
                COUNT(*) as attempts,
                ROUND(AVG((score * 100.0) / total_marks), 1) as average_percentage,
                ROUND(SUM(CASE WHEN status = 'Pass' THEN 100.0 ELSE 0.0 END) / COUNT(*), 1) as pass_rate
         FROM results
         GROUP BY subject_name
         ORDER BY average_percentage DESC`
      )
      .all();

    const teachers = db
      .prepare(
        `SELECT u.id as teacher_id, u.student_code, u.full_name, u.email, u.phone,
                (SELECT COUNT(*) FROM subjects s WHERE s.teacher_id = u.id) as subjects_count,
                (SELECT COUNT(*) FROM notes n WHERE n.uploaded_by = u.id) as notes_count,
                (SELECT COUNT(*) FROM quizzes q WHERE q.uploaded_by = u.id) as quizzes_count,
                (SELECT COUNT(*) FROM exams e WHERE e.uploaded_by = u.id) as exams_count,
                (SELECT COALESCE(SUM(classes_taught), 0) FROM teacher_attendance ta WHERE ta.teacher_id = u.id) as classes_taught,
                (SELECT COUNT(*) FROM teacher_attendance ta WHERE ta.teacher_id = u.id) as total_days,
                (SELECT COUNT(*) FROM teacher_attendance ta WHERE ta.teacher_id = u.id AND ta.status IN ('Present', 'Late')) as present_days
         FROM users u
         WHERE u.role = 'teacher'
         ORDER BY u.full_name ASC`
      )
      .all() as Array<{
      teacher_id: number;
      student_code: string;
      full_name: string;
      email: string;
      phone: string | null;
      subjects_count: number;
      notes_count: number;
      quizzes_count: number;
      exams_count: number;
      classes_taught: number;
      total_days: number;
      present_days: number;
    }>;

    const teacherActivity = teachers.map((t) => ({
      teacher_id: t.teacher_id,
      student_code: t.student_code,
      full_name: t.full_name,
      email: t.email,
      phone: t.phone ? String(t.phone) : null,
      subjects_count: t.subjects_count,
      notes_count: t.notes_count,
      quizzes_count: t.quizzes_count,
      exams_count: t.exams_count,
      classes_taught: t.classes_taught,
      attendance_rate:
        t.total_days > 0 ? Math.round((t.present_days / t.total_days) * 1000) / 10 : 100,
    }));

    const attendance = db
      .prepare(
        `SELECT ta.*, u.full_name as teacher_name
         FROM teacher_attendance ta
         JOIN users u ON u.id = ta.teacher_id
         ORDER BY ta.date DESC, u.full_name ASC`
      )
      .all();

    const examResults = db
      .prepare(
        `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
         FROM results r
         JOIN users u ON u.id = r.student_id
         ORDER BY r.created_at DESC, r.id DESC`
      )
      .all();

    const financialRows = db
      .prepare('SELECT * FROM financial_records ORDER BY date DESC, id DESC')
      .all() as Array<{
      id: number;
      date: string;
      category: string;
      description: string;
      record_type: 'Income' | 'Expense';
      amount: number;
    }>;

    const totalIncome = financialRows
      .filter((f) => f.record_type === 'Income')
      .reduce((acc, f) => acc + f.amount, 0);
    const totalExpense = financialRows
      .filter((f) => f.record_type === 'Expense')
      .reduce((acc, f) => acc + f.amount, 0);

    res.json({
      studentPerformance,
      subjectPerformance,
      teacherActivity,
      attendance,
      examResults,
      financials: {
        records: financialRows,
        totalIncome,
        totalExpense,
        netBalance: totalIncome - totalExpense,
      },
    });
  });

  app.post('/api/reports/attendance', requireAuth, requireRoles('dos', 'headteacher', 'admin'), (req, res) => {
    const teacherId = Number(req.body?.teacher_id);
    const date = String(req.body?.date ?? '').trim();
    const status = String(req.body?.status ?? 'Present');
    const classesTaught = Number(req.body?.classes_taught) || 0;
    const notes = String(req.body?.notes ?? '').trim();

    if (!Number.isInteger(teacherId) || !date || !['Present', 'Late', 'Absent', 'On Leave'].includes(status)) {
      res.status(400).json({ error: 'Valid teacher, date, and attendance status are required.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO teacher_attendance (teacher_id, date, status, classes_taught, notes)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(teacherId, date, status, classesTaught, notes);

    const created = db
      .prepare(
        `SELECT ta.*, u.full_name as teacher_name
         FROM teacher_attendance ta JOIN users u ON u.id = ta.teacher_id
         WHERE ta.id = ?`
      )
      .get(Number(info.lastInsertRowid));
    res.status(201).json({ attendance: created });
  });

  app.post('/api/reports/financials', requireAuth, requireRoles('admin', 'headteacher'), (req: AuthenticatedRequest, res) => {
    const date = String(req.body?.date ?? '').trim();
    const category = String(req.body?.category ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const recordType = String(req.body?.record_type ?? 'Income');
    const amount = Number(req.body?.amount);

    if (!date || !category || !description || !['Income', 'Expense'].includes(recordType) || Number.isNaN(amount) || amount <= 0) {
      res.status(400).json({ error: 'All financial record fields and a positive amount are required.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO financial_records (date, category, description, record_type, amount, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(date, category, description, recordType, amount, req.auth!.uid);

    const created = db
      .prepare('SELECT * FROM financial_records WHERE id = ?')
      .get(Number(info.lastInsertRowid));
    res.status(201).json({ record: created });
  });

  // ===================== HEADTEACHER EMERGENCY SETTINGS & HANDOVER =====================
  app.get(
    '/api/headteacher/settings',
    requireAuth,
    requireRoles('headteacher', 'admin'),
    (_req, res) => {
      const currentHt = db
        .prepare(
          `SELECT id, student_code, full_name, email, phone, role, class_name,
                  academic_year, entry_marks, admission_status, admission_letter_code,
                  approved_by, approved_at, admission_remarks, dob, gender, created_at
           FROM users WHERE role = 'headteacher' LIMIT 1`
        )
        .get() as Record<string, unknown> | undefined;

      const staffCandidates = db
        .prepare(
          `SELECT id, student_code, full_name, email, phone, role, class_name,
                  academic_year, entry_marks, admission_status, admission_letter_code,
                  approved_by, approved_at, admission_remarks, dob, gender, created_at
           FROM users WHERE role IN ('teacher', 'dos')
           ORDER BY role ASC, full_name ASC`
        )
        .all() as Record<string, unknown>[];

      const handoverLogs = db
        .prepare('SELECT * FROM headteacher_handover_logs ORDER BY created_at DESC, id DESC LIMIT 20')
        .all();

      res.json({
        headteacher: currentHt ? sanitizeUserRow(currentHt) : null,
        staffCandidates: staffCandidates.map(sanitizeUserRow),
        handoverLogs,
      });
    }
  );

  app.post(
    '/api/headteacher/emergency-update',
    requireAuth,
    requireRoles('headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const mode = String(req.body?.mode ?? 'replace').trim().toLowerCase();
      const currentPassword = String(req.body?.current_password ?? '');
      const reason = String(req.body?.reason ?? '').trim().slice(0, 250);

      if (!verifyCallerPassword(req.auth!.uid, req.auth!.role, currentPassword)) {
        res.status(403).json({
          error: 'Current account password verification failed. Please re-enter your password.',
        });
        return;
      }

      if (!reason || reason.length < 3) {
        res.status(400).json({
          error: 'Please enter a brief emergency handover or update reason (at least 3 characters).',
        });
        return;
      }

      const currentHt = db
        .prepare("SELECT * FROM users WHERE role = 'headteacher' LIMIT 1")
        .get() as Record<string, unknown> | undefined;

      if (mode === 'promote') {
        const targetUserId = Number(req.body?.target_user_id);
        if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
          res.status(400).json({ error: 'Please select an eligible Teacher or DOS to promote.' });
          return;
        }
        const targetUser = db
          .prepare("SELECT * FROM users WHERE id = ? AND role IN ('teacher', 'dos')")
          .get(targetUserId) as Record<string, unknown> | undefined;
        if (!targetUser) {
          res.status(404).json({ error: 'Selected staff member was not found.' });
          return;
        }

        const prevName = currentHt ? String(currentHt.full_name) : 'Unassigned Seat';
        const prevEmail = currentHt ? String(currentHt.email) : 'none';
        let logId = 0;

        const tx = db.transaction(() => {
          if (currentHt) {
            db.prepare(
              `UPDATE users
               SET role = 'teacher',
                   class_name = CASE WHEN class_name = 'Administration' THEN 'Sciences Dept' ELSE class_name END
               WHERE id = ?`
            ).run(Number(currentHt.id));
          }
          db.prepare(
            `UPDATE users SET role = 'headteacher', class_name = 'Administration' WHERE id = ?`
          ).run(targetUserId);

          const logInfo = db
            .prepare(
              `INSERT INTO headteacher_handover_logs (
                mode, previous_name, previous_email, new_name, new_email, reason, changed_by_name, changed_by_role
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              'Staff Emergency Transfer',
              prevName,
              prevEmail,
              String(targetUser.full_name),
              String(targetUser.email),
              reason,
              req.auth!.name,
              req.auth!.role
            );
          logId = Number(logInfo.lastInsertRowid);
        });
        tx();

        const updatedHt = db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(targetUserId) as Record<string, unknown>;
        const handoverLog = db
          .prepare('SELECT * FROM headteacher_handover_logs WHERE id = ?')
          .get(logId);

        res.json({
          headteacher: sanitizeUserRow(updatedHt),
          handoverLog,
          replacedSelf: Boolean(currentHt && Number(currentHt.id) === req.auth!.uid),
          selfUpdated: false,
        });
        return;
      }

      // mode === 'replace' (Update existing seat or assign new incoming Headteacher credentials)
      const fullName = String(req.body?.full_name ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const phoneRaw = String(req.body?.phone ?? '').trim();
      const newPassword = String(req.body?.new_password ?? '');

      if (!/^[A-Za-z\s'-]{2,60}$/.test(fullName)) {
        res.status(400).json({
          error: 'Headteacher name should be 2–60 characters containing letters and spaces.',
        });
        return;
      }
      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'Please provide a valid Headteacher email address.' });
        return;
      }
      if (phoneRaw && !isValidPhone(phoneRaw)) {
        res.status(400).json({
          error: 'Please enter a valid phone number (7 to 15 digits).',
        });
        return;
      }

      const isChangingEmail = !currentHt || String(currentHt.email).toLowerCase() !== email;
      if ((isChangingEmail || !currentHt) && !newPassword) {
        res.status(400).json({
          error: 'A new password is required when assigning a new Headteacher email.',
        });
        return;
      }
      if (newPassword) {
        if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
          res.status(400).json({
            error: 'New password must be at least 8 characters and include both letters and numbers.',
          });
          return;
        }
      }

      const emailConflict = currentHt
        ? db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, Number(currentHt.id))
        : db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (emailConflict) {
        res.status(409).json({
          error: 'That email address already belongs to another school account.',
        });
        return;
      }

      const prevName = currentHt ? String(currentHt.full_name) : 'Unassigned Seat';
      const prevEmail = currentHt ? String(currentHt.email) : 'none';
      const passwordHash = newPassword ? hashPassword(newPassword) : null;
      let htId = currentHt ? Number(currentHt.id) : 0;
      let logId = 0;

      const tx = db.transaction(() => {
        if (currentHt) {
          if (passwordHash) {
            db.prepare(
              `UPDATE users SET full_name = ?, email = ?, phone = ?, password_hash = ? WHERE id = ?`
            ).run(fullName, email, phoneRaw || null, passwordHash, htId);
          } else {
            db.prepare(
              `UPDATE users SET full_name = ?, email = ?, phone = ? WHERE id = ?`
            ).run(fullName, email, phoneRaw || null, htId);
          }
        } else {
          const code = generateNextCode('headteacher');
          const info = db
            .prepare(
              `INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name)
               VALUES (?, ?, ?, ?, ?, 'headteacher', 'Administration')`
            )
            .run(code, fullName, email, phoneRaw || null, passwordHash!);
          htId = Number(info.lastInsertRowid);
        }

        const logInfo = db
          .prepare(
            `INSERT INTO headteacher_handover_logs (
              mode, previous_name, previous_email, new_name, new_email, reason, changed_by_name, changed_by_role
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            isChangingEmail ? 'Emergency Replacement' : 'Credential & Profile Update',
            prevName,
            prevEmail,
            fullName,
            email,
            reason,
            req.auth!.name,
            req.auth!.role
          );
        logId = Number(logInfo.lastInsertRowid);
      });
      tx();

      const updatedHtRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(htId) as Record<string, unknown>;
      const updatedUser = sanitizeUserRow(updatedHtRow);
      const handoverLog = db
        .prepare('SELECT * FROM headteacher_handover_logs WHERE id = ?')
        .get(logId);

      const callerWasHt = Boolean(currentHt && Number(currentHt.id) === req.auth!.uid);
      const replacedSelf = callerWasHt && isChangingEmail;
      const selfUpdated = callerWasHt && !isChangingEmail;
      const refreshedToken = selfUpdated
        ? signSessionToken({
            uid: updatedUser.id,
            email: updatedUser.email,
            role: updatedUser.role,
            name: updatedUser.full_name,
          })
        : undefined;

      res.json({
        headteacher: updatedUser,
        handoverLog,
        replacedSelf,
        selfUpdated,
        token: refreshedToken,
      });
    }
  );

  // ===================== DOS STUDY SYSTEM CONTROL & TIMETABLES =====================
  app.get('/api/study-settings', requireAuth, (_req, res) => {
    res.json({ settings: getStudySettings() });
  });

  app.put(
    '/api/study-settings',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const academicYear = String(req.body?.academic_year ?? '2026').trim().slice(0, 20) || '2026';
      const currentTerm = String(req.body?.current_term ?? 'Term 1').trim().slice(0, 30) || 'Term 1';
      const studyMode = String(req.body?.study_mode ?? 'Regular Classes').trim() as StudyMode;
      const passMarkPercent = Number(req.body?.pass_mark_percent);
      const dailyStartTime = String(req.body?.daily_start_time ?? '08:00').trim();
      const dailyEndTime = String(req.body?.daily_end_time ?? '16:30').trim();
      const periodDurationMinutes = Number(req.body?.period_duration_minutes);
      const dosDirective = String(req.body?.dos_directive ?? '').trim().slice(0, 500);

      if (!VALID_STUDY_MODES.includes(studyMode)) {
        res.status(400).json({ error: 'Invalid study system mode selected.' });
        return;
      }
      if (Number.isNaN(passMarkPercent) || passMarkPercent < 1 || passMarkPercent > 100) {
        res.status(400).json({ error: 'Pass mark percentage must be between 1 and 100.' });
        return;
      }
      if (!/^\d{2}:\d{2}$/.test(dailyStartTime) || !/^\d{2}:\d{2}$/.test(dailyEndTime) || dailyStartTime >= dailyEndTime) {
        res.status(400).json({ error: 'Daily study hours must use HH:MM format with end time after start time.' });
        return;
      }
      if (
        Number.isNaN(periodDurationMinutes) ||
        periodDurationMinutes < 15 ||
        periodDurationMinutes > 180
      ) {
        res.status(400).json({ error: 'Period duration must be between 15 and 180 minutes.' });
        return;
      }

      const nextSettings: StudySystemSettings = {
        academic_year: academicYear,
        current_term: currentTerm,
        study_mode: studyMode,
        pass_mark_percent: Math.round(passMarkPercent),
        daily_start_time: dailyStartTime,
        daily_end_time: dailyEndTime,
        period_duration_minutes: Math.round(periodDurationMinutes),
        allow_note_uploads: Boolean(req.body?.allow_note_uploads ?? true),
        allow_quiz_publishing: Boolean(req.body?.allow_quiz_publishing ?? true),
        allow_exam_publishing: Boolean(req.body?.allow_exam_publishing ?? true),
        allow_online_quiz_submissions: Boolean(req.body?.allow_online_quiz_submissions ?? true),
        dos_directive: dosDirective,
        updated_at: new Date().toISOString(),
        updated_by: req.auth!.name,
      };

      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('dos_study_settings', ?)"
      ).run(JSON.stringify(nextSettings));

      res.json({ settings: nextSettings });
    }
  );

  app.get('/api/timetables', requireAuth, requireApprovedStudent, (req: AuthenticatedRequest, res) => {
    const dayFilter = String(req.query.day ?? '').trim();
    const teacherFilter = req.query.teacherId ? Number(req.query.teacherId) : null;
    const classFilter = String(req.query.className ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();
    const termFilter = String(req.query.term ?? '').trim();

    const dayOrderSql = `CASE t.day_of_week
      WHEN 'Monday' THEN 1
      WHEN 'Tuesday' THEN 2
      WHEN 'Wednesday' THEN 3
      WHEN 'Thursday' THEN 4
      WHEN 'Friday' THEN 5
      WHEN 'Saturday' THEN 6
      ELSE 7 END`;

    if (req.auth!.role === 'teacher') {
      const conditions = ['t.teacher_id = ?', "t.status = 'Published'"];
      const params: Array<string | number> = [req.auth!.uid];
      if (dayFilter) {
        conditions.push('t.day_of_week = ?');
        params.push(dayFilter);
      }
      if (termFilter) {
        conditions.push('LOWER(TRIM(t.academic_term)) = LOWER(TRIM(?))');
        params.push(termFilter);
      }
      const rows = db
        .prepare(
          `SELECT t.*, u.student_code as teacher_code, u.full_name as live_teacher_name
           FROM timetables t
           JOIN users u ON u.id = t.teacher_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY t.academic_term ASC, ${dayOrderSql}, t.start_time ASC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      res.json({
        timetables: rows.map((r) => ({
          ...r,
          teacher_name: String(r.live_teacher_name || r.teacher_name),
        })),
      });
      return;
    }

    if (req.auth!.role === 'student') {
      const studentRow = db
        .prepare('SELECT class_name FROM users WHERE id = ?')
        .get(req.auth!.uid) as { class_name: string } | undefined;
      const studentClassKey = normalizeClassKey(studentRow?.class_name || 'Senior 5');
      const conditions = ["t.status = 'Published'"];
      const params: Array<string> = [];
      if (termFilter) {
        conditions.push('LOWER(TRIM(t.academic_term)) = LOWER(TRIM(?))');
        params.push(termFilter);
      }
      const rows = db
        .prepare(
          `SELECT t.*, u.student_code as teacher_code, u.full_name as live_teacher_name
           FROM timetables t
           JOIN users u ON u.id = t.teacher_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY t.academic_term ASC, ${dayOrderSql}, t.start_time ASC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      const scoped = rows
        .filter((r) => normalizeClassKey(String(r.class_name)) === studentClassKey)
        .map((r) => ({
          ...r,
          teacher_name: String(r.live_teacher_name || r.teacher_name),
        }));
      res.json({ timetables: scoped });
      return;
    }

    // DOS, Headteacher, Admin view
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (teacherFilter && Number.isInteger(teacherFilter)) {
      conditions.push('t.teacher_id = ?');
      params.push(teacherFilter);
    }
    if (dayFilter) {
      conditions.push('t.day_of_week = ?');
      params.push(dayFilter);
    }
    if (statusFilter) {
      conditions.push('t.status = ?');
      params.push(statusFilter);
    }
    if (termFilter) {
      conditions.push('LOWER(TRIM(t.academic_term)) = LOWER(TRIM(?))');
      params.push(termFilter);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT t.*, u.student_code as teacher_code, u.full_name as live_teacher_name
         FROM timetables t
         JOIN users u ON u.id = t.teacher_id
         ${whereClause}
         ORDER BY t.academic_term ASC, ${dayOrderSql}, t.start_time ASC, t.class_name ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const filtered = (
      classFilter
        ? rows.filter((r) => normalizeClassKey(String(r.class_name)) === normalizeClassKey(classFilter))
        : rows
    ).map((r) => ({
      ...r,
      teacher_name: String(r.live_teacher_name || r.teacher_name),
    }));

    res.json({ timetables: filtered });
  });

  app.post(
    '/api/timetables',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const teacherId = Number(req.body?.teacher_id);
      const subjectName = String(req.body?.subject_name ?? '').trim();
      const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;
      const className = String(req.body?.class_name ?? '').trim();
      const dayOfWeek = String(req.body?.day_of_week ?? '').trim() as DayOfWeek;
      const startTime = String(req.body?.start_time ?? '').trim();
      const endTime = String(req.body?.end_time ?? '').trim();
      const room = String(req.body?.room ?? '').trim().slice(0, 60);
      const academicTerm = String(req.body?.academic_term ?? 'Term 1').trim().slice(0, 40) || 'Term 1';
      const notes = String(req.body?.notes ?? '').trim().slice(0, 200);
      const status = String(req.body?.status ?? 'Published').trim() === 'Draft' ? 'Draft' : 'Published';

      if (!Number.isInteger(teacherId) || teacherId <= 0) {
        res.status(400).json({ error: 'Please select a teacher for this timetable period.' });
        return;
      }
      const teacherRow = db
        .prepare("SELECT id, full_name, role FROM users WHERE id = ? AND role IN ('teacher', 'dos', 'headteacher')")
        .get(teacherId) as { id: number; full_name: string; role: string } | undefined;
      if (!teacherRow) {
        res.status(404).json({ error: 'Selected teacher account was not found.' });
        return;
      }
      if (!subjectName || subjectName.length > 100) {
        res.status(400).json({ error: 'Please provide a valid subject name.' });
        return;
      }
      if (!className || className.length > 60) {
        res.status(400).json({ error: 'Please select a valid class (e.g. Senior 1–Senior 6).' });
        return;
      }
      if (!VALID_DAYS.includes(dayOfWeek)) {
        res.status(400).json({ error: 'Please select a valid weekday (Monday–Saturday).' });
        return;
      }
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
        res.status(400).json({ error: 'Start and end times must use HH:MM format with end time after start time.' });
        return;
      }

      if (status === 'Published') {
        const teacherClash = db
          .prepare(
            `SELECT id, subject_name, class_name, start_time, end_time
             FROM timetables
             WHERE teacher_id = ? AND day_of_week = ? AND status = 'Published'
               AND LOWER(TRIM(academic_term)) = LOWER(TRIM(?))
               AND start_time < ? AND end_time > ?
             LIMIT 1`
          )
          .get(teacherId, dayOfWeek, academicTerm, endTime, startTime) as
          | { subject_name: string; class_name: string; start_time: string; end_time: string }
          | undefined;
        if (teacherClash) {
          res.status(409).json({
            error: `Schedule conflict (${academicTerm}): ${teacherRow.full_name} is already assigned to ${teacherClash.subject_name} (${teacherClash.class_name}) on ${dayOfWeek} ${teacherClash.start_time}–${teacherClash.end_time}.`,
          });
          return;
        }

        const sameDaySlots = db
          .prepare(
            `SELECT id, subject_name, class_name, teacher_name, start_time, end_time
             FROM timetables
             WHERE day_of_week = ? AND status = 'Published'
               AND LOWER(TRIM(academic_term)) = LOWER(TRIM(?))
               AND start_time < ? AND end_time > ?`
          )
          .all(dayOfWeek, academicTerm, endTime, startTime) as Array<{
          class_name: string;
          subject_name: string;
          teacher_name: string;
          start_time: string;
          end_time: string;
        }>;
        const targetClassKey = normalizeClassKey(className);
        const classClash = sameDaySlots.find((s) => normalizeClassKey(s.class_name) === targetClassKey);
        if (classClash) {
          res.status(409).json({
            error: `Class conflict (${academicTerm}): ${className} already has ${classClash.subject_name} with ${classClash.teacher_name} on ${dayOfWeek} ${classClash.start_time}–${classClash.end_time}.`,
          });
          return;
        }
      }

      let resolvedSubjectId: number | null = null;
      if (rawSubjectId && Number.isInteger(rawSubjectId) && rawSubjectId > 0) {
        const subRow = db.prepare('SELECT id FROM subjects WHERE id = ?').get(rawSubjectId) as
          | { id: number }
          | undefined;
        if (subRow) resolvedSubjectId = subRow.id;
      }
      if (resolvedSubjectId === null) {
        const subByName = db
          .prepare('SELECT id FROM subjects WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))')
          .get(subjectName) as { id: number } | undefined;
        if (subByName) resolvedSubjectId = subByName.id;
      }

      const info = db
        .prepare(
          `INSERT INTO timetables (
            teacher_id, teacher_name, subject_id, subject_name, class_name,
            day_of_week, start_time, end_time, room, academic_term, notes, status, created_by, creator_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          teacherId,
          teacherRow.full_name,
          resolvedSubjectId,
          subjectName,
          className,
          dayOfWeek,
          startTime,
          endTime,
          room,
          academicTerm,
          notes,
          status,
          req.auth!.uid,
          req.auth!.name
        );

      const created = db
        .prepare(
          `SELECT t.*, u.student_code as teacher_code
           FROM timetables t JOIN users u ON u.id = t.teacher_id
           WHERE t.id = ?`
        )
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ timetable: created });
    }
  );

  app.put(
    '/api/timetables/:id',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid timetable entry ID.' });
        return;
      }
      const existing = db.prepare('SELECT id FROM timetables WHERE id = ?').get(id);
      if (!existing) {
        res.status(404).json({ error: 'Timetable entry not found.' });
        return;
      }

      const teacherId = Number(req.body?.teacher_id);
      const subjectName = String(req.body?.subject_name ?? '').trim();
      const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;
      const className = String(req.body?.class_name ?? '').trim();
      const dayOfWeek = String(req.body?.day_of_week ?? '').trim() as DayOfWeek;
      const startTime = String(req.body?.start_time ?? '').trim();
      const endTime = String(req.body?.end_time ?? '').trim();
      const room = String(req.body?.room ?? '').trim().slice(0, 60);
      const academicTerm = String(req.body?.academic_term ?? 'Term 1').trim().slice(0, 40) || 'Term 1';
      const notes = String(req.body?.notes ?? '').trim().slice(0, 200);
      const status = String(req.body?.status ?? 'Published').trim() === 'Draft' ? 'Draft' : 'Published';

      const teacherRow = db
        .prepare("SELECT id, full_name FROM users WHERE id = ? AND role IN ('teacher', 'dos', 'headteacher')")
        .get(teacherId) as { id: number; full_name: string } | undefined;
      if (!teacherRow) {
        res.status(404).json({ error: 'Selected teacher account was not found.' });
        return;
      }
      if (!subjectName || !className || !VALID_DAYS.includes(dayOfWeek)) {
        res.status(400).json({ error: 'Valid subject, class, and weekday are required.' });
        return;
      }
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
        res.status(400).json({ error: 'End time must be after start time (HH:MM).' });
        return;
      }

      if (status === 'Published') {
        const teacherClash = db
          .prepare(
            `SELECT id, subject_name, class_name, start_time, end_time
             FROM timetables
             WHERE id != ? AND teacher_id = ? AND day_of_week = ? AND status = 'Published'
               AND LOWER(TRIM(academic_term)) = LOWER(TRIM(?))
               AND start_time < ? AND end_time > ?
             LIMIT 1`
          )
          .get(id, teacherId, dayOfWeek, academicTerm, endTime, startTime) as
          | { subject_name: string; class_name: string; start_time: string; end_time: string }
          | undefined;
        if (teacherClash) {
          res.status(409).json({
            error: `Schedule conflict (${academicTerm}): ${teacherRow.full_name} is already assigned to ${teacherClash.subject_name} (${teacherClash.class_name}) on ${dayOfWeek} ${teacherClash.start_time}–${teacherClash.end_time}.`,
          });
          return;
        }

        const sameDaySlots = db
          .prepare(
            `SELECT id, subject_name, class_name, teacher_name, start_time, end_time
             FROM timetables
             WHERE id != ? AND day_of_week = ? AND status = 'Published'
               AND LOWER(TRIM(academic_term)) = LOWER(TRIM(?))
               AND start_time < ? AND end_time > ?`
          )
          .all(id, dayOfWeek, academicTerm, endTime, startTime) as Array<{
          class_name: string;
          subject_name: string;
          teacher_name: string;
          start_time: string;
          end_time: string;
        }>;
        const targetClassKey = normalizeClassKey(className);
        const classClash = sameDaySlots.find((s) => normalizeClassKey(s.class_name) === targetClassKey);
        if (classClash) {
          res.status(409).json({
            error: `Class conflict (${academicTerm}): ${className} already has ${classClash.subject_name} with ${classClash.teacher_name} on ${dayOfWeek} ${classClash.start_time}–${classClash.end_time}.`,
          });
          return;
        }
      }

      let resolvedSubjectId: number | null = null;
      if (rawSubjectId && Number.isInteger(rawSubjectId) && rawSubjectId > 0) {
        const subRow = db.prepare('SELECT id FROM subjects WHERE id = ?').get(rawSubjectId) as
          | { id: number }
          | undefined;
        if (subRow) resolvedSubjectId = subRow.id;
      }
      if (resolvedSubjectId === null) {
        const subByName = db
          .prepare('SELECT id FROM subjects WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))')
          .get(subjectName) as { id: number } | undefined;
        if (subByName) resolvedSubjectId = subByName.id;
      }

      db.prepare(
        `UPDATE timetables
         SET teacher_id = ?, teacher_name = ?, subject_id = ?, subject_name = ?, class_name = ?,
             day_of_week = ?, start_time = ?, end_time = ?, room = ?, academic_term = ?,
             notes = ?, status = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        teacherId,
        teacherRow.full_name,
        resolvedSubjectId,
        subjectName,
        className,
        dayOfWeek,
        startTime,
        endTime,
        room,
        academicTerm,
        notes,
        status,
        id
      );

      const updated = db
        .prepare(
          `SELECT t.*, u.student_code as teacher_code
           FROM timetables t JOIN users u ON u.id = t.teacher_id
           WHERE t.id = ?`
        )
        .get(id);
      res.json({ timetable: updated });
    }
  );

  app.post(
    '/api/timetables/term-action',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const action = String(req.body?.action ?? '').trim();

      if (action === 'publish_term') {
        const academicTerm = String(req.body?.academic_term ?? '').trim();
        if (!academicTerm) {
          res.status(400).json({ error: 'Please select an academic term to publish.' });
          return;
        }
        const termDrafts = db
          .prepare(
            `SELECT * FROM timetables
             WHERE LOWER(TRIM(academic_term)) = LOWER(TRIM(?)) AND status = 'Draft'
             ORDER BY id ASC`
          )
          .all(academicTerm) as Array<{
          id: number;
          teacher_id: number;
          teacher_name: string;
          subject_name: string;
          class_name: string;
          day_of_week: string;
          start_time: string;
          end_time: string;
        }>;

        if (termDrafts.length === 0) {
          res.status(400).json({ error: `No Draft periods found for ${academicTerm}.` });
          return;
        }

        const existingPublished = db
          .prepare(
            `SELECT id, teacher_id, teacher_name, subject_name, class_name, day_of_week, start_time, end_time
             FROM timetables
             WHERE LOWER(TRIM(academic_term)) = LOWER(TRIM(?)) AND status = 'Published'`
          )
          .all(academicTerm) as Array<{
          id: number;
          teacher_id: number;
          teacher_name: string;
          subject_name: string;
          class_name: string;
          day_of_week: string;
          start_time: string;
          end_time: string;
        }>;

        const checkPool = [...existingPublished];
        for (const draft of termDrafts) {
          const tClash = checkPool.find(
            (slot) =>
              slot.teacher_id === draft.teacher_id &&
              slot.day_of_week === draft.day_of_week &&
              slot.start_time < draft.end_time &&
              slot.end_time > draft.start_time
          );
          if (tClash) {
            res.status(409).json({
              error: `Cannot publish ${academicTerm}: ${draft.teacher_name} has a conflict on ${draft.day_of_week} ${draft.start_time}–${draft.end_time}.`,
            });
            return;
          }
          const cClash = checkPool.find(
            (slot) =>
              normalizeClassKey(slot.class_name) === normalizeClassKey(draft.class_name) &&
              slot.day_of_week === draft.day_of_week &&
              slot.start_time < draft.end_time &&
              slot.end_time > draft.start_time
          );
          if (cClash) {
            res.status(409).json({
              error: `Cannot publish ${academicTerm}: ${draft.class_name} has a class conflict on ${draft.day_of_week} ${draft.start_time}–${draft.end_time}.`,
            });
            return;
          }
          checkPool.push(draft);
        }

        const info = db
          .prepare(
            `UPDATE timetables SET status = 'Published', updated_at = CURRENT_TIMESTAMP
             WHERE LOWER(TRIM(academic_term)) = LOWER(TRIM(?)) AND status = 'Draft'`
          )
          .run(academicTerm);

        res.json({ updatedCount: info.changes, academic_term: academicTerm });
        return;
      }

      if (action === 'copy_term') {
        const sourceTerm = String(req.body?.source_term ?? '').trim();
        const targetTerm = String(req.body?.target_term ?? '').trim().slice(0, 40);
        const targetStatus =
          String(req.body?.target_status ?? 'Draft').trim() === 'Published' ? 'Published' : 'Draft';

        if (!sourceTerm || !targetTerm) {
          res.status(400).json({ error: 'Both source term and target term are required.' });
          return;
        }
        if (sourceTerm.toLowerCase() === targetTerm.toLowerCase()) {
          res.status(400).json({ error: 'Target term must be different from the source term.' });
          return;
        }

        const sourceSlots = db
          .prepare(
            `SELECT * FROM timetables
             WHERE LOWER(TRIM(academic_term)) = LOWER(TRIM(?))
             ORDER BY id ASC`
          )
          .all(sourceTerm) as Array<{
          teacher_id: number;
          teacher_name: string;
          subject_id: number | null;
          subject_name: string;
          class_name: string;
          day_of_week: string;
          start_time: string;
          end_time: string;
          room: string;
          notes: string;
        }>;

        if (sourceSlots.length === 0) {
          res.status(404).json({ error: `No timetable periods found in ${sourceTerm} to copy.` });
          return;
        }

        if (targetStatus === 'Published') {
          const existingTargetPublished = db
            .prepare(
              `SELECT teacher_id, teacher_name, subject_name, class_name, day_of_week, start_time, end_time
               FROM timetables
               WHERE LOWER(TRIM(academic_term)) = LOWER(TRIM(?)) AND status = 'Published'`
            )
            .all(targetTerm) as Array<{
            teacher_id: number;
            teacher_name: string;
            subject_name: string;
            class_name: string;
            day_of_week: string;
            start_time: string;
            end_time: string;
          }>;
          const pool = [...existingTargetPublished];
          for (const slot of sourceSlots) {
            const tClash = pool.find(
              (p) =>
                p.teacher_id === slot.teacher_id &&
                p.day_of_week === slot.day_of_week &&
                p.start_time < slot.end_time &&
                p.end_time > slot.start_time
            );
            if (tClash) {
              res.status(409).json({
                error: `Conflict copying as Published to ${targetTerm}: ${slot.teacher_name} overlaps on ${slot.day_of_week} ${slot.start_time}–${slot.end_time}. Copy as Draft first to adjust periods.`,
              });
              return;
            }
            const cClash = pool.find(
              (p) =>
                normalizeClassKey(p.class_name) === normalizeClassKey(slot.class_name) &&
                p.day_of_week === slot.day_of_week &&
                p.start_time < slot.end_time &&
                p.end_time > slot.start_time
            );
            if (cClash) {
              res.status(409).json({
                error: `Conflict copying as Published to ${targetTerm}: ${slot.class_name} overlaps on ${slot.day_of_week} ${slot.start_time}–${slot.end_time}. Copy as Draft first to adjust periods.`,
              });
              return;
            }
            pool.push(slot);
          }
        }

        const insertStmt = db.prepare(
          `INSERT INTO timetables (
            teacher_id, teacher_name, subject_id, subject_name, class_name,
            day_of_week, start_time, end_time, room, academic_term, notes, status, created_by, creator_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const tx = db.transaction(() => {
          for (const slot of sourceSlots) {
            insertStmt.run(
              slot.teacher_id,
              slot.teacher_name,
              slot.subject_id,
              slot.subject_name,
              slot.class_name,
              slot.day_of_week,
              slot.start_time,
              slot.end_time,
              slot.room,
              targetTerm,
              slot.notes,
              targetStatus,
              req.auth!.uid,
              req.auth!.name
            );
          }
        });
        tx();

        res.status(201).json({
          createdCount: sourceSlots.length,
          source_term: sourceTerm,
          target_term: targetTerm,
          status: targetStatus,
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported term timetable action.' });
    }
  );

  app.delete(
    '/api/timetables/:id',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid timetable ID.' });
        return;
      }
      db.prepare('DELETE FROM timetables WHERE id = ?').run(id);
      res.json({ deleted: true });
    }
  );

  app.get(
    '/api/dos/overview',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (_req, res) => {
      const settings = getStudySettings();
      const dayOrderSql = `CASE t.day_of_week
        WHEN 'Monday' THEN 1
        WHEN 'Tuesday' THEN 2
        WHEN 'Wednesday' THEN 3
        WHEN 'Thursday' THEN 4
        WHEN 'Friday' THEN 5
        WHEN 'Saturday' THEN 6
        ELSE 7 END`;

      const timetables = db
        .prepare(
          `SELECT t.*, u.student_code as teacher_code, u.full_name as live_teacher_name
           FROM timetables t
           JOIN users u ON u.id = t.teacher_id
           ORDER BY t.academic_term ASC, ${dayOrderSql}, t.start_time ASC, t.class_name ASC`
        )
        .all() as Array<Record<string, unknown>>;

      const subjects = db
        .prepare(
          `SELECT s.*, u.full_name as teacher_name
           FROM subjects s
           LEFT JOIN users u ON u.id = s.teacher_id
           ORDER BY s.name ASC`
        )
        .all();

      const teacherRows = db
        .prepare(
          `SELECT id, student_code, full_name, email, phone, role, class_name,
                  academic_year, entry_marks, admission_status, admission_letter_code,
                  approved_by, approved_at, admission_remarks, dob, gender, created_at
           FROM users WHERE role = 'teacher'
           ORDER BY full_name ASC`
        )
        .all() as Record<string, unknown>[];

      const studentsCount = (
        db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student'").get() as { c: number }
      ).c;
      const notesCount = (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c;
      const quizzesCount = (db.prepare('SELECT COUNT(*) as c FROM quizzes').get() as { c: number }).c;
      const examsCount = (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c;

      const attAgg = db
        .prepare(
          `SELECT COUNT(*) as totalRecords,
                  COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) as presentCount,
                  COALESCE(SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END), 0) as absentCount,
                  COALESCE(SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END), 0) as lateCount
           FROM student_attendance`
        )
        .get() as {
        totalRecords: number;
        presentCount: number;
        absentCount: number;
        lateCount: number;
      };

      const teacherDelivery = db
        .prepare(
          `SELECT u.id as teacher_id, u.student_code, u.full_name, u.email, u.phone,
                  (SELECT COUNT(*) FROM subjects s WHERE s.teacher_id = u.id) as subjects_count,
                  (SELECT COUNT(*) FROM timetables tt WHERE tt.teacher_id = u.id AND tt.status = 'Published') as timetable_periods,
                  (SELECT COUNT(*) FROM notes n WHERE n.uploaded_by = u.id) as notes_count,
                  (SELECT COUNT(*) FROM quizzes q WHERE q.uploaded_by = u.id) as quizzes_count,
                  (SELECT COUNT(*) FROM exams e WHERE e.uploaded_by = u.id) as exams_count
           FROM users u
           WHERE u.role = 'teacher'
           ORDER BY u.full_name ASC`
        )
        .all();

      const subjectPerformance = db
        .prepare(
          `SELECT subject_name,
                  COUNT(*) as attempts,
                  ROUND(AVG((score * 100.0) / total_marks), 1) as average_percentage,
                  ROUND(SUM(CASE WHEN status = 'Pass' THEN 100.0 ELSE 0.0 END) / COUNT(*), 1) as pass_rate
           FROM results
           GROUP BY subject_name
           ORDER BY average_percentage DESC`
        )
        .all();

      res.json({
        settings,
        timetables: timetables.map((r) => ({
          ...r,
          teacher_name: String(r.live_teacher_name || r.teacher_name),
        })),
        subjects,
        teachers: teacherRows.map(sanitizeUserRow),
        studentsCount,
        notesCount,
        quizzesCount,
        examsCount,
        studentAttendanceSummary: attAgg,
        teacherDelivery,
        subjectPerformance,
      });
    }
  );

  // ===================== ADMISSIONS, PROMOTION POLICY & ANNUAL ACCOUNT UPDATE =====================
  app.get('/api/promotion-policy', requireAuth, (_req, res) => {
    res.json({ policy: getPromotionPolicy() });
  });

  app.put(
    '/api/promotion-policy',
    requireAuth,
    requireRoles('admin', 'headteacher', 'dos'),
    (req: AuthenticatedRequest, res) => {
      const academicYear = String(req.body?.academic_year ?? '2026').trim().slice(0, 20) || '2026';
      const minPromotionMarks = Number(req.body?.min_promotion_marks);
      const minEntryMarks = Number(req.body?.min_entry_marks);

      if (Number.isNaN(minPromotionMarks) || minPromotionMarks < 0 || minPromotionMarks > 100) {
        res.status(400).json({ error: 'Minimum promotion marks must be between 0 and 100.' });
        return;
      }
      if (Number.isNaN(minEntryMarks) || minEntryMarks < 0 || minEntryMarks > 100) {
        res.status(400).json({ error: 'Minimum entry marks must be between 0 and 100.' });
        return;
      }

      const rawThresholds = req.body?.class_thresholds;
      const classThresholds: Record<string, number> = {
        ...DEFAULT_PROMOTION_POLICY.class_thresholds,
      };
      if (rawThresholds && typeof rawThresholds === 'object') {
        for (const [cls, val] of Object.entries(rawThresholds as Record<string, unknown>)) {
          const num = Number(val);
          if (Number.isNaN(num) || num < 0 || num > 100) {
            res.status(400).json({ error: `Invalid promotion marks threshold for ${cls} (must be 0–100).` });
            return;
          }
          classThresholds[cls] = Math.round(num * 10) / 10;
        }
      }

      const nextPolicy: PromotionPolicy = {
        academic_year: academicYear,
        min_promotion_marks: Math.round(minPromotionMarks * 10) / 10,
        min_entry_marks: Math.round(minEntryMarks * 10) / 10,
        class_thresholds: classThresholds,
        allow_student_annual_update: Boolean(req.body?.allow_student_annual_update ?? true),
        updated_at: new Date().toISOString(),
        updated_by: req.auth!.name,
      };

      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('promotion_policy', ?)"
      ).run(JSON.stringify(nextPolicy));

      res.json({ policy: nextPolicy });
    }
  );

  app.get(
    '/api/admin/admissions',
    requireAuth,
    requireRoles('admin', 'headteacher'),
    (_req, res) => {
      const students = db
        .prepare(
          `SELECT id, student_code, full_name, email, phone, role, class_name,
                  academic_year, entry_marks, admission_status, admission_letter_code,
                  approved_by, approved_at, admission_remarks, dob, gender, created_at
           FROM users
           WHERE role = 'student'
           ORDER BY CASE admission_status WHEN 'Pending' THEN 1 WHEN 'Rejected' THEN 2 ELSE 3 END, created_at DESC, id DESC`
        )
        .all() as Record<string, unknown>[];

      const promotionLogs = db
        .prepare('SELECT * FROM student_promotion_logs ORDER BY created_at DESC, id DESC LIMIT 100')
        .all();

      res.json({
        students: students.map(sanitizeUserRow),
        policy: getPromotionPolicy(),
        promotionLogs,
      });
    }
  );

  app.post(
    '/api/admin/admissions/:id/confirm',
    requireAuth,
    requireRoles('admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const studentRow = db
        .prepare("SELECT * FROM users WHERE id = ? AND role = 'student'")
        .get(id) as Record<string, unknown> | undefined;
      if (!studentRow) {
        res.status(404).json({ error: 'Student registration record not found.' });
        return;
      }

      const className =
        String(req.body?.class_name ?? studentRow.class_name ?? 'Senior 5').trim() ||
        String(studentRow.class_name || 'Senior 5');
      const academicYear =
        String(req.body?.academic_year ?? studentRow.academic_year ?? '2026').trim() ||
        String(studentRow.academic_year || '2026');
      const remarks = String(req.body?.remarks ?? '').trim().slice(0, 250);

      const letterCode = studentRow.admission_letter_code
        ? String(studentRow.admission_letter_code)
        : generateAdmissionLetterCode(academicYear, String(studentRow.student_code));
      const approvedAt = new Date().toISOString();

      db.prepare(
        `UPDATE users
         SET admission_status = 'Approved',
             admission_letter_code = ?,
             approved_by = ?,
             approved_at = ?,
             admission_remarks = ?,
             class_name = ?,
             academic_year = ?
         WHERE id = ?`
      ).run(letterCode, req.auth!.name, approvedAt, remarks || null, className, academicYear, id);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
      res.json({ student: sanitizeUserRow(updated) });
    }
  );

  app.post(
    '/api/admin/admissions/:id/reject',
    requireAuth,
    requireRoles('admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }
      const studentRow = db
        .prepare("SELECT * FROM users WHERE id = ? AND role = 'student'")
        .get(id) as Record<string, unknown> | undefined;
      if (!studentRow) {
        res.status(404).json({ error: 'Student registration record not found.' });
        return;
      }

      const remarks =
        String(req.body?.remarks ?? '').trim().slice(0, 250) ||
        'Registration declined by Administrator.';

      db.prepare(
        `UPDATE users
         SET admission_status = 'Rejected',
             approved_by = ?,
             approved_at = ?,
             admission_remarks = ?
         WHERE id = ?`
      ).run(req.auth!.name, new Date().toISOString(), remarks, id);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
      res.json({ student: sanitizeUserRow(updated) });
    }
  );

  app.get('/api/student/admission', requireAuth, (req: AuthenticatedRequest, res) => {
    let targetId = req.auth!.uid;
    if (req.auth!.role !== 'student') {
      const requestedId = req.query.studentId ? Number(req.query.studentId) : null;
      if (requestedId && Number.isInteger(requestedId)) {
        targetId = requestedId;
      } else {
        const firstStudent = db
          .prepare("SELECT id FROM users WHERE role = 'student' ORDER BY id ASC LIMIT 1")
          .get() as { id: number } | undefined;
        if (firstStudent) targetId = firstStudent.id;
      }
    }

    const studentRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(targetId) as Record<string, unknown> | undefined;
    if (!studentRow) {
      res.status(404).json({ error: 'Student record not found.' });
      return;
    }

    const agg = db
      .prepare(
        `SELECT COUNT(*) as assessments,
                COALESCE(SUM(score), 0) as totalScore,
                COALESCE(SUM(total_marks), 0) as totalMarks
         FROM results WHERE student_id = ?`
      )
      .get(targetId) as { assessments: number; totalScore: number; totalMarks: number };

    const percentage =
      agg.totalMarks > 0 ? Math.round((agg.totalScore / agg.totalMarks) * 1000) / 10 : null;

    const promotionLogs = db
      .prepare(
        `SELECT * FROM student_promotion_logs
         WHERE student_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 30`
      )
      .all(targetId);

    res.json({
      student: sanitizeUserRow(studentRow),
      policy: getPromotionPolicy(),
      dbMarksSummary: {
        assessments: agg.assessments,
        totalScore: agg.totalScore,
        totalMarks: agg.totalMarks,
        percentage,
      },
      promotionLogs,
    });
  });

  app.post(
    '/api/student/annual-update',
    requireAuth,
    requireRoles('student'),
    requireApprovedStudent,
    (req: AuthenticatedRequest, res) => {
      const policy = getPromotionPolicy();
      if (!policy.allow_student_annual_update) {
        res.status(403).json({
          error: 'Annual student promotion updates are currently closed by school administration.',
        });
        return;
      }

      const targetYear = String(req.body?.target_academic_year ?? '').trim().slice(0, 20);
      const targetClass = String(req.body?.target_class ?? '').trim().slice(0, 60);
      const rawEnteredMarks = req.body?.entered_marks;

      if (!targetYear || !targetClass) {
        res.status(400).json({ error: 'Target academic year and next class are required.' });
        return;
      }
      if (
        rawEnteredMarks === undefined ||
        rawEnteredMarks === null ||
        String(rawEnteredMarks).trim() === ''
      ) {
        res.status(400).json({ error: 'Please enter your marks (0–100%) to verify promotion.' });
        return;
      }
      const parsedEntered = Number(rawEnteredMarks);
      if (Number.isNaN(parsedEntered) || parsedEntered < 0 || parsedEntered > 100) {
        res.status(400).json({ error: 'Entered marks must be a valid percentage between 0 and 100.' });
        return;
      }
      const enteredMarks = Math.round(parsedEntered * 10) / 10;

      const studentRow = db
        .prepare("SELECT * FROM users WHERE id = ? AND role = 'student'")
        .get(req.auth!.uid) as Record<string, unknown> | undefined;
      if (!studentRow) {
        res.status(404).json({ error: 'Student account not found.' });
        return;
      }

      const fromYear = String(studentRow.academic_year || '2026');
      const fromClass = String(studentRow.class_name || 'Senior 5');

      if (
        fromYear === targetYear &&
        normalizeClassKey(fromClass) === normalizeClassKey(targetClass)
      ) {
        res.status(400).json({
          error: 'Please select a new academic year or next class to promote your account.',
        });
        return;
      }

      const agg = db
        .prepare(
          `SELECT COUNT(*) as assessments,
                  COALESCE(SUM(score), 0) as totalScore,
                  COALESCE(SUM(total_marks), 0) as totalMarks
           FROM results WHERE student_id = ?`
        )
        .get(req.auth!.uid) as { assessments: number; totalScore: number; totalMarks: number };

      if (agg.assessments === 0 || agg.totalMarks <= 0) {
        res.status(400).json({
          error:
            'No recorded assessment marks exist in the database for your account yet. Ask your teacher to record your marks before annual promotion.',
        });
        return;
      }

      const dbPercentage = Math.round((agg.totalScore / agg.totalMarks) * 1000) / 10;
      const requiredMarks = getRequiredPromotionMarks(policy, fromClass, targetClass);

      if (Math.abs(enteredMarks - dbPercentage) > 0.5) {
        const reason = `Wrong marks: entered ${enteredMarks}% does not match database marks (${dbPercentage}%).`;
        const info = db
          .prepare(
            `INSERT INTO student_promotion_logs (
              student_id, student_code, student_name, from_year, to_year, from_class, to_class,
              entered_marks, database_marks, required_marks, outcome, reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Denied - Wrong Marks', ?)`
          )
          .run(
            req.auth!.uid,
            String(studentRow.student_code),
            String(studentRow.full_name),
            fromYear,
            targetYear,
            fromClass,
            targetClass,
            enteredMarks,
            dbPercentage,
            requiredMarks,
            reason
          );
        const log = db
          .prepare('SELECT * FROM student_promotion_logs WHERE id = ?')
          .get(Number(info.lastInsertRowid));
        res.status(400).json({
          error: `Wrong marks: the marks you entered (${enteredMarks}%) do not match your marks recorded in the database. Please enter your exact official marks.`,
          log,
        });
        return;
      }

      if (dbPercentage < requiredMarks) {
        const reason = `Promotion denied: verified marks ${dbPercentage}% are below administration requirement (${requiredMarks}%).`;
        const info = db
          .prepare(
            `INSERT INTO student_promotion_logs (
              student_id, student_code, student_name, from_year, to_year, from_class, to_class,
              entered_marks, database_marks, required_marks, outcome, reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Denied - Below Threshold', ?)`
          )
          .run(
            req.auth!.uid,
            String(studentRow.student_code),
            String(studentRow.full_name),
            fromYear,
            targetYear,
            fromClass,
            targetClass,
            enteredMarks,
            dbPercentage,
            requiredMarks,
            reason
          );
        const log = db
          .prepare('SELECT * FROM student_promotion_logs WHERE id = ?')
          .get(Number(info.lastInsertRowid));
        res.status(403).json({
          error: `Promotion denied: your marks (${dbPercentage}%) are below the required promotion marks (${requiredMarks}%) set by school administration for ${targetClass}.`,
          log,
        });
        return;
      }

      const reason = `Verified marks (${dbPercentage}%) met required threshold (${requiredMarks}%). Promoted from ${fromClass} (${fromYear}) to ${targetClass} (${targetYear}).`;
      let logId = 0;

      const tx = db.transaction(() => {
        db.prepare(`UPDATE users SET academic_year = ?, class_name = ? WHERE id = ?`).run(
          targetYear,
          targetClass,
          req.auth!.uid
        );
        const info = db
          .prepare(
            `INSERT INTO student_promotion_logs (
              student_id, student_code, student_name, from_year, to_year, from_class, to_class,
              entered_marks, database_marks, required_marks, outcome, reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Promoted', ?)`
          )
          .run(
            req.auth!.uid,
            String(studentRow.student_code),
            String(studentRow.full_name),
            fromYear,
            targetYear,
            fromClass,
            targetClass,
            enteredMarks,
            dbPercentage,
            requiredMarks,
            reason
          );
        logId = Number(info.lastInsertRowid);
      });
      tx();

      const updatedRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(req.auth!.uid) as Record<string, unknown>;
      const updatedUser = sanitizeUserRow(updatedRow);
      const token = signSessionToken({
        uid: updatedUser.id,
        email: updatedUser.email,
        role: updatedUser.role,
        name: updatedUser.full_name,
      });
      const log = db.prepare('SELECT * FROM student_promotion_logs WHERE id = ?').get(logId);

      res.json({
        user: updatedUser,
        token,
        log,
        message: `Annual account promotion approved! Your account is now updated to ${targetClass} (${targetYear}).`,
      });
    }
  );

  // ===================== PUBLIC END-OF-TERM STUDENT REPORT SITE =====================
  app.get('/api/public/student-report', (req, res) => {
    const rawCode = String(req.query.code ?? '').trim();
    const rawTerm = String(req.query.term ?? 'ALL').trim();

    if (!rawCode || !/^[A-Za-z0-9_-]{3,30}$/.test(rawCode)) {
      res.status(400).json({
        error: 'Please enter a valid Student Code (for example, STD001).',
      });
      return;
    }

    const studentRow = db
      .prepare(
        `SELECT id, student_code, full_name, class_name, academic_year, admission_status
         FROM users
         WHERE UPPER(TRIM(student_code)) = UPPER(TRIM(?)) AND role = 'student'
         LIMIT 1`
      )
      .get(rawCode) as
      | {
          id: number;
          student_code: string;
          full_name: string;
          class_name: string;
          academic_year: string;
          admission_status: AdmissionStatus;
        }
      | undefined;

    if (!studentRow) {
      res.status(404).json({
        error: `No student record was found for Student Code "${rawCode.toUpperCase()}".`,
      });
      return;
    }

    if (studentRow.admission_status !== 'Approved') {
      res.status(403).json({
        error:
          studentRow.admission_status === 'Rejected'
            ? 'This student registration was declined by school administration.'
            : 'This student registration is still pending Administrator confirmation. Official end-of-term marks will unlock once approved.',
      });
      return;
    }

    const studySettings = getStudySettings();
    const policy = getPromotionPolicy();
    const requiredPromotionMarks = getRequiredPromotionMarks(
      policy,
      studentRow.class_name,
      studentRow.class_name
    );

    const allStudentResults = db
      .prepare(
        `SELECT id, student_id, subject_id, subject_name, assessment_title, assessment_type,
                total_marks, score, grade, status, academic_term, academic_year, recorded_by, created_at
         FROM results
         WHERE student_id = ?
         ORDER BY academic_year DESC, academic_term ASC, subject_name ASC, created_at DESC`
      )
      .all(studentRow.id) as Array<{
      id: number;
      student_id: number;
      subject_id: number | null;
      subject_name: string;
      assessment_title: string;
      assessment_type: 'Quiz' | 'Exam' | 'Assignment';
      total_marks: number;
      score: number;
      grade: string;
      status: 'Pass' | 'Fail';
      academic_term: string;
      academic_year: string;
      recorded_by: number | null;
      created_at: string;
    }>;

    const termSet = new Set<string>(['Term 1', 'Term 2', 'Term 3']);
    if (studySettings.current_term) termSet.add(studySettings.current_term);
    for (const r of allStudentResults) {
      if (r.academic_term) termSet.add(r.academic_term);
    }

    const termFilter = rawTerm && rawTerm.toUpperCase() !== 'ALL' ? rawTerm : 'ALL';
    const filteredResults =
      termFilter === 'ALL'
        ? allStudentResults
        : allStudentResults.filter(
            (r) => r.academic_term.trim().toLowerCase() === termFilter.toLowerCase()
          );

    const totalScore = filteredResults.reduce((sum, r) => sum + Number(r.score || 0), 0);
    const totalMarks = filteredResults.reduce((sum, r) => sum + Number(r.total_marks || 0), 0);
    const percentage = totalMarks > 0 ? Math.round((totalScore / totalMarks) * 1000) / 10 : 0;
    const division =
      filteredResults.length > 0 ? computeDivision(percentage) : 'No Marks Recorded Yet';
    const overallStatus: 'Pass' | 'Fail' | 'Pending' =
      filteredResults.length === 0
        ? 'Pending'
        : percentage >= studySettings.pass_mark_percent
        ? 'Pass'
        : 'Fail';

    res.json({
      student: {
        student_code: studentRow.student_code,
        full_name: studentRow.full_name,
        class_name: studentRow.class_name,
        academic_year: studentRow.academic_year || studySettings.academic_year,
        admission_status: studentRow.admission_status,
      },
      termFilter,
      availableTerms: Array.from(termSet),
      studyContext: {
        academic_year: studySettings.academic_year,
        current_term: studySettings.current_term,
        pass_mark_percent: studySettings.pass_mark_percent,
        required_promotion_marks: requiredPromotionMarks,
      },
      summary: {
        assessments: filteredResults.length,
        totalScore,
        totalMarks,
        percentage,
        division,
        overallStatus,
        meetsPromotionThreshold:
          filteredResults.length > 0 && percentage >= requiredPromotionMarks,
      },
      results: filteredResults,
    });
  });

  // ===================== TEACHER -> DOS -> HEADTEACHER REPORTS =====================
  app.get(
    '/api/teacher-reports',
    requireAuth,
    requireRoles('teacher', 'dos', 'headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const termFilter = String(req.query.term ?? '').trim();
      const statusFilter = String(req.query.status ?? '').trim();
      const classFilter = String(req.query.className ?? '').trim();

      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (req.auth!.role === 'teacher') {
        conditions.push('teacher_id = ?');
        params.push(req.auth!.uid);
      }
      if (termFilter && termFilter.toUpperCase() !== 'ALL') {
        conditions.push('LOWER(TRIM(academic_term)) = LOWER(TRIM(?))');
        params.push(termFilter);
      }
      if (statusFilter && statusFilter.toUpperCase() !== 'ALL') {
        conditions.push('status = ?');
        params.push(statusFilter);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT * FROM teacher_dos_reports
           ${whereClause}
           ORDER BY created_at DESC, id DESC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      const filtered = classFilter && classFilter.toUpperCase() !== 'ALL'
        ? rows.filter((r) => normalizeClassKey(String(r.class_name)) === normalizeClassKey(classFilter))
        : rows;

      // Provide quick live grade stats for the signed-in teacher so they can auto-fill accurate numbers
      const statsRow = db
        .prepare(
          `SELECT COUNT(DISTINCT student_id) as studentsAssessed,
                  COUNT(*) as totalRecords,
                  ROUND(AVG((score * 100.0) / total_marks), 1) as averagePercentage,
                  ROUND(SUM(CASE WHEN status = 'Pass' THEN 100.0 ELSE 0.0 END) / NULLIF(COUNT(*), 0), 1) as passRate
           FROM results
           WHERE recorded_by = ?`
        )
        .get(req.auth!.uid) as {
        studentsAssessed: number;
        totalRecords: number;
        averagePercentage: number | null;
        passRate: number | null;
      };

      res.json({
        reports: filtered,
        myResultStats: {
          studentsAssessed: statsRow?.studentsAssessed ?? 0,
          totalRecords: statsRow?.totalRecords ?? 0,
          averagePercentage: statsRow?.averagePercentage ?? null,
          passRate: statsRow?.passRate ?? null,
        },
      });
    }
  );

  app.post(
    '/api/teacher-reports',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const studySettings = getStudySettings();
      const academicYear =
        String(req.body?.academic_year ?? studySettings.academic_year ?? '2026').trim().slice(0, 20) ||
        '2026';
      const academicTerm =
        String(req.body?.academic_term ?? studySettings.current_term ?? 'Term 1').trim().slice(0, 40) ||
        'Term 1';
      const className = String(req.body?.class_name ?? '').trim().slice(0, 60);
      const subjectName = String(req.body?.subject_name ?? '').trim().slice(0, 100);
      const reportTitle = String(req.body?.report_title ?? '').trim().slice(0, 140);
      const reportType =
        String(req.body?.report_type ?? 'Term Academic Report').trim().slice(0, 60) ||
        'Term Academic Report';
      const summaryNotes = String(req.body?.summary_notes ?? '').trim().slice(0, 1500);
      const challengesRecommendations = String(req.body?.challenges_recommendations ?? '')
        .trim()
        .slice(0, 1000);

      const studentsAssessed = Math.max(0, Math.round(Number(req.body?.students_assessed) || 0));
      let averageScore: number | null = null;
      if (
        req.body?.average_score !== undefined &&
        req.body?.average_score !== null &&
        String(req.body.average_score).trim() !== ''
      ) {
        const parsedAvg = Number(req.body.average_score);
        if (Number.isNaN(parsedAvg) || parsedAvg < 0 || parsedAvg > 100) {
          res.status(400).json({ error: 'Average score must be between 0 and 100%.' });
          return;
        }
        averageScore = Math.round(parsedAvg * 10) / 10;
      }

      let passRate: number | null = null;
      if (
        req.body?.pass_rate !== undefined &&
        req.body?.pass_rate !== null &&
        String(req.body.pass_rate).trim() !== ''
      ) {
        const parsedPass = Number(req.body.pass_rate);
        if (Number.isNaN(parsedPass) || parsedPass < 0 || parsedPass > 100) {
          res.status(400).json({ error: 'Pass rate must be between 0 and 100%.' });
          return;
        }
        passRate = Math.round(parsedPass * 10) / 10;
      }

      if (!className || !subjectName || !reportTitle || summaryNotes.length < 5) {
        res.status(400).json({
          error: 'Class, subject, report title, and summary notes (at least 5 characters) are required.',
        });
        return;
      }

      const userRow = db
        .prepare('SELECT student_code, full_name FROM users WHERE id = ?')
        .get(req.auth!.uid) as { student_code: string; full_name: string } | undefined;

      const info = db
        .prepare(
          `INSERT INTO teacher_dos_reports (
            teacher_id, teacher_name, teacher_code, academic_year, academic_term,
            class_name, subject_name, report_title, report_type,
            students_assessed, average_score, pass_rate,
            summary_notes, challenges_recommendations, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')`
        )
        .run(
          req.auth!.uid,
          userRow?.full_name || req.auth!.name,
          userRow?.student_code || 'TCH',
          academicYear,
          academicTerm,
          className,
          subjectName,
          reportTitle,
          reportType,
          studentsAssessed,
          averageScore,
          passRate,
          summaryNotes,
          challengesRecommendations
        );

      const created = db
        .prepare('SELECT * FROM teacher_dos_reports WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ report: created });
    }
  );

  app.patch(
    '/api/teacher-reports/:id/review',
    requireAuth,
    requireRoles('dos', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid teacher report ID.' });
        return;
      }
      const existing = db.prepare('SELECT id FROM teacher_dos_reports WHERE id = ?').get(id);
      if (!existing) {
        res.status(404).json({ error: 'Teacher report not found.' });
        return;
      }

      const feedback = String(req.body?.dos_feedback ?? '').trim().slice(0, 500);
      db.prepare(
        `UPDATE teacher_dos_reports
         SET status = 'Reviewed by DOS',
             dos_feedback = ?,
             reviewed_by = ?,
             reviewed_at = ?
         WHERE id = ?`
      ).run(feedback, req.auth!.name, new Date().toISOString(), id);

      const updated = db.prepare('SELECT * FROM teacher_dos_reports WHERE id = ?').get(id);
      res.json({ report: updated });
    }
  );

  app.delete(
    '/api/teacher-reports/:id',
    requireAuth,
    requireRoles('teacher', 'dos', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid report ID.' });
        return;
      }
      const existing = db
        .prepare('SELECT id, teacher_id, status FROM teacher_dos_reports WHERE id = ?')
        .get(id) as { id: number; teacher_id: number; status: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (req.auth!.role === 'teacher') {
        if (existing.teacher_id !== req.auth!.uid) {
          res.status(403).json({ error: 'You can only remove your own reports.' });
          return;
        }
        if (existing.status === 'Reviewed by DOS') {
          res.status(400).json({ error: 'Reports already reviewed by the DOS cannot be deleted.' });
          return;
        }
      }
      db.prepare('DELETE FROM teacher_dos_reports WHERE id = ?').run(id);
      res.json({ deleted: true });
    }
  );

  app.get(
    '/api/dos-reports',
    requireAuth,
    requireRoles('dos', 'headteacher', 'admin'),
    (_req, res) => {
      const reports = db
        .prepare('SELECT * FROM dos_headteacher_reports ORDER BY created_at DESC, id DESC')
        .all();

      const studySettings = getStudySettings();
      const teacherRepAgg = db
        .prepare(
          `SELECT COUNT(*) as total,
                  COALESCE(SUM(CASE WHEN status = 'Reviewed by DOS' THEN 1 ELSE 0 END), 0) as reviewed
           FROM teacher_dos_reports`
        )
        .get() as { total: number; reviewed: number };

      const resultAgg = db
        .prepare(
          `SELECT COUNT(DISTINCT student_id) as studentsAssessed,
                  ROUND(AVG((score * 100.0) / total_marks), 1) as schoolAverage,
                  ROUND(SUM(CASE WHEN status = 'Pass' THEN 100.0 ELSE 0.0 END) / NULLIF(COUNT(*), 0), 1) as overallPassRate
           FROM results`
        )
        .get() as {
        studentsAssessed: number;
        schoolAverage: number | null;
        overallPassRate: number | null;
      };

      res.json({
        reports,
        liveMetrics: {
          academicYear: studySettings.academic_year,
          currentTerm: studySettings.current_term,
          teacherReportsCount: teacherRepAgg?.total ?? 0,
          reviewedTeacherReportsCount: teacherRepAgg?.reviewed ?? 0,
          studentsAssessed: resultAgg?.studentsAssessed ?? 0,
          schoolAverage: resultAgg?.schoolAverage ?? null,
          overallPassRate: resultAgg?.overallPassRate ?? null,
        },
      });
    }
  );

  app.post(
    '/api/dos-reports',
    requireAuth,
    requireRoles('dos', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const studySettings = getStudySettings();
      const academicYear =
        String(req.body?.academic_year ?? studySettings.academic_year ?? '2026').trim().slice(0, 20) ||
        '2026';
      const academicTerm =
        String(req.body?.academic_term ?? studySettings.current_term ?? 'Term 1').trim().slice(0, 40) ||
        'Term 1';
      const reportTitle = String(req.body?.report_title ?? '').trim().slice(0, 140);
      const reportCategory =
        String(req.body?.report_category ?? 'Term Study & Academic Report').trim().slice(0, 80) ||
        'Term Study & Academic Report';
      const executiveSummary = String(req.body?.executive_summary ?? '').trim().slice(0, 2000);
      const keyFindings = String(req.body?.key_findings ?? '').trim().slice(0, 1500);
      const recommendations = String(req.body?.recommendations ?? '').trim().slice(0, 1500);
      const totalTeacherReports = Math.max(0, Math.round(Number(req.body?.total_teacher_reports) || 0));

      let schoolAverage: number | null = null;
      if (
        req.body?.school_average !== undefined &&
        req.body?.school_average !== null &&
        String(req.body.school_average).trim() !== ''
      ) {
        const parsedAvg = Number(req.body.school_average);
        if (Number.isNaN(parsedAvg) || parsedAvg < 0 || parsedAvg > 100) {
          res.status(400).json({ error: 'School average must be between 0 and 100%.' });
          return;
        }
        schoolAverage = Math.round(parsedAvg * 10) / 10;
      }

      let overallPassRate: number | null = null;
      if (
        req.body?.overall_pass_rate !== undefined &&
        req.body?.overall_pass_rate !== null &&
        String(req.body.overall_pass_rate).trim() !== ''
      ) {
        const parsedPass = Number(req.body.overall_pass_rate);
        if (Number.isNaN(parsedPass) || parsedPass < 0 || parsedPass > 100) {
          res.status(400).json({ error: 'Overall pass rate must be between 0 and 100%.' });
          return;
        }
        overallPassRate = Math.round(parsedPass * 10) / 10;
      }

      if (!reportTitle || executiveSummary.length < 5) {
        res.status(400).json({
          error: 'Report title and executive summary (at least 5 characters) are required.',
        });
        return;
      }

      const userRow = db
        .prepare('SELECT student_code, full_name FROM users WHERE id = ?')
        .get(req.auth!.uid) as { student_code: string; full_name: string } | undefined;

      const info = db
        .prepare(
          `INSERT INTO dos_headteacher_reports (
            dos_id, dos_name, dos_code, academic_year, academic_term,
            report_title, report_category, total_teacher_reports,
            school_average, overall_pass_rate, executive_summary,
            key_findings, recommendations, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')`
        )
        .run(
          req.auth!.uid,
          userRow?.full_name || req.auth!.name,
          userRow?.student_code || 'DOS',
          academicYear,
          academicTerm,
          reportTitle,
          reportCategory,
          totalTeacherReports,
          schoolAverage,
          overallPassRate,
          executiveSummary,
          keyFindings,
          recommendations
        );

      const created = db
        .prepare('SELECT * FROM dos_headteacher_reports WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ report: created });
    }
  );

  app.patch(
    '/api/dos-reports/:id/acknowledge',
    requireAuth,
    requireRoles('headteacher', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid DOS report ID.' });
        return;
      }
      const existing = db.prepare('SELECT id FROM dos_headteacher_reports WHERE id = ?').get(id);
      if (!existing) {
        res.status(404).json({ error: 'DOS report not found.' });
        return;
      }

      const remarks = String(req.body?.headteacher_remarks ?? '').trim().slice(0, 600);
      db.prepare(
        `UPDATE dos_headteacher_reports
         SET status = 'Acknowledged',
             headteacher_remarks = ?,
             acknowledged_by = ?,
             acknowledged_at = ?
         WHERE id = ?`
      ).run(remarks, req.auth!.name, new Date().toISOString(), id);

      const updated = db.prepare('SELECT * FROM dos_headteacher_reports WHERE id = ?').get(id);
      res.json({ report: updated });
    }
  );

  app.delete(
    '/api/dos-reports/:id',
    requireAuth,
    requireRoles('dos', 'admin'),
    (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid report ID.' });
        return;
      }
      db.prepare('DELETE FROM dos_headteacher_reports WHERE id = ?').run(id);
      res.json({ deleted: true });
    }
  );

  // ===================== ADMIN DATABASE BACKUP =====================
  app.get('/api/admin/backups', requireAuth, requireRoles('admin'), (_req, res) => {
    const tables = [
      'users',
      'subjects',
      'notes',
      'quizzes',
      'exams',
      'results',
      'teacher_attendance',
      'student_attendance',
      'timetables',
      'headteacher_handover_logs',
      'student_promotion_logs',
      'teacher_dos_reports',
      'dos_headteacher_reports',
      'financial_records',
    ];
    const tableStats = tables.map((table) => {
      const row = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as { count: number };
      return { table, count: row.count };
    });

    const logs = db.prepare('SELECT * FROM backup_logs ORDER BY created_at DESC, id DESC LIMIT 20').all();
    res.json({ tableStats, logs });
  });

  app.post('/api/admin/backup', requireAuth, requireRoles('admin'), (req: AuthenticatedRequest, res) => {
    const format = String(req.body?.format ?? 'json').toLowerCase() === 'sql' ? 'sql' : 'json';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `school_management_backup_${timestamp}.${format}`;

    // Export sanitized records (never expose password_hash in downloaded backup files)
    const users = db
      .prepare(
        `SELECT id, student_code, full_name, email, phone, role, class_name,
                academic_year, entry_marks, admission_status, admission_letter_code,
                approved_by, approved_at, admission_remarks, dob, gender, created_at
         FROM users`
      )
      .all() as Record<string, unknown>[];
    const subjects = db.prepare('SELECT * FROM subjects').all() as Record<string, unknown>[];
    const notes = db.prepare('SELECT * FROM notes').all() as Record<string, unknown>[];
    const quizzes = db.prepare('SELECT * FROM quizzes').all() as Record<string, unknown>[];
    const exams = db.prepare('SELECT * FROM exams').all() as Record<string, unknown>[];
    const results = db.prepare('SELECT * FROM results').all() as Record<string, unknown>[];
    const teacher_attendance = db.prepare('SELECT * FROM teacher_attendance').all() as Record<string, unknown>[];
    const student_attendance = db.prepare('SELECT * FROM student_attendance').all() as Record<string, unknown>[];
    const timetables = db.prepare('SELECT * FROM timetables').all() as Record<string, unknown>[];
    const headteacher_handover_logs = db
      .prepare('SELECT * FROM headteacher_handover_logs')
      .all() as Record<string, unknown>[];
    const student_promotion_logs = db
      .prepare('SELECT * FROM student_promotion_logs')
      .all() as Record<string, unknown>[];
    const teacher_dos_reports = db
      .prepare('SELECT * FROM teacher_dos_reports')
      .all() as Record<string, unknown>[];
    const dos_headteacher_reports = db
      .prepare('SELECT * FROM dos_headteacher_reports')
      .all() as Record<string, unknown>[];
    const financial_records = db.prepare('SELECT * FROM financial_records').all() as Record<string, unknown>[];

    const datasets: Record<string, Record<string, unknown>[]> = {
      users,
      subjects,
      notes,
      quizzes,
      exams,
      results,
      teacher_attendance,
      student_attendance,
      timetables,
      headteacher_handover_logs,
      student_promotion_logs,
      teacher_dos_reports,
      dos_headteacher_reports,
      financial_records,
    };

    const totalRecords = Object.values(datasets).reduce((sum, list) => sum + list.length, 0);

    db.prepare(
      `INSERT INTO backup_logs (filename, format, total_records, created_by)
       VALUES (?, ?, ?, ?)`
    ).run(filename, format.toUpperCase(), totalRecords, req.auth!.name);

    if (format === 'sql') {
      const lines: string[] = [
        `-- School Management System SQL Backup`,
        `-- Generated at: ${new Date().toISOString()}`,
        `-- Total records: ${totalRecords}`,
        '',
      ];
      for (const [tableName, rows] of Object.entries(datasets)) {
        lines.push(`-- Table: ${tableName} (${rows.length} rows)`);
        for (const row of rows) {
          const cols = Object.keys(row);
          const vals = cols.map((c) => sqlLiteral(row[c]));
          lines.push(`INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${vals.join(', ')});`);
        }
        lines.push('');
      }
      res.json({ filename, format: 'sql', totalRecords, content: lines.join('\n') });
      return;
    }

    const jsonPayload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        exportedBy: req.auth!.name,
        totalRecords,
        tables: datasets,
      },
      null,
      2
    );
    res.json({ filename, format: 'json', totalRecords, content: jsonPayload });
  });

  // Health check endpoint for fast readiness probes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  let port = Number(process.env.PORT);
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port' && args[i + 1]) {
      port = Number(args[i + 1]);
      break;
    }
    if (args[i].startsWith('--port=')) {
      port = Number(args[i].slice('--port='.length));
      break;
    }
  }
  const PORT = Number.isInteger(port) && port > 0 ? port : 3000;

  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;

  // Vite dev middleware in development, or prebuilt static files in production
  const hasCliPort = process.argv.some((arg) => arg === '--port' || arg.startsWith('--port='));
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' &&
      !hasCliPort &&
      fs.existsSync(path.resolve(__dirname, 'dist', 'index.html')));

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: hmrDisabled ? false : undefined,
        hmr: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Error handler for API multer / JSON parsing and unexpected middleware errors
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (req.path.startsWith('/api')) {
      res.status(400).json({ error: err.message || 'Invalid request.' });
      return;
    }
    res.status(500).type('text/plain').send('Internal Server Error');
  });

  httpServer.keepAliveTimeout = 5000;

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceExit = setTimeout(() => process.exit(0), 500);
    forceExit.unref();
    httpServer.close(() => {
      const finalize = () => {
        try {
          db.close();
        } catch {
          // Ignore if database is already closed
        }
        process.exit(0);
      };
      if (viteServer) {
        viteServer.close().finally(finalize);
      } else {
        finalize();
      }
    });
    httpServer.closeAllConnections?.();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  const tryListen = (useIpv6DualStack: boolean): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        httpServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        resolve();
      };
      httpServer.once('error', onError);
      if (useIpv6DualStack) {
        httpServer.listen({ port: PORT, host: '::', ipv6Only: false }, onListening);
      } else {
        httpServer.listen(PORT, '0.0.0.0', onListening);
      }
    });

  let useDualStack = true;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      await tryListen(useDualStack);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (useDualStack && (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT' || code === 'EINVAL')) {
        useDualStack = false;
        continue;
      }
      if (code === 'EADDRINUSE' && attempt < 11) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      throw err;
    }
  }

  console.log(`Server running on http://localhost:${PORT}`);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

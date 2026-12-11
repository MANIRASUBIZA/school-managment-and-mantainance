import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import type { QuizQuestion, User, UserRole } from './src/types.ts';
import {
  computeDivision,
  computeGradeAndStatus,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
} from './server/auth.ts';
import { db, generateNextCode, initializeDatabase, UPLOADS_DIR } from './server/db.ts';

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

function sanitizeUserRow(row: Record<string, unknown>): User {
  return {
    id: Number(row.id),
    student_code: String(row.student_code),
    full_name: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: row.role as UserRole,
    class_name: String(row.class_name),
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

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Public summary & bootstrap status (no private data exposed)
  app.get('/api/public/summary', (_req, res) => {
    const counts = {
      students: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student'").get() as { c: number }).c,
      teachers: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'teacher'").get() as { c: number }).c,
      subjects: (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c,
      notes: (db.prepare('SELECT COUNT(*) as c FROM notes').get() as { c: number }).c,
      quizzes: (db.prepare('SELECT COUNT(*) as c FROM quizzes').get() as { c: number }).c,
      exams: (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c,
    };

    const envConfigured = isEnvAdminConfigured();
    const claimed = isAdminClaimed();

    res.json({
      counts,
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

    const allowedSelfRoles: UserRole[] = ['student', 'teacher', 'headteacher'];
    if (!allowedSelfRoles.includes(requestedRole as UserRole)) {
      res.status(400).json({
        error: 'Please select Student, Teacher, or Headteacher.',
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

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const code = generateNextCode(role);
    const hash = hashPassword(password);
    try {
      const info = db
        .prepare(
          `INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name, dob, gender)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(code, fullName, email, phoneRaw || null, hash, role, className, dob, gender);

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
  app.get('/api/directory', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, student_code, full_name, email, phone, role, class_name, dob, gender, created_at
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

  app.post('/api/subjects', requireAuth, requireRoles('admin', 'headteacher'), (req, res) => {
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

  app.put('/api/subjects/:id', requireAuth, requireRoles('admin', 'headteacher'), (req, res) => {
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

  app.delete('/api/subjects/:id', requireAuth, requireRoles('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid subject ID.' });
      return;
    }
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== NOTES =====================
  app.get('/api/notes', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM notes ORDER BY created_at DESC, id DESC').all();
    res.json({ notes: rows });
  });

  app.post(
    '/api/notes',
    requireAuth,
    requireRoles('teacher', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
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

  app.get('/api/notes/:id/download', requireAuth, (req, res) => {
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

  app.delete('/api/notes/:id', requireAuth, requireRoles('teacher', 'admin'), (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM notes WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // ===================== QUIZZES =====================
  app.get('/api/quizzes', requireAuth, (_req, res) => {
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
    requireRoles('teacher', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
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

  app.post('/api/quizzes/:id/submit', requireAuth, (req: AuthenticatedRequest, res) => {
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
    const { grade, status, percentage } = computeGradeAndStatus(score, totalMarks);

    const info = db
      .prepare(
        `INSERT INTO results (student_id, subject_id, subject_name, assessment_title, assessment_type, total_marks, score, grade, status, recorded_by)
         VALUES (?, ?, ?, ?, 'Quiz', ?, ?, ?, ?, ?)`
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

  app.get('/api/quizzes/:id/download', requireAuth, (req, res) => {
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

  // ===================== EXAMS =====================
  app.get('/api/exams', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM exams ORDER BY exam_date ASC, id DESC').all();
    res.json({ exams: rows });
  });

  app.post(
    '/api/exams',
    requireAuth,
    requireRoles('teacher', 'admin', 'headteacher'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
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

  app.get('/api/exams/:id/download', requireAuth, (req, res) => {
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

  // ===================== RESULTS =====================
  app.get('/api/results', requireAuth, (req: AuthenticatedRequest, res) => {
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

  app.post('/api/results', requireAuth, requireRoles('teacher', 'admin', 'headteacher'), (req: AuthenticatedRequest, res) => {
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

    const { grade, status } = computeGradeAndStatus(score, totalMarks);

    const info = db
      .prepare(
        `INSERT INTO results (student_id, subject_id, subject_name, assessment_title, assessment_type, total_marks, score, grade, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(studentId, subjectId, subjectName, assessmentTitle, assessmentType, totalMarks, score, grade, status, req.auth!.uid);

    const created = db
      .prepare(
        `SELECT r.*, u.full_name as student_name, u.student_code, u.class_name
         FROM results r JOIN users u ON u.id = r.student_id
         WHERE r.id = ?`
      )
      .get(Number(info.lastInsertRowid));
    res.status(201).json({ result: created });
  });

  // ===================== ADMIN USER MANAGEMENT =====================
  app.get('/api/admin/users', requireAuth, requireRoles('admin', 'headteacher'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, student_code, full_name, email, phone, role, class_name, dob, gender, created_at
         FROM users ORDER BY id DESC`
      )
      .all() as Record<string, unknown>[];
    res.json({ users: rows.map(sanitizeUserRow) });
  });

  app.post('/api/admin/users', requireAuth, requireRoles('admin'), (req, res) => {
    const fullName = String(req.body?.full_name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phoneRaw = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role = String(req.body?.role ?? 'student').toLowerCase() as UserRole;
    const className = String(req.body?.class_name ?? 'Senior 5').trim() || 'Senior 5';

    if (!['student', 'teacher', 'headteacher', 'admin'].includes(role)) {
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
    try {
      const info = db
        .prepare(
          `INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(code, fullName, email, phoneRaw || null, hash, role, className);

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      res.status(201).json({ user: sanitizeUserRow(created) });
    } catch {
      res.status(409).json({ error: 'Unable to create user due to an existing email or unique role limit.' });
    }
  });

  app.put('/api/admin/users/:id', requireAuth, requireRoles('admin'), (req, res) => {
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
    if (!['student', 'teacher', 'headteacher', 'admin'].includes(role)) {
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

    try {
      db.prepare(
        `UPDATE users SET full_name = ?, email = ?, phone = ?, role = ?, class_name = ? WHERE id = ?`
      ).run(fullName, email, phoneRaw || null, role, className, id);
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

  app.post('/api/reports/attendance', requireAuth, requireRoles('headteacher', 'admin'), (req, res) => {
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
      .prepare('SELECT id, student_code, full_name, email, phone, role, class_name, dob, gender, created_at FROM users')
      .all() as Record<string, unknown>[];
    const subjects = db.prepare('SELECT * FROM subjects').all() as Record<string, unknown>[];
    const notes = db.prepare('SELECT * FROM notes').all() as Record<string, unknown>[];
    const quizzes = db.prepare('SELECT * FROM quizzes').all() as Record<string, unknown>[];
    const exams = db.prepare('SELECT * FROM exams').all() as Record<string, unknown>[];
    const results = db.prepare('SELECT * FROM results').all() as Record<string, unknown>[];
    const teacher_attendance = db.prepare('SELECT * FROM teacher_attendance').all() as Record<string, unknown>[];
    const financial_records = db.prepare('SELECT * FROM financial_records').all() as Record<string, unknown>[];

    const datasets: Record<string, Record<string, unknown>[]> = {
      users,
      subjects,
      notes,
      quizzes,
      exams,
      results,
      teacher_attendance,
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

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const DB_PATH = path.resolve(DATA_DIR, 'school.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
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
  seedInitialSchoolData();
}

function migrateDatabase(): void {
  // Ensure phone column exists on existing databases
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === 'phone')) {
    db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  }

  // Drop deprecated messaging table if present
  db.exec('DROP TABLE IF EXISTS messages');

  const migratedV2 = db
    .prepare("SELECT value FROM app_settings WHERE key = 'migrated_v2_school_management'")
    .get() as { value: string } | undefined;

  if (!migratedV2) {
    const tx = db.transaction(() => {
      // Remove unclaimed seeded headteacher placeholder so the first real headteacher can register
      db.prepare("DELETE FROM users WHERE role = 'headteacher' AND password_hash = 'LOCKED_PROFILE'").run();

      // Backfill phone numbers for seeded locked teacher profiles
      const teacherPhones: Record<string, string> = {
        TCH001: '+250 788 100 201',
        TCH002: '+250 788 100 202',
        TCH003: '+250 788 100 203',
        TCH004: '+250 788 100 204',
      };
      const updatePhone = db.prepare(
        "UPDATE users SET phone = ? WHERE student_code = ? AND (phone IS NULL OR phone = '')"
      );
      for (const [code, phone] of Object.entries(teacherPhones)) {
        updatePhone.run(phone, code);
      }

      db.prepare("DELETE FROM app_settings WHERE key != 'seeded_v1'").run();
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('migrated_v2_school_management', 'true')"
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

function seedInitialSchoolData(): void {
  const alreadySeeded = db
    .prepare("SELECT value FROM app_settings WHERE key = 'seeded_v1'")
    .get() as { value: string } | undefined;

  if (alreadySeeded) return;

  const insertUser = db.prepare(`
    INSERT INTO users (student_code, full_name, email, phone, password_hash, role, class_name, dob, gender)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Directory profiles use 'LOCKED_PROFILE' so no hardcoded password can be guessed.
  // Admin and Headteacher slots are intentionally left open so one real person can sign up for each.
  const tx = db.transaction(() => {
    const johnId = Number(
      insertUser.run(
        'STD001',
        'John Doe',
        'john.doe@school.edu',
        null,
        'LOCKED_PROFILE',
        'student',
        'Senior 5',
        '2008-04-12',
        'male'
      ).lastInsertRowid
    );
    const graceId = Number(
      insertUser.run(
        'STD002',
        'Grace Uwimana',
        'grace.uwimana@school.edu',
        null,
        'LOCKED_PROFILE',
        'student',
        'Senior 5',
        '2008-09-21',
        'female'
      ).lastInsertRowid
    );
    const davidId = Number(
      insertUser.run(
        'STD003',
        'David Niyonzima',
        'david.niyonzima@school.edu',
        null,
        'LOCKED_PROFILE',
        'student',
        'Senior 5',
        '2008-01-30',
        'male'
      ).lastInsertRowid
    );
    const aliceId = Number(
      insertUser.run(
        'STD004',
        'Alice Mukamana',
        'alice.mukamana@school.edu',
        null,
        'LOCKED_PROFILE',
        'student',
        'Senior 6',
        '2007-06-18',
        'female'
      ).lastInsertRowid
    );

    const mathTeacherId = Number(
      insertUser.run(
        'TCH001',
        'Dr. Samuel Habimana',
        'samuel.habimana@school.edu',
        '+250 788 100 201',
        'LOCKED_PROFILE',
        'teacher',
        'Mathematics Dept',
        '1984-03-11',
        'male'
      ).lastInsertRowid
    );
    const physTeacherId = Number(
      insertUser.run(
        'TCH002',
        'Prof. Beatrice Ingabire',
        'beatrice.ingabire@school.edu',
        '+250 788 100 202',
        'LOCKED_PROFILE',
        'teacher',
        'Physics Dept',
        '1986-08-05',
        'female'
      ).lastInsertRowid
    );
    const entTeacherId = Number(
      insertUser.run(
        'TCH003',
        'Mr. Jean Paul Mugisha',
        'jeanpaul.mugisha@school.edu',
        '+250 788 100 203',
        'LOCKED_PROFILE',
        'teacher',
        'Business Dept',
        '1989-11-14',
        'male'
      ).lastInsertRowid
    );
    const csTeacherId = Number(
      insertUser.run(
        'TCH004',
        'Ms. Claire Uwase',
        'claire.uwase@school.edu',
        '+250 788 100 204',
        'LOCKED_PROFILE',
        'teacher',
        'ICT Dept',
        '1991-02-27',
        'female'
      ).lastInsertRowid
    );

    const insertSubject = db.prepare(`
      INSERT INTO subjects (code, name, department, class_name, teacher_id)
      VALUES (?, ?, ?, ?, ?)
    `);

    const mathSubId = Number(
      insertSubject.run('MTH-501', 'Mathematics', 'Sciences', 'Senior 5', mathTeacherId)
        .lastInsertRowid
    );
    const physSubId = Number(
      insertSubject.run('PHY-502', 'Physics', 'Sciences', 'Senior 5', physTeacherId)
        .lastInsertRowid
    );
    const entSubId = Number(
      insertSubject.run(
        'ENT-503',
        'Entrepreneurship',
        'Business & Commerce',
        'Senior 5',
        entTeacherId
      ).lastInsertRowid
    );
    const csSubId = Number(
      insertSubject.run(
        'CSC-504',
        'Computer Science',
        'Technology & ICT',
        'Senior 5',
        csTeacherId
      ).lastInsertRowid
    );

    const insertNote = db.prepare(`
      INSERT INTO notes (title, subject_id, subject_name, class_name, topic, content, file_name, uploaded_by, uploader_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertNote.run(
      'Mathematics Notes',
      mathSubId,
      'Mathematics',
      'Senior 5',
      'Algebra and Functions',
      `Senior 5 Mathematics — Unit 1: Algebra and Functions\n\n1. Domain and Range\nEvery function f(x) maps elements from a domain D into a codomain R. Verify denominators are non-zero and expressions under even radicals are non-negative.\n\n2. Quadratic Functions\nStandard form: f(x) = ax^2 + bx + c.\nVertex: h = -b / (2a), k = f(h).\nDiscriminant: Δ = b^2 - 4ac determines real vs complex roots.\n\n3. Composite and Inverse Functions\n(f ∘ g)(x) = f(g(x)). A function has an inverse f^-1 if and only if it is bijective (one-to-one and onto).\n\nPractice Set:\n- Find the domain of f(x) = sqrt(2x - 6) / (x - 5).\n- Determine the inverse of g(x) = (3x + 2) / (x - 1).`,
      'mathematics_algebra_functions.txt',
      mathTeacherId,
      'Dr. Samuel Habimana'
    );

    insertNote.run(
      'Physics Notes',
      physSubId,
      'Physics',
      'Senior 5',
      'Electricity and Magnetism',
      `Senior 5 Physics — Unit 3: Electricity and Magnetism\n\n1. Ohm's Law & Circuit Analysis\nV = I × R, where V is potential difference (Volts), I is current (Amperes), and R is resistance (Ohms).\nSeries circuits: R_total = R1 + R2 + ... + Rn.\nParallel circuits: 1/R_total = 1/R1 + 1/R2 + ... + 1/Rn.\n\n2. Electrical Power\nP = V × I = I^2 × R = V^2 / R (measured in Watts).\n\n3. Magnetic Fields Around Conductors\nA current-carrying wire produces concentric magnetic field lines determined by the right-hand grip rule. Force on a moving charge: F = qvB sin(θ).`,
      'physics_electricity_magnetism.txt',
      physTeacherId,
      'Prof. Beatrice Ingabire'
    );

    insertNote.run(
      'Entrepreneurship Notes',
      entSubId,
      'Entrepreneurship',
      'Senior 5',
      'Business Planning',
      `Senior 5 Entrepreneurship — Unit 2: Business Planning\n\n1. Purpose of a Business Plan\nA structured roadmap detailing value proposition, target customer segments, operational workflow, marketing strategy, and financial projections.\n\n2. Core Sections\n- Executive Summary\n- Market Analysis & Competitor Matrix\n- Operations & Production Plan\n- Cash Flow Statement & Break-Even Analysis\n\n3. Break-Even Formula\nBreak-Even Units = Fixed Costs / (Selling Price per Unit - Variable Cost per Unit).`,
      'entrepreneurship_business_planning.txt',
      entTeacherId,
      'Mr. Jean Paul Mugisha'
    );

    insertNote.run(
      'Computer Science Notes',
      csSubId,
      'Computer Science',
      'Senior 5',
      'HTML and Web Development',
      `Senior 5 Computer Science — Unit 4: HTML, CSS & Web Systems\n\n1. Semantic HTML5 Structure\nUse <header>, <nav>, <main>, <section>, <article>, and <footer> for accessible document structure. Always close tags properly and avoid spaces in element IDs.\n\n2. Forms & Validation\nValidate input attributes (type="email", required, minLength) on both client and server sides.\n\n3. Client-Server Architecture\nBrowsers send structured HTTP requests (GET, POST, PUT, DELETE) to backend APIs backed by relational databases using parameterized SQL queries.`,
      'computer_science_web_dev.txt',
      csTeacherId,
      'Ms. Claire Uwase'
    );

    const insertQuiz = db.prepare(`
      INSERT INTO quizzes (title, subject_id, subject_name, class_name, topic, total_marks, questions_json, file_name, uploaded_by, uploader_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertQuiz.run(
      'Mathematics Quiz',
      mathSubId,
      'Mathematics',
      'Senior 5',
      'Algebra',
      100,
      JSON.stringify([
        {
          question: 'What is the discriminant Δ of the quadratic equation 2x² - 4x + 2 = 0?',
          options: ['0', '8', '16', '-8'],
          correctIndex: 0,
        },
        {
          question: 'If f(x) = 3x - 5, what is f(4)?',
          options: ['7', '12', '17', '2'],
          correctIndex: 0,
        },
        {
          question: 'Which value is excluded from the domain of g(x) = 1 / (x - 3)?',
          options: ['x = 0', 'x = 3', 'x = -3', 'x = 1'],
          correctIndex: 1,
        },
        {
          question: 'What is the vertex x-coordinate of y = x² - 6x + 5?',
          options: ['-3', '3', '6', '5'],
          correctIndex: 1,
        },
      ]),
      'mathematics_quiz.txt',
      mathTeacherId,
      'Dr. Samuel Habimana'
    );

    insertQuiz.run(
      'Physics Quiz',
      physSubId,
      'Physics',
      'Senior 5',
      'Electricity',
      100,
      JSON.stringify([
        {
          question: 'According to Ohm’s Law, what is the current when 12V is applied across a 4Ω resistor?',
          options: ['3 A', '48 A', '0.33 A', '8 A'],
          correctIndex: 0,
        },
        {
          question: 'What is the equivalent resistance of two 6Ω resistors connected in parallel?',
          options: ['12 Ω', '3 Ω', '6 Ω', '1.5 Ω'],
          correctIndex: 1,
        },
        {
          question: 'Which SI unit is used to measure electrical power?',
          options: ['Joule', 'Volt', 'Watt', 'Coulomb'],
          correctIndex: 2,
        },
        {
          question: 'In a series circuit, which electrical quantity stays identical through every component?',
          options: ['Voltage', 'Current', 'Resistance', 'Power'],
          correctIndex: 1,
        },
      ]),
      'physics_quiz.txt',
      physTeacherId,
      'Prof. Beatrice Ingabire'
    );

    insertQuiz.run(
      'Entrepreneurship Quiz',
      entSubId,
      'Entrepreneurship',
      'Senior 5',
      'Business Planning',
      100,
      JSON.stringify([
        {
          question: 'Which section of a business plan summarizes the entire venture in 1–2 pages?',
          options: ['Appendix', 'Executive Summary', 'Balance Sheet', 'Supplier List'],
          correctIndex: 1,
        },
        {
          question: 'At the break-even point, total revenue equals:',
          options: ['Fixed costs only', 'Variable costs only', 'Total costs', 'Net profit'],
          correctIndex: 2,
        },
        {
          question: 'Which of the following is a variable cost for a bakery?',
          options: ['Monthly shop rent', 'Flour and sugar per loaf', 'Business license fee', 'Oven depreciation'],
          correctIndex: 1,
        },
        {
          question: 'What does SWOT stand for in strategic planning?',
          options: [
            'Sales, Wealth, Output, Tax',
            'Strengths, Weaknesses, Opportunities, Threats',
            'Strategy, Workflow, Operations, Targets',
            'Supply, Warehousing, Orders, Transport',
          ],
          correctIndex: 1,
        },
      ]),
      'entrepreneurship_quiz.txt',
      entTeacherId,
      'Mr. Jean Paul Mugisha'
    );

    insertQuiz.run(
      'Computer Science Quiz',
      csSubId,
      'Computer Science',
      'Senior 5',
      'HTML & CSS',
      100,
      JSON.stringify([
        {
          question: 'Which HTML element is used for multi-line text input inside a form?',
          options: ['<input type="text">', '<textarea>', '<textbox>', '<multiline>'],
          correctIndex: 1,
        },
        {
          question: 'What is the correct JavaScript method to prevent a form from reloading the page?',
          options: ['e.stopForm()', 'e.preventDefault()', 'e.cancelSubmit()', 'e.halt()'],
          correctIndex: 1,
        },
        {
          question: 'Why should SQL queries use parameterized placeholders (?) instead of string concatenation?',
          options: [
            'To make HTML load faster',
            'To prevent SQL injection attacks',
            'To compress CSS files',
            'To disable foreign keys',
          ],
          correctIndex: 1,
        },
        {
          question: 'Which CSS property creates space inside an element’s border?',
          options: ['margin', 'padding', 'gap', 'outline'],
          correctIndex: 1,
        },
      ]),
      'computer_science_quiz.txt',
      csTeacherId,
      'Ms. Claire Uwase'
    );

    const insertExam = db.prepare(`
      INSERT INTO exams (title, subject_id, subject_name, class_name, exam_type, exam_date, duration_minutes, total_marks, instructions, file_name, uploaded_by, uploader_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertExam.run(
      'Mathematics Examination',
      mathSubId,
      'Mathematics',
      'Senior 5',
      'End of Term Exam',
      '2026-12-18',
      120,
      100,
      'Answer all 5 questions in Section A (40 marks) and choose 3 questions in Section B (60 marks). Show all algebraic steps clearly. Non-programmable calculators permitted.',
      'mathematics_exam.txt',
      mathTeacherId,
      'Dr. Samuel Habimana'
    );

    insertExam.run(
      'Physics Examination',
      physSubId,
      'Physics',
      'Senior 5',
      'Mid-Term Exam',
      '2026-12-20',
      90,
      100,
      'Attempt all questions on DC circuits, Kirchhoff’s Laws, and electromagnetism. Include SI units on every numerical answer.',
      'physics_exam.txt',
      physTeacherId,
      'Prof. Beatrice Ingabire'
    );

    insertExam.run(
      'Entrepreneurship Examination',
      entSubId,
      'Entrepreneurship',
      'Senior 5',
      'Continuous Assessment',
      '2026-12-22',
      90,
      100,
      'Prepare a concise feasibility analysis and 6-month cash flow projection based on the case study provided in the exam packet.',
      'entrepreneurship_exam.txt',
      entTeacherId,
      'Mr. Jean Paul Mugisha'
    );

    insertExam.run(
      'Computer Science Examination',
      csSubId,
      'Computer Science',
      'Senior 5',
      'Practical Test',
      '2026-12-23',
      120,
      100,
      'Build a semantic multi-section web page with form validation, responsive CSS grid layout, and normalized relational table schema design.',
      'computer_science_exam.txt',
      csTeacherId,
      'Ms. Claire Uwase'
    );

    const insertResult = db.prepare(`
      INSERT INTO results (student_id, subject_id, subject_name, assessment_title, assessment_type, total_marks, score, grade, status, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertResult.run(johnId, mathSubId, 'Mathematics', 'End of Term Exam', 'Exam', 100, 85, 'A', 'Pass', mathTeacherId);
    insertResult.run(johnId, physSubId, 'Physics', 'Mid-Term Exam', 'Exam', 100, 78, 'B', 'Pass', physTeacherId);
    insertResult.run(johnId, entSubId, 'Entrepreneurship', 'Continuous Assessment', 'Exam', 100, 92, 'A', 'Pass', entTeacherId);
    insertResult.run(johnId, csSubId, 'Computer Science', 'Practical Test', 'Exam', 100, 67, 'C', 'Pass', csTeacherId);

    insertResult.run(graceId, mathSubId, 'Mathematics', 'End of Term Exam', 'Exam', 100, 91, 'A', 'Pass', mathTeacherId);
    insertResult.run(graceId, physSubId, 'Physics', 'Mid-Term Exam', 'Exam', 100, 84, 'A', 'Pass', physTeacherId);
    insertResult.run(graceId, entSubId, 'Entrepreneurship', 'Continuous Assessment', 'Exam', 100, 88, 'A', 'Pass', entTeacherId);
    insertResult.run(graceId, csSubId, 'Computer Science', 'Practical Test', 'Exam', 100, 82, 'A', 'Pass', csTeacherId);

    insertResult.run(davidId, mathSubId, 'Mathematics', 'End of Term Exam', 'Exam', 100, 58, 'D', 'Pass', mathTeacherId);
    insertResult.run(davidId, physSubId, 'Physics', 'Mid-Term Exam', 'Exam', 100, 44, 'F', 'Fail', physTeacherId);
    insertResult.run(davidId, entSubId, 'Entrepreneurship', 'Continuous Assessment', 'Exam', 100, 71, 'B', 'Pass', entTeacherId);
    insertResult.run(davidId, csSubId, 'Computer Science', 'Practical Test', 'Exam', 100, 63, 'C', 'Pass', csTeacherId);

    insertResult.run(aliceId, mathSubId, 'Mathematics', 'End of Term Exam', 'Exam', 100, 79, 'B', 'Pass', mathTeacherId);
    insertResult.run(aliceId, physSubId, 'Physics', 'Mid-Term Exam', 'Exam', 100, 74, 'B', 'Pass', physTeacherId);
    insertResult.run(aliceId, entSubId, 'Entrepreneurship', 'Continuous Assessment', 'Exam', 100, 81, 'A', 'Pass', entTeacherId);
    insertResult.run(aliceId, csSubId, 'Computer Science', 'Practical Test', 'Exam', 100, 90, 'A', 'Pass', csTeacherId);

    const insertAttendance = db.prepare(`
      INSERT INTO teacher_attendance (teacher_id, date, status, classes_taught, notes)
      VALUES (?, ?, ?, ?, ?)
    `);

    const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
    dates.forEach((d, idx) => {
      insertAttendance.run(mathTeacherId, d, 'Present', 4, 'All Senior 5 & 6 sessions delivered');
      insertAttendance.run(physTeacherId, d, idx === 2 ? 'Late' : 'Present', 3, idx === 2 ? 'Lab equipment setup delay (10 min)' : 'Physics lab & lecture');
      insertAttendance.run(entTeacherId, d, 'Present', 3, 'Case study workshops');
      insertAttendance.run(csTeacherId, d, idx === 4 ? 'On Leave' : 'Present', idx === 4 ? 0 : 4, idx === 4 ? 'Approved ICT curriculum seminar' : 'Computer lab practicals');
    });

    const insertFinance = db.prepare(`
      INSERT INTO financial_records (date, category, description, record_type, amount, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertFinance.run('2026-12-01', 'Tuition Fees', 'Term 1 Senior 5 & 6 Tuition Collection', 'Income', 28400, null);
    insertFinance.run('2026-12-03', 'Government Grant', 'STEM Laboratory Modernization Grant', 'Income', 12000, null);
    insertFinance.run('2026-12-04', 'ICT Infrastructure', 'Computer Lab Network & Workstations Upgrade', 'Expense', 6400, null);
    insertFinance.run('2026-12-06', 'Faculty Payroll', 'Monthly Teaching Staff Salaries', 'Expense', 18200, null);
    insertFinance.run('2026-12-09', 'Library & Materials', 'Science Textbooks & Exam Printing Supplies', 'Expense', 2150, null);
    insertFinance.run('2026-12-10', 'Examination Fees', 'National Mock Exam Registration Fees', 'Income', 4600, null);

    db.prepare("INSERT INTO app_settings (key, value) VALUES ('seeded_v1', 'true')").run();
  });

  tx();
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

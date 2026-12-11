export type UserRole = 'student' | 'teacher' | 'headteacher' | 'admin';

export interface User {
  id: number;
  student_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  class_name: string;
  dob: string | null;
  gender: string | null;
  created_at: string;
}

export interface Subject {
  id: number;
  code: string;
  name: string;
  department: string;
  class_name: string;
  teacher_id: number | null;
  teacher_name?: string | null;
  created_at: string;
}

export interface NoteItem {
  id: number;
  title: string;
  subject_id: number | null;
  subject_name: string;
  class_name: string;
  topic: string;
  content: string;
  file_name: string | null;
  uploaded_by: number | null;
  uploader_name: string;
  created_at: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
}

export interface QuizItem {
  id: number;
  title: string;
  subject_id: number | null;
  subject_name: string;
  class_name: string;
  topic: string;
  total_marks: number;
  questions: QuizQuestion[];
  file_name: string | null;
  uploaded_by: number | null;
  uploader_name: string;
  created_at: string;
}

export interface ExamItem {
  id: number;
  title: string;
  subject_id: number | null;
  subject_name: string;
  class_name: string;
  exam_type: string;
  exam_date: string;
  duration_minutes: number;
  total_marks: number;
  instructions: string;
  file_name: string | null;
  uploaded_by: number | null;
  uploader_name: string;
  created_at: string;
}

export interface ResultItem {
  id: number;
  student_id: number;
  student_name?: string;
  student_code?: string;
  class_name?: string;
  subject_id: number | null;
  subject_name: string;
  assessment_title: string;
  assessment_type: 'Quiz' | 'Exam' | 'Assignment';
  total_marks: number;
  score: number;
  grade: string;
  status: 'Pass' | 'Fail';
  recorded_by: number | null;
  created_at: string;
}

export interface TeacherAttendanceItem {
  id: number;
  teacher_id: number;
  teacher_name: string;
  date: string;
  status: 'Present' | 'Late' | 'Absent' | 'On Leave';
  classes_taught: number;
  notes: string;
}

export interface FinancialRecord {
  id: number;
  date: string;
  category: string;
  description: string;
  record_type: 'Income' | 'Expense';
  amount: number;
}

export interface BackupLog {
  id: number;
  filename: string;
  format: string;
  total_records: number;
  created_by: string;
  created_at: string;
}

export interface PublicSummary {
  counts: {
    students: number;
    teachers: number;
    subjects: number;
    notes: number;
    quizzes: number;
    exams: number;
  };
  adminClaimRequired: boolean;
  adminExists: boolean;
  headteacherExists: boolean;
  envAdminPasscodeConfigured: boolean;
}

export interface ReportsOverview {
  studentPerformance: Array<{
    student_id: number;
    student_code: string;
    full_name: string;
    class_name: string;
    assessments: number;
    total_score: number;
    total_marks: number;
    percentage: number;
    division: string;
    status: 'Pass' | 'Fail';
  }>;
  subjectPerformance: Array<{
    subject_name: string;
    attempts: number;
    average_percentage: number;
    pass_rate: number;
  }>;
  teacherActivity: Array<{
    teacher_id: number;
    student_code: string;
    full_name: string;
    email: string;
    phone: string | null;
    subjects_count: number;
    notes_count: number;
    quizzes_count: number;
    exams_count: number;
    attendance_rate: number;
    classes_taught: number;
  }>;
  attendance: TeacherAttendanceItem[];
  examResults: ResultItem[];
  financials: {
    records: FinancialRecord[];
    totalIncome: number;
    totalExpense: number;
    netBalance: number;
  };
}

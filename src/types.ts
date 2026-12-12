export type UserRole = 'student' | 'teacher' | 'dos' | 'headteacher' | 'admin';

export type AdmissionStatus = 'Pending' | 'Approved' | 'Rejected';

export interface User {
  id: number;
  student_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  class_name: string;
  academic_year: string;
  entry_marks: number | null;
  admission_status: AdmissionStatus;
  admission_letter_code: string | null;
  approved_by: string | null;
  approved_at: string | null;
  admission_remarks: string | null;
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
  academic_term?: string;
  academic_year?: string;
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

export type StudentAttendanceStatus = 'Present' | 'Absent' | 'Late' | 'Excused';

export interface StudentAttendanceItem {
  id: number;
  student_id: number;
  student_code?: string;
  student_name?: string;
  subject_id: number | null;
  subject_name: string;
  class_name: string;
  date: string;
  status: StudentAttendanceStatus;
  remarks: string;
  recorded_by: number | null;
  recorder_name: string;
  created_at: string;
  updated_at: string;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday';

export interface TimetableEntry {
  id: number;
  teacher_id: number;
  teacher_name: string;
  teacher_code?: string;
  subject_id: number | null;
  subject_name: string;
  class_name: string;
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  room: string;
  academic_term: string;
  notes: string;
  status: 'Published' | 'Draft';
  created_by: number | null;
  creator_name: string;
  created_at: string;
  updated_at: string;
}

export type StudyMode =
  | 'Regular Classes'
  | 'Revision Week'
  | 'Examination Period'
  | 'Holiday / Suspended';

export interface StudySystemSettings {
  academic_year: string;
  current_term: string;
  study_mode: StudyMode;
  pass_mark_percent: number;
  daily_start_time: string;
  daily_end_time: string;
  period_duration_minutes: number;
  allow_note_uploads: boolean;
  allow_quiz_publishing: boolean;
  allow_exam_publishing: boolean;
  allow_online_quiz_submissions: boolean;
  dos_directive: string;
  updated_at: string;
  updated_by: string;
}

export interface HeadteacherHandoverLog {
  id: number;
  mode: string;
  previous_name: string;
  previous_email: string;
  new_name: string;
  new_email: string;
  reason: string;
  changed_by_name: string;
  changed_by_role: string;
  created_at: string;
}

export interface DosOverview {
  settings: StudySystemSettings;
  timetables: TimetableEntry[];
  subjects: Subject[];
  teachers: User[];
  studentsCount: number;
  notesCount: number;
  quizzesCount: number;
  examsCount: number;
  studentAttendanceSummary: {
    totalRecords: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
  };
  teacherDelivery: Array<{
    teacher_id: number;
    student_code: string;
    full_name: string;
    email: string;
    phone: string | null;
    subjects_count: number;
    timetable_periods: number;
    notes_count: number;
    quizzes_count: number;
    exams_count: number;
  }>;
  subjectPerformance: Array<{
    subject_name: string;
    attempts: number;
    average_percentage: number;
    pass_rate: number;
  }>;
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

export interface PromotionPolicy {
  academic_year: string;
  min_promotion_marks: number;
  min_entry_marks: number;
  class_thresholds: Record<string, number>;
  allow_student_annual_update: boolean;
  updated_at: string;
  updated_by: string;
}

export interface StudentPromotionLog {
  id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  from_year: string;
  to_year: string;
  from_class: string;
  to_class: string;
  entered_marks: number;
  database_marks: number | null;
  required_marks: number;
  outcome: 'Promoted' | 'Denied - Wrong Marks' | 'Denied - Below Threshold';
  reason: string;
  created_at: string;
}

export interface StudentAdmissionState {
  student: User;
  policy: PromotionPolicy;
  dbMarksSummary: {
    assessments: number;
    totalScore: number;
    totalMarks: number;
    percentage: number | null;
  };
  promotionLogs: StudentPromotionLog[];
}

export interface PublicSummary {
  counts: {
    students: number;
    teachers: number;
    dos: number;
    subjects: number;
    notes: number;
    quizzes: number;
    exams: number;
  };
  pendingAdmissions: number;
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

export interface TeacherDosReport {
  id: number;
  teacher_id: number;
  teacher_name: string;
  teacher_code: string;
  academic_year: string;
  academic_term: string;
  class_name: string;
  subject_name: string;
  report_title: string;
  report_type: string;
  students_assessed: number;
  average_score: number | null;
  pass_rate: number | null;
  summary_notes: string;
  challenges_recommendations: string;
  status: 'Submitted' | 'Reviewed by DOS';
  dos_feedback: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface DosHeadteacherReport {
  id: number;
  dos_id: number;
  dos_name: string;
  dos_code: string;
  academic_year: string;
  academic_term: string;
  report_title: string;
  report_category: string;
  total_teacher_reports: number;
  school_average: number | null;
  overall_pass_rate: number | null;
  executive_summary: string;
  key_findings: string;
  recommendations: string;
  status: 'Submitted' | 'Acknowledged';
  headteacher_remarks: string;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface PublicStudentReport {
  student: {
    student_code: string;
    full_name: string;
    class_name: string;
    academic_year: string;
    admission_status: AdmissionStatus;
  };
  termFilter: string;
  availableTerms: string[];
  studyContext: {
    academic_year: string;
    current_term: string;
    pass_mark_percent: number;
    required_promotion_marks: number;
  };
  summary: {
    assessments: number;
    totalScore: number;
    totalMarks: number;
    percentage: number;
    division: string;
    overallStatus: 'Pass' | 'Fail' | 'Pending';
    meetsPromotionThreshold: boolean;
  };
  results: ResultItem[];
}

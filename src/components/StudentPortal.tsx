import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileText,
  GraduationCap,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, toCsv, triggerTextDownload } from '../lib/api';
import type {
  DayOfWeek,
  ExamItem,
  NoteItem,
  QuizItem,
  ResultItem,
  StudentAdmissionState,
  StudentPromotionLog,
  StudySystemSettings,
  TimetableEntry,
  User,
} from '../types';

export type StudentSection =
  | 'overview'
  | 'notes'
  | 'quizzes'
  | 'exams'
  | 'results'
  | 'timetable'
  | 'admission';

interface StudentPortalProps {
  user: User;
  token: string;
  section: StudentSection;
  onChangeSection: (section: StudentSection) => void;
  directory: User[];
  onSessionRefresh?: (updatedUser: User, newToken: string) => void;
}

const SENIOR_CLASSES = [
  'Senior 1',
  'Senior 2',
  'Senior 3',
  'Senior 4',
  'Senior 5',
  'Senior 6',
];

const WEEKDAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function getNextSeniorClass(currentClass: string): string {
  const m = currentClass.trim().match(/^(?:senior|s)\s*([1-6])$/i);
  if (!m) return 'Senior 6';
  const num = Number(m[1]);
  if (num >= 6) return 'Senior 6';
  return `Senior ${num + 1}`;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  user,
  token,
  section,
  onChangeSection,
  directory,
  onSessionRefresh,
}) => {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [timetables, setTimetables] = useState<TimetableEntry[]>([]);
  const [studySettings, setStudySettings] = useState<StudySystemSettings | null>(null);
  const [admissionState, setAdmissionState] = useState<StudentAdmissionState | null>(null);
  const [timetableDayFilter, setTimetableDayFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');

  // Annual promotion form state (never prefill entered marks)
  const [annualTargetYear, setAnnualTargetYear] = useState('');
  const [annualTargetClass, setAnnualTargetClass] = useState('Senior 6');
  const [annualEnteredMarks, setAnnualEnteredMarks] = useState('');
  const [annualSubmitting, setAnnualSubmitting] = useState(false);
  const [annualError, setAnnualError] = useState<string | null>(null);
  const [annualFeedback, setAnnualFeedback] = useState<string | null>(null);

  // For non-student viewers (Admin/Teacher/Headteacher) inspecting results
  const studentList = useMemo(
    () => directory.filter((u) => u.role === 'student'),
    [directory]
  );
  const [selectedStudentId, setSelectedStudentId] = useState<number>(() => {
    if (user.role === 'student') return user.id;
    return studentList[0]?.id ?? user.id;
  });

  // Note viewer modal
  const [viewingNote, setViewingNote] = useState<NoteItem | null>(null);

  // Interactive Quiz runner modal
  const [activeQuiz, setActiveQuiz] = useState<QuizItem | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizOutcome, setQuizOutcome] = useState<{
    correctCount: number;
    totalQuestions: number;
    score: number;
    totalMarks: number;
    percentage: number;
    grade: string;
    status: string;
  } | null>(null);

  useEffect(() => {
    if (user.role !== 'student' && studentList.length > 0) {
      const exists = studentList.some((s) => s.id === selectedStudentId);
      if (!exists) setSelectedStudentId(studentList[0].id);
    }
  }, [user.role, studentList, selectedStudentId]);

  async function loadStudentData(targetStudentId: number) {
    setLoading(true);
    setError(null);
    try {
      const admissionUrl =
        user.role === 'student'
          ? '/api/student/admission'
          : `/api/student/admission?studentId=${targetStudentId}`;
      const [admissionRes, settingsRes] = await Promise.all([
        apiRequest<StudentAdmissionState>(admissionUrl, { token }),
        apiRequest<{ settings: StudySystemSettings }>('/api/study-settings', { token }),
      ]);
      setAdmissionState(admissionRes);
      setStudySettings(settingsRes.settings);

      const currentYearNum = Number(admissionRes.student.academic_year || '2026');
      const policyYear = admissionRes.policy.academic_year;
      setAnnualTargetYear((prev) => {
        if (prev) return prev;
        if (policyYear && policyYear !== admissionRes.student.academic_year) return policyYear;
        return Number.isInteger(currentYearNum) ? String(currentYearNum + 1) : '2027';
      });
      setAnnualTargetClass((prev) =>
        prev === 'Senior 6' && admissionRes.student.class_name !== 'Senior 5'
          ? getNextSeniorClass(admissionRes.student.class_name)
          : getNextSeniorClass(admissionRes.student.class_name)
      );

      if (user.role === 'student' && admissionRes.student.admission_status !== 'Approved') {
        setNotes([]);
        setQuizzes([]);
        setExams([]);
        setResults([]);
        setTimetables([]);
        return;
      }

      const resultsUrl =
        user.role === 'student' ? '/api/results' : `/api/results?studentId=${targetStudentId}`;
      const [notesRes, quizzesRes, examsRes, resultsRes, ttRes] = await Promise.all([
        apiRequest<{ notes: NoteItem[] }>('/api/notes', { token }),
        apiRequest<{ quizzes: QuizItem[] }>('/api/quizzes', { token }),
        apiRequest<{ exams: ExamItem[] }>('/api/exams', { token }),
        apiRequest<{ results: ResultItem[] }>(resultsUrl, { token }),
        apiRequest<{ timetables: TimetableEntry[] }>('/api/timetables', { token }),
      ]);
      setNotes(notesRes.notes);
      setQuizzes(quizzesRes.quizzes);
      setExams(examsRes.exams);
      setResults(resultsRes.results);
      setTimetables(ttRes.timetables);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portal data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStudentData(selectedStudentId);
  }, [token, selectedStudentId]);

  const subjects = useMemo(() => {
    const names = new Set<string>();
    notes.forEach((n) => names.add(n.subject_name));
    quizzes.forEach((q) => names.add(q.subject_name));
    exams.forEach((e) => names.add(e.subject_name));
    return ['all', ...Array.from(names).sort()];
  }, [notes, quizzes, exams]);

  const filteredNotes = useMemo(
    () =>
      notes.filter((n) => {
        const matchesSub = selectedSubject === 'all' || n.subject_name === selectedSubject;
        const q = searchQuery.trim().toLowerCase();
        const matchesQuery =
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.topic.toLowerCase().includes(q) ||
          n.subject_name.toLowerCase().includes(q);
        return matchesSub && matchesQuery;
      }),
    [notes, selectedSubject, searchQuery]
  );

  const filteredQuizzes = useMemo(
    () =>
      quizzes.filter((quiz) => {
        const matchesSub = selectedSubject === 'all' || quiz.subject_name === selectedSubject;
        const q = searchQuery.trim().toLowerCase();
        const matchesQuery =
          !q ||
          quiz.title.toLowerCase().includes(q) ||
          quiz.topic.toLowerCase().includes(q) ||
          quiz.subject_name.toLowerCase().includes(q);
        return matchesSub && matchesQuery;
      }),
    [quizzes, selectedSubject, searchQuery]
  );

  const filteredExams = useMemo(
    () =>
      exams.filter((exam) => {
        const matchesSub = selectedSubject === 'all' || exam.subject_name === selectedSubject;
        const q = searchQuery.trim().toLowerCase();
        const matchesQuery =
          !q ||
          exam.title.toLowerCase().includes(q) ||
          exam.exam_type.toLowerCase().includes(q) ||
          exam.subject_name.toLowerCase().includes(q);
        return matchesSub && matchesQuery;
      }),
    [exams, selectedSubject, searchQuery]
  );

  const performanceSummary = useMemo(() => {
    const totalScore = results.reduce((acc, r) => acc + r.score, 0);
    const totalMarks = results.reduce((acc, r) => acc + r.total_marks, 0);
    const percentage = totalMarks > 0 ? Math.round((totalScore / totalMarks) * 1000) / 10 : 0;
    let division = 'No Assessments Recorded';
    if (results.length > 0) {
      if (percentage >= 75) division = 'First Division';
      else if (percentage >= 60) division = 'Second Division';
      else if (percentage >= 50) division = 'Third Division';
      else division = 'Fail / Needs Retake';
    }
    return {
      totalScore,
      totalMarks,
      percentage,
      division,
      passed: results.length > 0 && percentage >= 50,
    };
  }, [results]);

  const viewedStudent = useMemo(() => {
    if (user.role === 'student') return admissionState?.student ?? user;
    return admissionState?.student ?? studentList.find((s) => s.id === selectedStudentId) ?? user;
  }, [user, admissionState, studentList, selectedStudentId]);

  const isPendingOrRejectedStudent =
    user.role === 'student' && viewedStudent.admission_status !== 'Approved';

  async function handleAnnualPromotionSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAnnualError(null);
    setAnnualFeedback(null);
    setAnnualSubmitting(true);
    try {
      const res = await apiRequest<{
        user: User;
        token: string;
        log: StudentPromotionLog;
        message: string;
      }>('/api/student/annual-update', {
        method: 'POST',
        token,
        body: {
          target_academic_year: annualTargetYear,
          target_class: annualTargetClass,
          entered_marks: Number(annualEnteredMarks),
        },
      });
      setAnnualFeedback(res.message);
      setAnnualEnteredMarks('');
      onSessionRefresh?.(res.user, res.token);
      await loadStudentData(res.user.id);
    } catch (err) {
      setAnnualError(err instanceof Error ? err.message : 'Annual promotion verification failed.');
      await loadStudentData(selectedStudentId);
    } finally {
      setAnnualSubmitting(false);
    }
  }

  function downloadAdmissionLetter() {
    const letterCode =
      viewedStudent.admission_letter_code ||
      `ADM-${viewedStudent.academic_year}-${viewedStudent.student_code}`;
    const issueDate = viewedStudent.approved_at
      ? viewedStudent.approved_at.slice(0, 10)
      : viewedStudent.created_at.slice(0, 10);
    const content = [
      'OFFICIAL STUDENT ADMISSION LETTER',
      '=================================',
      `Reference Code: ${letterCode}`,
      `Date Issued:    ${issueDate}`,
      '',
      `Student Name:   ${viewedStudent.full_name}`,
      `Student ID:     ${viewedStudent.student_code}`,
      `Email Address:  ${viewedStudent.email}`,
      `Admitted Class: ${viewedStudent.class_name}`,
      `Academic Year:  ${viewedStudent.academic_year}`,
      `Entry Marks:    ${viewedStudent.entry_marks !== null ? `${viewedStudent.entry_marks}%` : 'Verified'}`,
      `Confirmed By:   ${viewedStudent.approved_by || 'School Administration'}`,
      '',
      'Dear ' + viewedStudent.full_name + ',',
      '',
      `We are pleased to inform you that your registration to ${viewedStudent.class_name} for the ${viewedStudent.academic_year} academic year has been officially confirmed by School Administration.`,
      viewedStudent.admission_remarks ? `Remarks: ${viewedStudent.admission_remarks}` : '',
      '',
      'You now have full access to course notes, quizzes, examinations, results transcripts, and class timetables inside the School Management portal.',
      '',
      'Authorized by:',
      `${viewedStudent.approved_by || 'School Administration'}`,
      'Office of Admissions & Academic Registry',
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    triggerTextDownload(
      content,
      `${viewedStudent.student_code}_Admission_Letter.txt`,
      'text/plain;charset=utf-8'
    );
  }

  async function handleQuizSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeQuiz) return;
    setQuizSubmitting(true);
    try {
      const answersArray = activeQuiz.questions.map((_, idx) => quizAnswers[idx] ?? -1);
      const outcome = await apiRequest<{
        correctCount: number;
        totalQuestions: number;
        score: number;
        totalMarks: number;
        percentage: number;
        grade: string;
        status: string;
      }>(`/api/quizzes/${activeQuiz.id}/submit`, {
        method: 'POST',
        token,
        body: { answers: answersArray },
      });
      setQuizOutcome(outcome);
      await loadStudentData(selectedStudentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    } finally {
      setQuizSubmitting(false);
    }
  }

  function exportResultsCsv() {
    const csv = toCsv(
      ['Subject', 'Assessment', 'Type', 'Total Marks', 'Score', 'Grade', 'Status'],
      results.map((r) => [
        r.subject_name,
        r.assessment_title,
        r.assessment_type,
        r.total_marks,
        r.score,
        r.grade,
        r.status,
      ])
    );
    triggerTextDownload(csv, `${viewedStudent.student_code}_results.csv`, 'text/csv;charset=utf-8');
  }

  const visibleTimetable = useMemo(() => {
    const targetClass =
      user.role === 'student'
        ? user.class_name.trim().toLowerCase()
        : viewedStudent.class_name.trim().toLowerCase();
    return timetables.filter((item) => {
      if (item.status !== 'Published') return false;
      if (user.role !== 'student' && item.class_name.trim().toLowerCase() !== targetClass) {
        return false;
      }
      if (timetableDayFilter !== 'ALL' && item.day_of_week !== timetableDayFilter) return false;
      return true;
    });
  }, [timetables, user.role, user.class_name, viewedStudent.class_name, timetableDayFilter]);

  function exportClassTimetableCsv() {
    const csv = toCsv(
      ['Day', 'Start', 'End', 'Subject', 'Teacher', 'Class', 'Room', 'Term'],
      visibleTimetable.map((item) => [
        item.day_of_week,
        item.start_time,
        item.end_time,
        item.subject_name,
        item.teacher_name,
        item.class_name,
        item.room,
        item.academic_term,
      ])
    );
    triggerTextDownload(
      csv,
      `${viewedStudent.class_name.replace(/\s+/g, '_')}_timetable.csv`,
      'text/csv;charset=utf-8'
    );
  }

  return (
    <div className="space-y-6">
      {/* Section Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['overview', 'Dashboard'],
              ['admission', 'Admission & Renewal'],
              ['notes', 'Notes'],
              ['quizzes', 'Quizzes'],
              ['exams', 'Exams'],
              ['results', 'Results'],
              ['timetable', 'Timetable'],
            ] as Array<[StudentSection, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeSection(key)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(section === 'notes' || section === 'quizzes' || section === 'exams') && (
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or topic..."
                className="pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52] w-48 sm:w-56"
              />
            </div>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              aria-label="Filter by subject"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
            >
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub === 'all' ? 'All Subjects' : sub}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* OVERVIEW (student.html) */}
          {section === 'overview' && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Student Dashboard</h1>
                  <p className="mt-1 text-sm text-slate-500">
                    {viewedStudent.full_name} · {viewedStudent.student_code} ·{' '}
                    {viewedStudent.class_name}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onChangeSection('admission')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Award className="w-4 h-4" />
                    {isPendingOrRejectedStudent ? 'Admission Status' : 'Admission & Annual Update'}
                  </button>
                  {!isPendingOrRejectedStudent && (
                    <button
                      type="button"
                      onClick={() => onChangeSection('timetable')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer w-fit whitespace-nowrap shrink-0"
                    >
                      <CalendarClock className="w-4 h-4 text-[#0F2D52]" />
                      Class Timetable ({visibleTimetable.length})
                    </button>
                  )}
                </div>
              </div>

              {isPendingOrRejectedStudent && (
                <div className="bg-white border border-amber-300 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-amber-800">
                      <Clock className="w-4 h-4 shrink-0" />
                      <h2 className="text-sm font-semibold">
                        {viewedStudent.admission_status === 'Rejected'
                          ? 'Student Registration Declined'
                          : 'Registration Pending Administrator Confirmation'}
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {viewedStudent.admission_status === 'Rejected'
                        ? viewedStudent.admission_remarks ||
                          'Your registration was declined by the Administrator.'
                        : `Your registration with entry marks (${
                            viewedStudent.entry_marks !== null
                              ? `${viewedStudent.entry_marks}%`
                              : 'submitted'
                          }) for ${viewedStudent.class_name} (${
                            viewedStudent.academic_year
                          }) is awaiting confirmation by the School Administrator. Once confirmed, your Official Admission Letter and academic portals will unlock automatically.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadStudentData(selectedStudentId)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Refresh Status
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSection('admission')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer whitespace-nowrap"
                    >
                      Open Admission Details
                    </button>
                  </div>
                </div>
              )}

              {studySettings && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 space-y-1">
                    <p>
                      <span className="font-semibold text-slate-900">
                        Academic Schedule · {studySettings.academic_year} {studySettings.current_term}
                      </span>{' '}
                      · Mode:{' '}
                      <span className="font-semibold text-[#0F2D52]">{studySettings.study_mode}</span>{' '}
                      · Pass Mark:{' '}
                      <span className="font-mono tabular-nums">{studySettings.pass_mark_percent}%</span>
                    </p>
                    {studySettings.dos_directive && (
                      <p className="text-slate-700">
                        <span className="font-semibold text-slate-900">Notice from DOS:</span>{' '}
                        {studySettings.dos_directive}
                      </p>
                    )}
                  </div>
                  <span className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                    Study Hours: {studySettings.daily_start_time}–{studySettings.daily_end_time}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Download Notes</span>
                      <BookOpen className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {notes.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">Course handouts &amp; guides</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('notes')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    View Notes
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Available Quizzes</span>
                      <ClipboardCheck className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {quizzes.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">Interactive &amp; downloadable</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('quizzes')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    Take Quiz
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Available Exams</span>
                      <FileText className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {exams.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">Term &amp; practical papers</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('exams')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    View Exams
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Overall Standing</span>
                      <GraduationCap className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {results.length > 0 ? `${performanceSummary.percentage}%` : '—'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{performanceSummary.division}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('results')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    Check Results
                  </button>
                </div>
              </div>

              {/* Recent Academic Results Snapshot */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Recent Assessment Results
                    </h2>
                    <p className="text-xs text-slate-500">
                      {results.length} recorded assessments · {performanceSummary.division}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('results')}
                    className="text-xs font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                  >
                    Full Transcript
                  </button>
                </div>
                {results.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No assessment results recorded yet. Complete an interactive quiz to generate
                    your first graded entry.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Subject</th>
                          <th className="text-left font-medium px-6 py-3">Assessment</th>
                          <th className="text-right font-medium px-6 py-3">Score</th>
                          <th className="text-center font-medium px-6 py-3">Grade</th>
                          <th className="text-right font-medium px-6 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {results.slice(0, 5).map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3 font-medium text-slate-900">
                              {r.subject_name}
                            </td>
                            <td className="px-6 py-3 text-slate-600">
                              {r.assessment_title} · {r.assessment_type}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums text-slate-900">
                              {r.score} / {r.total_marks}
                            </td>
                            <td className="px-6 py-3 text-center font-mono font-semibold text-slate-900">
                              {r.grade}
                            </td>
                            <td
                              className={`px-6 py-3 text-right font-semibold ${
                                r.status === 'Pass' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {r.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* NOTES PORTAL (notes.html) */}
          {section === 'notes' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Student Notes Portal</h1>
                <p className="mt-1 text-sm text-slate-500">
                  Read inline or download study notes uploaded by teachers.
                </p>
              </div>

              {filteredNotes.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  No notes match your filter criteria.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {filteredNotes.map((note) => (
                    <div
                      key={note.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                    >
                      <div>
                        <p className="text-xs text-slate-500">
                          {note.subject_name} · {note.class_name} · Uploaded by {note.uploader_name}
                        </p>
                        <h2 className="mt-2 text-lg font-semibold text-slate-900">{note.title}</h2>
                        <p className="mt-1 text-sm text-slate-600">Topic: {note.topic}</p>
                        <p className="mt-3 text-xs text-slate-500 line-clamp-3 whitespace-pre-line">
                          {note.content}
                        </p>
                      </div>

                      <div className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setViewingNote(note)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Read Notes
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/notes/${note.id}/download`,
                              token,
                              note.file_name || `${note.title}.txt`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Notes
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* QUIZZES PORTAL (quizzes.html) */}
          {section === 'quizzes' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Student Quiz Portal</h1>
                <p className="mt-1 text-sm text-slate-500">
                  Take interactive quizzes for instant grading or download printable quiz sheets.
                </p>
              </div>

              {studySettings && !studySettings.allow_online_quiz_submissions && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Online quiz submissions are currently paused by the Director of Studies (Study Mode:{' '}
                  <span className="font-semibold">{studySettings.study_mode}</span>). You can still
                  download printable quiz sheets below.
                </div>
              )}

              {filteredQuizzes.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  No quizzes match your filter criteria.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {filteredQuizzes.map((quiz) => (
                    <div
                      key={quiz.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                    >
                      <div>
                        <p className="text-xs text-slate-500">
                          {quiz.subject_name} · {quiz.class_name} · {quiz.total_marks} Marks
                        </p>
                        <h2 className="mt-2 text-lg font-semibold text-slate-900">{quiz.title}</h2>
                        <p className="mt-1 text-sm text-slate-600">Topic: {quiz.topic}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Uploaded by {quiz.uploader_name} · {quiz.questions.length} interactive
                          questions
                        </p>
                      </div>

                      <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
                        {quiz.questions.length > 0 && (
                          <button
                            type="button"
                            disabled={studySettings ? !studySettings.allow_online_quiz_submissions : false}
                            onClick={() => {
                              setActiveQuiz(quiz);
                              setQuizAnswers({});
                              setQuizOutcome(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Take Quiz Online
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/quizzes/${quiz.id}/download`,
                              token,
                              quiz.file_name || `${quiz.title}.txt`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Quiz
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* EXAMS PORTAL (exams.html) */}
          {section === 'exams' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Student Examination Portal</h1>
                <p className="mt-1 text-sm text-slate-500">
                  Review examination schedules, instructions, and download official exam papers.
                </p>
              </div>

              {filteredExams.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  No examinations match your filter criteria.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {filteredExams.map((exam) => (
                    <div
                      key={exam.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                    >
                      <div>
                        <p className="text-xs text-slate-500">
                          {exam.subject_name} · {exam.class_name} · {exam.exam_type}
                        </p>
                        <h2 className="mt-2 text-lg font-semibold text-slate-900">{exam.title}</h2>
                        <p className="mt-2 text-xs font-mono text-slate-600 tabular-nums">
                          Date: {exam.exam_date} · Duration: {exam.duration_minutes} min · Total:{' '}
                          {exam.total_marks} marks
                        </p>
                        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                          {exam.instructions}
                        </p>
                        <p className="mt-2 text-xs text-slate-500">
                          Uploaded by {exam.uploader_name}
                        </p>
                      </div>

                      <div className="mt-5 pt-4 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/exams/${exam.id}/download`,
                              token,
                              exam.file_name || `${exam.title}.txt`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Exam
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* RESULTS PORTAL (result.html) */}
          {section === 'results' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Student Results</h1>
                  <p className="mt-1 text-sm text-slate-500">
                    Official assessment scores, grades, and division summary.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {user.role !== 'student' && studentList.length > 0 && (
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                      aria-label="Select student transcript"
                      className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                    >
                      {studentList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name} ({st.student_code})
                        </option>
                      ))}
                    </select>
                  )}

                  {results.length > 0 && (
                    <button
                      type="button"
                      onClick={exportResultsCsv}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV
                    </button>
                  )}
                </div>
              </div>

              {/* Student Info Strip */}
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-sm font-semibold text-slate-900">Student Information</h2>
                <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Name</dt>
                    <dd className="mt-1 font-semibold text-slate-900">{viewedStudent.full_name}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Student ID</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900">
                      {viewedStudent.student_code}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Class</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {viewedStudent.class_name}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Assessment Results Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">Assessment Results</h2>
                </div>
                {results.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No assessment records found for {viewedStudent.full_name}. Take a quiz in the
                    Quizzes tab to earn your first recorded grade.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[#0F2D52] text-white text-xs">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Subject</th>
                          <th className="text-left font-medium px-6 py-3">Assessment</th>
                          <th className="text-right font-medium px-6 py-3">Total Marks</th>
                          <th className="text-right font-medium px-6 py-3">Score</th>
                          <th className="text-center font-medium px-6 py-3">Grade</th>
                          <th className="text-right font-medium px-6 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {results.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-6 py-3.5 font-medium text-slate-900">
                              {r.subject_name}
                            </td>
                            <td className="px-6 py-3.5 text-slate-600">
                              {r.assessment_title} · {r.assessment_type}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-600">
                              {r.total_marks}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {r.score}
                            </td>
                            <td className="px-6 py-3.5 text-center font-mono font-semibold text-slate-900">
                              {r.grade}
                            </td>
                            <td
                              className={`px-6 py-3.5 text-right font-semibold ${
                                r.status === 'Pass' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {r.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Overall Performance Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-sm font-semibold text-slate-900">Overall Performance</h2>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-6">
                  <div>
                    <p className="text-xs text-slate-500">Total Score</p>
                    <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">
                      {performanceSummary.totalScore} / {performanceSummary.totalMarks}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Percentage</p>
                    <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">
                      {performanceSummary.percentage}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Division</p>
                    <p className="mt-1 text-base font-semibold text-slate-900">
                      {performanceSummary.division}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Final Verdict</p>
                    <p
                      className={`mt-1 text-base font-semibold ${
                        results.length === 0
                          ? 'text-slate-500'
                          : performanceSummary.passed
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {results.length === 0
                        ? 'Pending'
                        : performanceSummary.passed
                        ? 'Congratulations — Passed'
                        : 'Academic Review Needed'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* CLASS TIMETABLE (Prepared by DOS) */}
          {section === 'timetable' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">
                    Class Timetable · {viewedStudent.class_name}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500">
                    Published weekly study schedule issued by the Director of Studies.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={timetableDayFilter}
                    onChange={(e) => setTimetableDayFilter(e.target.value)}
                    aria-label="Filter class timetable by day"
                    className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="ALL">All Days (Mon–Sat)</option>
                    {WEEKDAYS.map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={visibleTimetable.length === 0}
                    onClick={exportClassTimetableCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>
              </div>

              {visibleTimetable.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  No published class timetable periods are available for {viewedStudent.class_name}{' '}
                  yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {WEEKDAYS.filter(
                    (day) => timetableDayFilter === 'ALL' || day === timetableDayFilter
                  ).map((day) => {
                    const daySlots = visibleTimetable.filter((e) => e.day_of_week === day);
                    if (daySlots.length === 0) return null;
                    return (
                      <div
                        key={day}
                        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                          <h2 className="text-sm font-semibold text-slate-900">{day}</h2>
                          <span className="text-xs font-mono text-slate-500 tabular-nums">
                            {daySlots.length} {daySlots.length === 1 ? 'period' : 'periods'}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead className="text-xs text-slate-500 border-b border-slate-100">
                              <tr>
                                <th className="text-left font-medium px-5 py-2.5">Time</th>
                                <th className="text-left font-medium px-5 py-2.5">Subject</th>
                                <th className="text-left font-medium px-5 py-2.5">Teacher</th>
                                <th className="text-left font-medium px-5 py-2.5">Room &amp; Notes</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {daySlots.map((slot) => (
                                <tr key={slot.id} className="hover:bg-slate-50/70">
                                  <td className="px-5 py-3 font-mono text-xs text-slate-900 whitespace-nowrap tabular-nums">
                                    {slot.start_time} – {slot.end_time}
                                  </td>
                                  <td className="px-5 py-3 font-semibold text-slate-900">
                                    {slot.subject_name}
                                  </td>
                                  <td className="px-5 py-3 text-slate-700">{slot.teacher_name}</td>
                                  <td className="px-5 py-3 text-xs text-slate-600">
                                    <span className="font-medium text-slate-800">{slot.room}</span>
                                    {slot.notes ? ` · ${slot.notes}` : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ADMISSION LETTER & ANNUAL ACCOUNT PROMOTION */}
          {section === 'admission' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">
                    Admission Letter &amp; Annual Account Update
                  </h1>
                  <p className="mt-1 text-sm text-slate-500">
                    View your official registration confirmation, download your Admission Letter, or
                    promote your account to the next academic year by verifying your marks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadStudentData(selectedStudentId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer w-fit whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Status
                </button>
              </div>

              {/* Registration Status & Official Admission Letter */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Office of Admissions &amp; Academic Registry
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">
                      {viewedStudent.admission_status === 'Approved'
                        ? 'Official Student Admission Letter'
                        : viewedStudent.admission_status === 'Rejected'
                        ? 'Student Registration Status — Declined'
                        : 'Student Registration Status — Pending Confirmation'}
                    </h2>
                  </div>

                  <span
                    className={`text-xs font-semibold ${
                      viewedStudent.admission_status === 'Approved'
                        ? 'text-emerald-700'
                        : viewedStudent.admission_status === 'Rejected'
                        ? 'text-red-700'
                        : 'text-amber-700'
                    }`}
                  >
                    Status: {viewedStudent.admission_status}
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Student Name &amp; ID</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {viewedStudent.full_name}
                    </dd>
                    <dd className="text-xs font-mono text-slate-500">
                      {viewedStudent.student_code}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Current Class &amp; Academic Year</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {viewedStudent.class_name} ·{' '}
                      <span className="font-mono">{viewedStudent.academic_year}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Entry Marks Submitted</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                      {viewedStudent.entry_marks !== null
                        ? `${viewedStudent.entry_marks}%`
                        : 'Admin Registered'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Admission Reference</dt>
                    <dd className="mt-1 font-mono font-semibold text-[#0F2D52]">
                      {viewedStudent.admission_letter_code || 'Pending Issuance'}
                    </dd>
                  </div>
                </dl>

                {viewedStudent.admission_status === 'Approved' ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs font-mono text-slate-600">
                        Ref: {viewedStudent.admission_letter_code} · Issued{' '}
                        {viewedStudent.approved_at
                          ? viewedStudent.approved_at.slice(0, 10)
                          : viewedStudent.created_at.slice(0, 10)}
                      </p>
                      <button
                        type="button"
                        onClick={downloadAdmissionLetter}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Admission Letter
                      </button>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      Dear <span className="font-semibold text-slate-900">{viewedStudent.full_name}</span>,
                      this official letter certifies that your registration for{' '}
                      <span className="font-semibold text-slate-900">{viewedStudent.class_name}</span>{' '}
                      in Academic Year{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {viewedStudent.academic_year}
                      </span>{' '}
                      has been verified and confirmed by{' '}
                      <span className="font-semibold text-slate-900">
                        {viewedStudent.approved_by || 'School Administration'}
                      </span>
                      . You are granted full access to academic notes, quizzes, examinations, grades,
                      and published class timetables.
                    </p>
                    {viewedStudent.admission_remarks && (
                      <p className="text-xs text-slate-600">
                        Administration Remarks: {viewedStudent.admission_remarks}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-sm text-amber-900">
                    {viewedStudent.admission_status === 'Rejected' ? (
                      <p>
                        Your registration could not be confirmed at this time.{' '}
                        {viewedStudent.admission_remarks && (
                          <span className="font-medium">
                            Reason: {viewedStudent.admission_remarks}
                          </span>
                        )}
                      </p>
                    ) : (
                      <p>
                        Your application is awaiting review by the School Administrator. Once
                        confirmed, your Official Admission Letter will appear here with a
                        downloadable reference code.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Annual Account Update (Year-to-Year Promotion) */}
              {user.role === 'student' && viewedStudent.admission_status === 'Approved' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleAnnualPromotionSubmit}
                    className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
                  >
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Annual Account Update (Year Promotion)
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                        Update your account from one academic year to the next. Enter your official
                        marks; the system verifies them against the database and administration
                        promotion threshold.
                      </p>
                    </div>

                    {admissionState && (
                      <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                        <p>
                          Current Account:{' '}
                          <span className="font-semibold text-slate-900">
                            {viewedStudent.class_name} ({viewedStudent.academic_year})
                          </span>
                        </p>
                        <p>
                          Required Promotion Marks ({annualTargetClass}):{' '}
                          <span className="font-mono font-semibold text-[#0F2D52] tabular-nums">
                            {admissionState.policy.class_thresholds[annualTargetClass] ??
                              admissionState.policy.min_promotion_marks}
                            %
                          </span>
                        </p>
                        <p>
                          Assessments Recorded in Database:{' '}
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {admissionState.dbMarksSummary.assessments}
                          </span>
                        </p>
                      </div>
                    )}

                    {annualFeedback && (
                      <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{annualFeedback}</span>
                      </div>
                    )}

                    {annualError && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                      >
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                        <span>{annualError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="annual-target-year"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          New Academic Year
                        </label>
                        <input
                          id="annual-target-year"
                          type="text"
                          required
                          value={annualTargetYear}
                          onChange={(e) => setAnnualTargetYear(e.target.value)}
                          placeholder="e.g. 2027"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="annual-target-class"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Next Class
                        </label>
                        <select
                          id="annual-target-class"
                          value={annualTargetClass}
                          onChange={(e) => setAnnualTargetClass(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        >
                          {SENIOR_CLASSES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="annual-entered-marks"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Enter Your Official Marks (%)
                      </label>
                      <input
                        id="annual-entered-marks"
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        required
                        value={annualEnteredMarks}
                        onChange={(e) => setAnnualEnteredMarks(e.target.value)}
                        placeholder="Enter percentage from your transcript"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        annualSubmitting ||
                        (admissionState ? !admissionState.policy.allow_student_annual_update : false)
                      }
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {annualSubmitting
                        ? 'Verifying Marks...'
                        : 'Verify Marks & Promote Account'}
                    </button>
                  </form>

                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-base font-semibold text-slate-900">
                        Annual Promotion Verification History (
                        {admissionState?.promotionLogs.length ?? 0})
                      </h2>
                    </div>
                    {!admissionState || admissionState.promotionLogs.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        No annual account update attempts recorded yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="text-left font-medium px-5 py-3">Transition</th>
                              <th className="text-right font-medium px-5 py-3">Entered</th>
                              <th className="text-right font-medium px-5 py-3">Required</th>
                              <th className="text-left font-medium px-5 py-3">Outcome</th>
                              <th className="text-left font-medium px-5 py-3">Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {admissionState.promotionLogs.map((log) => (
                              <tr key={log.id} className="hover:bg-slate-50/70">
                                <td className="px-5 py-3 text-xs text-slate-700 whitespace-nowrap">
                                  {log.from_class} ({log.from_year}) → {log.to_class} ({log.to_year})
                                </td>
                                <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-900">
                                  {log.entered_marks}%
                                </td>
                                <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-600">
                                  {log.required_marks}%
                                </td>
                                <td
                                  className={`px-5 py-3 text-xs font-semibold whitespace-nowrap ${
                                    log.outcome === 'Promoted' ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {log.outcome}
                                </td>
                                <td className="px-5 py-3 text-xs text-slate-600">{log.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Note Viewer Modal */}
      {viewingNote && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">
                  {viewingNote.subject_name} · {viewingNote.class_name} · {viewingNote.topic}
                </p>
                <h2 className="text-lg font-bold text-slate-900">{viewingNote.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setViewingNote(null)}
                aria-label="Close note viewer"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto whitespace-pre-wrap text-sm text-slate-700 leading-relaxed">
              {viewingNote.content}
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-500">Uploaded by {viewingNote.uploader_name}</span>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/api/notes/${viewingNote.id}/download`,
                    token,
                    viewingNote.file_name || `${viewingNote.title}.txt`
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Quiz Runner Modal */}
      {activeQuiz && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">
                  {activeQuiz.subject_name} · {activeQuiz.topic} · {activeQuiz.total_marks} Marks
                </p>
                <h2 className="text-lg font-bold text-slate-900">{activeQuiz.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveQuiz(null)}
                aria-label="Close quiz"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {quizOutcome ? (
              <div className="p-8 text-center space-y-4">
                <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" />
                <h3 className="text-xl font-bold text-slate-900">Quiz Graded &amp; Saved</h3>
                <p className="text-sm text-slate-600">
                  You answered{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {quizOutcome.correctCount} / {quizOutcome.totalQuestions}
                  </span>{' '}
                  questions correctly. Your result has been added to the Student Results database.
                </p>
                <div className="grid grid-cols-3 gap-4 max-w-md mx-auto pt-3 border-t border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500">Score</p>
                    <p className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
                      {quizOutcome.score}/{quizOutcome.totalMarks}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Grade</p>
                    <p className="mt-1 text-lg font-bold font-mono text-slate-900">
                      {quizOutcome.grade}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Status</p>
                    <p
                      className={`mt-1 text-lg font-bold ${
                        quizOutcome.status === 'Pass' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {quizOutcome.status}
                    </p>
                  </div>
                </div>
                <div className="pt-4 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuiz(null);
                      onChangeSection('results');
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    View Results Transcript
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveQuiz(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleQuizSubmit} className="flex flex-col flex-1 overflow-hidden">
                <div className="p-6 overflow-y-auto space-y-6">
                  {activeQuiz.questions.map((q, qIdx) => (
                    <div key={qIdx} className="space-y-2.5">
                      <p className="text-sm font-semibold text-slate-900">
                        {qIdx + 1}. {q.question}
                      </p>
                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => (
                          <label
                            key={optIdx}
                            className={`flex items-center gap-3 p-3 rounded-lg border text-sm cursor-pointer transition-colors ${
                              quizAnswers[qIdx] === optIdx
                                ? 'border-[#0F2D52] bg-slate-50 text-slate-900 font-medium'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`quiz-q-${qIdx}`}
                              required
                              checked={quizAnswers[qIdx] === optIdx}
                              onChange={() =>
                                setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveQuiz(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={quizSubmitting}
                    className="px-5 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 cursor-pointer"
                  >
                    {quizSubmitting ? 'Grading...' : 'Submit Answers'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

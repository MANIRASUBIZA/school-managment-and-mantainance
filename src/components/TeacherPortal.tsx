import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  Download,
  FileBarChart,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, toCsv, triggerTextDownload } from '../lib/api';
import type {
  DayOfWeek,
  ExamItem,
  NoteItem,
  QuizItem,
  QuizQuestion,
  StudentAttendanceItem,
  StudentAttendanceStatus,
  StudySystemSettings,
  Subject,
  TeacherDosReport,
  TimetableEntry,
  User,
} from '../types';

export type TeacherSection =
  | 'notes'
  | 'create-quiz'
  | 'create-exam'
  | 'gradebook'
  | 'attendance'
  | 'timetable'
  | 'reports';

interface TeacherPortalProps {
  user: User;
  token: string;
  section: TeacherSection;
  onChangeSection: (section: TeacherSection) => void;
  directory: User[];
}

const SENIOR_CLASSES = [
  'Senior 1',
  'Senior 2',
  'Senior 3',
  'Senior 4',
  'Senior 5',
  'Senior 6',
];

const DEFAULT_FALLBACK_SUBJECTS = [
  'Mathematics',
  'Physics',
  'Entrepreneurship',
  'Computer Science',
];

const WEEKDAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function normalizeClassKey(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const shortMatch = cleaned.match(/^(?:s|senior)\s*([1-6])$/i);
  if (shortMatch) return `senior ${shortMatch[1]}`;
  return cleaned;
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const TeacherPortal: React.FC<TeacherPortalProps> = ({
  user,
  token,
  section,
  onChangeSection,
  directory,
}) => {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [liveDirectory, setLiveDirectory] = useState<User[]>(directory);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<StudentAttendanceItem[]>([]);
  const [timetables, setTimetables] = useState<TimetableEntry[]>([]);
  const [studySettings, setStudySettings] = useState<StudySystemSettings | null>(null);
  const [teacherReports, setTeacherReports] = useState<TeacherDosReport[]>([]);
  const [myResultStats, setMyResultStats] = useState<{
    studentsAssessed: number;
    totalRecords: number;
    averagePercentage: number | null;
    passRate: number | null;
  } | null>(null);
  const [timetableDayFilter, setTimetableDayFilter] = useState<string>('ALL');
  const [timetableTeacherFilter, setTimetableTeacherFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Upload Notes form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubject, setNoteSubject] = useState('Mathematics');
  const [noteClass, setNoteClass] = useState('Senior 5');
  const [noteTopic, setNoteTopic] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteFile, setNoteFile] = useState<File | null>(null);

  // Create Quiz form
  const [quizTitle, setQuizTitle] = useState('');
  const [quizSubject, setQuizSubject] = useState('Mathematics');
  const [quizClass, setQuizClass] = useState('Senior 5');
  const [quizTopic, setQuizTopic] = useState('');
  const [quizMarks, setQuizMarks] = useState(100);
  const [quizFile, setQuizFile] = useState<File | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([
    { question: '', options: ['', '', '', ''], correctIndex: 0 },
  ]);

  // Create Exam form
  const [examTitle, setExamTitle] = useState('');
  const [examSubject, setExamSubject] = useState('Mathematics');
  const [examClass, setExamClass] = useState('Senior 5');
  const [examType, setExamType] = useState('End of Term Exam');
  const [examDate, setExamDate] = useState('2026-12-24');
  const [examDuration, setExamDuration] = useState(120);
  const [examMarks, setExamMarks] = useState(100);
  const [examInstructions, setExamInstructions] = useState('');
  const [examFile, setExamFile] = useState<File | null>(null);

  // Gradebook form
  const students = useMemo(
    () =>
      (liveDirectory.length > 0 ? liveDirectory : directory).filter((u) => u.role === 'student'),
    [liveDirectory, directory]
  );
  const [gradeStudentId, setGradeStudentId] = useState<number>(students[0]?.id ?? 0);
  const [gradeSubject, setGradeSubject] = useState('Mathematics');
  const [gradeTitle, setGradeTitle] = useState('Term Assessment');
  const [gradeType, setGradeType] = useState<'Exam' | 'Quiz' | 'Assignment'>('Exam');
  const [gradeTerm, setGradeTerm] = useState('Term 1');
  const [gradeTotal, setGradeTotal] = useState(100);
  const [gradeScore, setGradeScore] = useState(80);

  // Teacher Report to DOS state
  const [repTerm, setRepTerm] = useState('Term 1');
  const [repYear, setRepYear] = useState('2026');
  const [repClass, setRepClass] = useState('Senior 5');
  const [repSubject, setRepSubject] = useState('Mathematics');
  const [repType, setRepType] = useState('Term Academic Report');
  const [repTitle, setRepTitle] = useState('');
  const [repAssessed, setRepAssessed] = useState(0);
  const [repAvg, setRepAvg] = useState('');
  const [repPassRate, setRepPassRate] = useState('');
  const [repSummary, setRepSummary] = useState('');
  const [repChallenges, setRepChallenges] = useState('');

  // Class & Subject Student Attendance state
  const [attSubject, setAttSubject] = useState('Mathematics');
  const [customSubject, setCustomSubject] = useState('');
  const [attClass, setAttClass] = useState('Senior 5');
  const [attDate, setAttDate] = useState(getTodayDateString);
  const [attSearch, setAttSearch] = useState('');
  const [attLogFilterClass, setAttLogFilterClass] = useState('ALL');
  const [attLogFilterSubject, setAttLogFilterSubject] = useState('ALL');
  const [attendanceDraft, setAttendanceDraft] = useState<
    Record<number, { status: StudentAttendanceStatus; remarks: string }>
  >({});

  async function refreshTeacherResources() {
    try {
      const [subRes, noteRes, quizRes, examRes, dirRes, attRes, ttRes, settingsRes, repRes] =
        await Promise.all([
          apiRequest<{ subjects: Subject[] }>('/api/subjects', { token }),
          apiRequest<{ notes: NoteItem[] }>('/api/notes', { token }),
          apiRequest<{ quizzes: QuizItem[] }>('/api/quizzes', { token }),
          apiRequest<{ exams: ExamItem[] }>('/api/exams', { token }),
          apiRequest<{ users: User[] }>('/api/directory', { token }),
          apiRequest<{ attendance: StudentAttendanceItem[] }>('/api/student-attendance', { token }),
          apiRequest<{ timetables: TimetableEntry[] }>('/api/timetables', { token }),
          apiRequest<{ settings: StudySystemSettings }>('/api/study-settings', { token }),
          apiRequest<{
            reports: TeacherDosReport[];
            myResultStats: {
              studentsAssessed: number;
              totalRecords: number;
              averagePercentage: number | null;
              passRate: number | null;
            };
          }>('/api/teacher-reports', { token }),
        ]);
      setSubjects(subRes.subjects);
      setNotes(noteRes.notes);
      setQuizzes(quizRes.quizzes);
      setExams(examRes.exams);
      setLiveDirectory(dirRes.users);
      setAttendanceLogs(attRes.attendance);
      setTimetables(ttRes.timetables);
      setStudySettings(settingsRes.settings);
      setTeacherReports(repRes.reports);
      setMyResultStats(repRes.myResultStats);
      if (settingsRes.settings.current_term) {
        setGradeTerm((prev) => prev || settingsRes.settings.current_term);
        setRepTerm((prev) => prev || settingsRes.settings.current_term);
      }
      if (settingsRes.settings.academic_year) {
        setRepYear((prev) => prev || settingsRes.settings.academic_year);
      }

      if (subRes.subjects.length > 0) {
        const assignedToMe = subRes.subjects.find((s) => s.teacher_id === user.id);
        const preferred = assignedToMe ?? subRes.subjects[0];
        if (!subRes.subjects.some((s) => s.name === noteSubject)) {
          setNoteSubject(preferred.name);
        }
        if (!subRes.subjects.some((s) => s.name === quizSubject)) {
          setQuizSubject(preferred.name);
        }
        if (!subRes.subjects.some((s) => s.name === examSubject)) {
          setExamSubject(preferred.name);
        }
        if (!subRes.subjects.some((s) => s.name === gradeSubject)) {
          setGradeSubject(preferred.name);
        }
        if (!subRes.subjects.some((s) => s.name === attSubject)) {
          setAttSubject(preferred.name);
          if (preferred.class_name) {
            setAttClass(preferred.class_name);
          }
        }
        if (!subRes.subjects.some((s) => s.name === repSubject)) {
          setRepSubject(preferred.name);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load teaching resources.');
    }
  }

  useEffect(() => {
    refreshTeacherResources();
  }, [token]);

  useEffect(() => {
    if (directory.length > 0) {
      setLiveDirectory(directory);
    }
  }, [directory]);

  useEffect(() => {
    if (students.length > 0 && gradeStudentId === 0) {
      setGradeStudentId(students[0].id);
    }
  }, [students, gradeStudentId]);

  const myAssignedSubjects = useMemo(
    () => subjects.filter((s) => s.teacher_id === user.id),
    [subjects, user.id]
  );

  const otherSchoolSubjects = useMemo(
    () => subjects.filter((s) => s.teacher_id !== user.id),
    [subjects, user.id]
  );

  const effectiveAttSubject = useMemo(() => {
    if (attSubject === '__custom__') return customSubject.trim();
    return attSubject;
  }, [attSubject, customSubject]);

  // All Senior classes (Senior 1-6) plus any extra distinct student/subject classes
  const availableClasses = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of SENIOR_CLASSES) {
      map.set(normalizeClassKey(c), c);
    }
    for (const st of students) {
      const key = normalizeClassKey(st.class_name);
      if (key && !map.has(key)) {
        map.set(key, st.class_name.trim());
      }
    }
    for (const sub of subjects) {
      const key = normalizeClassKey(sub.class_name);
      if (key && !map.has(key)) {
        map.set(key, sub.class_name.trim());
      }
    }
    return Array.from(map.values());
  }, [students, subjects]);

  const classStudentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cls of availableClasses) {
      const key = normalizeClassKey(cls);
      counts[cls] = students.filter((s) => normalizeClassKey(s.class_name) === key).length;
    }
    return counts;
  }, [availableClasses, students]);

  // Access all students enrolled in the selected Senior class (or all Senior classes)
  const classStudents = useMemo(() => {
    if (attClass === 'ALL_CLASSES') {
      return [...students].sort(
        (a, b) =>
          a.class_name.localeCompare(b.class_name) || a.full_name.localeCompare(b.full_name)
      );
    }
    const targetKey = normalizeClassKey(attClass);
    return students
      .filter((s) => normalizeClassKey(s.class_name) === targetKey)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [students, attClass]);

  const visibleRollStudents = useMemo(() => {
    const q = attSearch.trim().toLowerCase();
    if (!q) return classStudents;
    return classStudents.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.student_code.toLowerCase().includes(q) ||
        s.class_name.toLowerCase().includes(q)
    );
  }, [classStudents, attSearch]);

  // Pre-populate attendance draft from existing saved records for the selected subject, class & date
  useEffect(() => {
    const subKey = effectiveAttSubject.trim().toLowerCase();
    const classKey = normalizeClassKey(attClass);
    const matchingSaved = new Map<number, StudentAttendanceItem>();

    for (const row of attendanceLogs) {
      if (row.date !== attDate) continue;
      if (subKey && row.subject_name.trim().toLowerCase() !== subKey) continue;
      if (attClass !== 'ALL_CLASSES' && normalizeClassKey(row.class_name) !== classKey) continue;
      matchingSaved.set(row.student_id, row);
    }

    const nextDraft: Record<number, { status: StudentAttendanceStatus; remarks: string }> = {};
    for (const st of classStudents) {
      const existing = matchingSaved.get(st.id);
      nextDraft[st.id] = existing
        ? { status: existing.status, remarks: existing.remarks || '' }
        : { status: 'Present', remarks: '' };
    }
    setAttendanceDraft(nextDraft);
  }, [classStudents, attendanceLogs, effectiveAttSubject, attClass, attDate]);

  const draftSummary = useMemo(() => {
    const counts = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
    for (const st of classStudents) {
      const entry = attendanceDraft[st.id];
      const status = entry?.status ?? 'Present';
      counts[status] += 1;
    }
    return counts;
  }, [classStudents, attendanceDraft]);

  const hasSavedSessionForCurrent = useMemo(() => {
    const subKey = effectiveAttSubject.trim().toLowerCase();
    const classKey = normalizeClassKey(attClass);
    return attendanceLogs.some(
      (row) =>
        row.date === attDate &&
        (!subKey || row.subject_name.trim().toLowerCase() === subKey) &&
        (attClass === 'ALL_CLASSES' || normalizeClassKey(row.class_name) === classKey)
    );
  }, [attendanceLogs, effectiveAttSubject, attClass, attDate]);

  const recentSessions = useMemo(() => {
    const grouped = new Map<
      string,
      {
        key: string;
        date: string;
        subject_name: string;
        class_name: string;
        total: number;
        present: number;
        absent: number;
        late: number;
        excused: number;
        recorder_name: string;
      }
    >();

    for (const row of attendanceLogs) {
      const key = `${row.date}__${row.subject_name}__${row.class_name}`;
      const existing = grouped.get(key) ?? {
        key,
        date: row.date,
        subject_name: row.subject_name,
        class_name: row.class_name,
        total: 0,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        recorder_name: row.recorder_name,
      };
      existing.total += 1;
      if (row.status === 'Present') existing.present += 1;
      else if (row.status === 'Absent') existing.absent += 1;
      else if (row.status === 'Late') existing.late += 1;
      else if (row.status === 'Excused') existing.excused += 1;
      grouped.set(key, existing);
    }

    return Array.from(grouped.values()).slice(0, 15);
  }, [attendanceLogs]);

  const filteredAttendanceLogs = useMemo(() => {
    return attendanceLogs.filter((row) => {
      if (
        attLogFilterClass !== 'ALL' &&
        normalizeClassKey(row.class_name) !== normalizeClassKey(attLogFilterClass)
      ) {
        return false;
      }
      if (
        attLogFilterSubject !== 'ALL' &&
        row.subject_name.trim().toLowerCase() !== attLogFilterSubject.trim().toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [attendanceLogs, attLogFilterClass, attLogFilterSubject]);

  const loggedSubjectNames = useMemo(() => {
    const set = new Set<string>();
    for (const s of subjects) set.add(s.name);
    for (const r of attendanceLogs) set.add(r.subject_name);
    return Array.from(set).sort();
  }, [subjects, attendanceLogs]);

  function findSubjectId(name: string): number | undefined {
    return subjects.find((s) => s.name.toLowerCase() === name.trim().toLowerCase())?.id;
  }

  function handleAttendanceSubjectChange(nextVal: string) {
    setAttSubject(nextVal);
    const matched = subjects.find((s) => s.name === nextVal);
    if (matched?.class_name) {
      setAttClass(matched.class_name);
    }
  }

  function updateStudentStatus(studentId: number, status: StudentAttendanceStatus) {
    setAttendanceDraft((prev) => ({
      ...prev,
      [studentId]: {
        status,
        remarks: prev[studentId]?.remarks ?? '',
      },
    }));
  }

  function updateStudentRemarks(studentId: number, remarks: string) {
    setAttendanceDraft((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status ?? 'Present',
        remarks,
      },
    }));
  }

  function applyBulkStatus(status: StudentAttendanceStatus) {
    setAttendanceDraft((prev) => {
      const next = { ...prev };
      for (const st of classStudents) {
        next[st.id] = {
          status,
          remarks: prev[st.id]?.remarks ?? '',
        };
      }
      return next;
    });
  }

  async function handleSaveAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!effectiveAttSubject) {
      setError('Please select or enter your subject before saving attendance.');
      return;
    }
    if (classStudents.length === 0) {
      setError(
        `No students are currently enrolled in ${
          attClass === 'ALL_CLASSES' ? 'any Senior class' : attClass
        }.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const records = classStudents.map((st) => ({
        student_id: st.id,
        class_name: st.class_name,
        status: attendanceDraft[st.id]?.status ?? 'Present',
        remarks: attendanceDraft[st.id]?.remarks ?? '',
      }));

      const res = await apiRequest<{ attendance: StudentAttendanceItem[]; savedCount: number }>(
        '/api/student-attendance',
        {
          method: 'POST',
          token,
          body: {
            subject_id: findSubjectId(effectiveAttSubject) ?? null,
            subject_name: effectiveAttSubject,
            class_name: attClass,
            date: attDate,
            records,
          },
        }
      );

      setFeedback(
        `Attendance saved for ${res.savedCount} student${res.savedCount === 1 ? '' : 's'} in ${effectiveAttSubject} (${attClass === 'ALL_CLASSES' ? 'All Senior Classes' : attClass}) on ${attDate}.`
      );
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save attendance.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteAttendanceEntry(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/student-attendance/${id}`, { method: 'DELETE', token });
      setFeedback('Attendance entry removed.');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete attendance entry.');
    }
  }

  function exportAttendanceCsv() {
    const csv = toCsv(
      ['Date', 'Subject', 'Class', 'Student ID', 'Student Name', 'Status', 'Remarks', 'Recorded By'],
      filteredAttendanceLogs.map((row) => [
        row.date,
        row.subject_name,
        row.class_name,
        row.student_code ?? '',
        row.student_name ?? '',
        row.status,
        row.remarks,
        row.recorder_name,
      ])
    );
    triggerTextDownload(
      csv,
      `student_attendance_${attDate}.csv`,
      'text/csv;charset=utf-8'
    );
  }

  async function handleUploadNote(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('title', noteTitle);
      formData.append('subject_name', noteSubject);
      const subId = findSubjectId(noteSubject);
      if (subId) formData.append('subject_id', String(subId));
      formData.append('class_name', noteClass);
      formData.append('topic', noteTopic || 'Class Notes');
      formData.append('content', noteContent || `Uploaded study notes for ${noteTitle}.`);
      if (noteFile) formData.append('file', noteFile);

      await apiRequest('/api/notes', { method: 'POST', token, body: formData, isFormData: true });
      setNoteTitle('');
      setNoteTopic('');
      setNoteContent('');
      setNoteFile(null);
      setFeedback('Notes uploaded and published to the Student Notes Portal.');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload notes.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteNote(id: number) {
    try {
      await apiRequest(`/api/notes/${id}`, { method: 'DELETE', token });
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove note.');
    }
  }

  async function handleCreateQuiz(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const validQuestions = questions.filter(
        (q) => q.question.trim() && q.options.every((o) => o.trim())
      );

      const formData = new FormData();
      formData.append('title', quizTitle);
      formData.append('subject_name', quizSubject);
      const subId = findSubjectId(quizSubject);
      if (subId) formData.append('subject_id', String(subId));
      formData.append('class_name', quizClass);
      formData.append('topic', quizTopic || 'Quiz Assessment');
      formData.append('total_marks', String(quizMarks));
      formData.append('questions_json', JSON.stringify(validQuestions));
      if (quizFile) formData.append('file', quizFile);

      await apiRequest('/api/quizzes', { method: 'POST', token, body: formData, isFormData: true });
      setQuizTitle('');
      setQuizTopic('');
      setQuizFile(null);
      setQuestions([{ question: '', options: ['', '', '', ''], correctIndex: 0 }]);
      setFeedback('Quiz published to the Student Quiz Portal.');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quiz.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('title', examTitle);
      formData.append('subject_name', examSubject);
      const subId = findSubjectId(examSubject);
      if (subId) formData.append('subject_id', String(subId));
      formData.append('class_name', examClass);
      formData.append('exam_type', examType);
      formData.append('exam_date', examDate);
      formData.append('duration_minutes', String(examDuration));
      formData.append('total_marks', String(examMarks));
      formData.append('instructions', examInstructions);
      if (examFile) formData.append('file', examFile);

      await apiRequest('/api/exams', { method: 'POST', token, body: formData, isFormData: true });
      setExamTitle('');
      setExamInstructions('');
      setExamFile(null);
      setFeedback('Examination uploaded to the Student Examination Portal.');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exam.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordGrade(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/results', {
        method: 'POST',
        token,
        body: {
          student_id: gradeStudentId,
          subject_id: findSubjectId(gradeSubject) ?? null,
          subject_name: gradeSubject,
          assessment_title: gradeTitle,
          assessment_type: gradeType,
          academic_term: gradeTerm,
          academic_year: studySettings?.academic_year || '2026',
          total_marks: gradeTotal,
          score: gradeScore,
        },
      });
      setFeedback(
        `Assessment grade recorded for ${gradeTerm} and synced to the Student Report Site.`
      );
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record grade.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitTeacherReport(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/teacher-reports', {
        method: 'POST',
        token,
        body: {
          academic_year: repYear,
          academic_term: repTerm,
          class_name: repClass,
          subject_name: repSubject,
          report_type: repType,
          report_title: repTitle,
          students_assessed: repAssessed,
          average_score: repAvg === '' ? null : Number(repAvg),
          pass_rate: repPassRate === '' ? null : Number(repPassRate),
          summary_notes: repSummary,
          challenges_recommendations: repChallenges,
        },
      });
      setRepTitle('');
      setRepSummary('');
      setRepChallenges('');
      setFeedback('Report submitted to the Director of Studies (DOS).');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report to DOS.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTeacherReport(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/teacher-reports/${id}`, { method: 'DELETE', token });
      setFeedback('Teacher report removed.');
      await refreshTeacherResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove teacher report.');
    }
  }

  const subjectNames =
    subjects.length > 0 ? subjects.map((s) => s.name) : DEFAULT_FALLBACK_SUBJECTS;

  const teacherUsers = useMemo(
    () =>
      (liveDirectory.length > 0 ? liveDirectory : directory).filter((u) => u.role === 'teacher'),
    [liveDirectory, directory]
  );

  const visibleTimetableEntries = useMemo(() => {
    return timetables.filter((entry) => {
      if (user.role !== 'teacher' && entry.status !== 'Published') {
        // Show published periods in teacher timetable view; drafts live in DOS Control Center
        return false;
      }
      if (
        user.role !== 'teacher' &&
        timetableTeacherFilter !== 'ALL' &&
        String(entry.teacher_id) !== timetableTeacherFilter
      ) {
        return false;
      }
      if (timetableDayFilter !== 'ALL' && entry.day_of_week !== timetableDayFilter) {
        return false;
      }
      return true;
    });
  }, [timetables, user.role, timetableTeacherFilter, timetableDayFilter]);

  function handleJumpToAttendanceFromPeriod(entry: TimetableEntry) {
    if (subjectNames.includes(entry.subject_name)) {
      setAttSubject(entry.subject_name);
    } else {
      setAttSubject('__custom__');
      setCustomSubject(entry.subject_name);
    }
    setAttClass(entry.class_name);
    setAttDate(getTodayDateString());
    setFeedback(null);
    setError(null);
    onChangeSection('attendance');
  }

  function exportTeacherTimetableCsv() {
    const csv = toCsv(
      ['Day', 'Start', 'End', 'Subject', 'Class', 'Teacher', 'Room', 'Term', 'Notes'],
      visibleTimetableEntries.map((item) => [
        item.day_of_week,
        item.start_time,
        item.end_time,
        item.subject_name,
        item.class_name,
        item.teacher_name,
        item.room,
        item.academic_term,
        item.notes,
      ])
    );
    triggerTextDownload(csv, `${user.student_code}_timetable.csv`, 'text/csv;charset=utf-8');
  }

  const statusStyles: Record<
    StudentAttendanceStatus,
    { active: string; text: string }
  > = {
    Present: {
      active: 'bg-emerald-700 text-white border-emerald-700',
      text: 'text-emerald-700',
    },
    Absent: {
      active: 'bg-red-700 text-white border-red-700',
      text: 'text-red-700',
    },
    Late: {
      active: 'bg-amber-600 text-white border-amber-600',
      text: 'text-amber-700',
    },
    Excused: {
      active: 'bg-[#0F2D52] text-white border-[#0F2D52]',
      text: 'text-[#0F2D52]',
    },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Teacher Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Upload notes, publish interactive quizzes and exams, record grades, and take class attendance.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['notes', 'Upload Notes'],
              ['create-quiz', 'Create Quiz'],
              ['create-exam', 'Create Exam'],
              ['gradebook', 'Record Results'],
              ['attendance', 'Attendance'],
              ['timetable', 'My Timetable'],
              ['reports', 'Report to DOS'],
            ] as Array<[TeacherSection, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                onChangeSection(key);
                setFeedback(null);
                setError(null);
              }}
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
      </div>

      {studySettings && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 space-y-1">
            <p>
              <span className="font-semibold text-slate-900">
                DOS Study System · {studySettings.academic_year} {studySettings.current_term}
              </span>{' '}
              · Mode: <span className="font-semibold text-[#0F2D52]">{studySettings.study_mode}</span>{' '}
              · Hours:{' '}
              <span className="font-mono tabular-nums">
                {studySettings.daily_start_time}–{studySettings.daily_end_time}
              </span>{' '}
              · Pass Mark:{' '}
              <span className="font-mono tabular-nums">{studySettings.pass_mark_percent}%</span>
            </p>
            {studySettings.dos_directive && (
              <p className="text-slate-700">
                <span className="font-semibold text-slate-900">DOS Circular:</span>{' '}
                {studySettings.dos_directive}
              </p>
            )}
          </div>
          {(!studySettings.allow_note_uploads ||
            !studySettings.allow_quiz_publishing ||
            !studySettings.allow_exam_publishing) && (
            <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 whitespace-nowrap shrink-0">
              DOS paused:{' '}
              {[
                !studySettings.allow_note_uploads && 'Notes',
                !studySettings.allow_quiz_publishing && 'Quizzes',
                !studySettings.allow_exam_publishing && 'Exams',
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
        </div>
      )}

      {feedback && (
        <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* UPLOAD NOTES (teacher.html) */}
      {section === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleUploadNote}
            className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900">Upload New Course Notes</h2>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Note Title</label>
              <input
                type="text"
                required
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="e.g. Calculus — Limits & Continuity"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Subject</label>
                <select
                  value={noteSubject}
                  onChange={(e) => setNoteSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {subjectNames.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Class</label>
                <input
                  type="text"
                  list="teacher-senior-classes"
                  required
                  value={noteClass}
                  onChange={(e) => setNoteClass(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Topic</label>
              <input
                type="text"
                required
                value={noteTopic}
                onChange={(e) => setNoteTopic(e.target.value)}
                placeholder="e.g. Differential Calculus"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Study Guide Text (Readable Inline)
              </label>
              <textarea
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Enter key concepts, formulas, or lecture summary..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Attach Document (Optional — PDF, TXT, DOCX, MD)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.md,.doc,.docx,.csv"
                onChange={(e) => setNoteFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold hover:file:bg-slate-200"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {submitting ? 'Uploading...' : 'Upload Notes'}
            </button>
          </form>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Published Notes ({notes.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {notes.map((n) => (
                <div key={n.id} className="px-6 py-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {n.subject_name} · {n.class_name} · {n.topic}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(n.id)}
                    aria-label={`Delete ${n.title}`}
                    className="p-1.5 text-slate-400 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CREATE QUIZ (create_quiz.html) */}
      {section === 'create-quiz' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateQuiz}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900">Create &amp; Upload Quiz</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Quiz Title</label>
                <input
                  type="text"
                  required
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  placeholder="e.g. Algebra Mastery Quiz 2"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Subject</label>
                <select
                  value={quizSubject}
                  onChange={(e) => setQuizSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {subjectNames.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Class</label>
                <input
                  type="text"
                  list="teacher-senior-classes"
                  required
                  value={quizClass}
                  onChange={(e) => setQuizClass(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Topic</label>
                <input
                  type="text"
                  required
                  value={quizTopic}
                  onChange={(e) => setQuizTopic(e.target.value)}
                  placeholder="e.g. Quadratic Equations"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Total Marks</label>
                <input
                  type="number"
                  min={10}
                  max={200}
                  value={quizMarks}
                  onChange={(e) => setQuizMarks(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Upload Quiz File (Optional — PDF, TXT, DOCX)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.md,.doc,.docx"
                onChange={(e) => setQuizFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold"
              />
            </div>

            <div className="pt-2 border-t border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Interactive Questions (Optional for Online Grading)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setQuestions((prev) => [
                      ...prev,
                      { question: '', options: ['', '', '', ''], correctIndex: 0 },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Question
                </button>
              </div>

              {questions.map((q, qIdx) => (
                <div key={qIdx} className="p-4 bg-slate-50 rounded-lg space-y-2.5">
                  <input
                    type="text"
                    value={q.question}
                    onChange={(e) => {
                      const next = [...questions];
                      next[qIdx] = { ...next[qIdx], question: e.target.value };
                      setQuestions(next);
                    }}
                    placeholder={`Question ${qIdx + 1}`}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={`correct-${qIdx}`}
                          checked={q.correctIndex === optIdx}
                          onChange={() => {
                            const next = [...questions];
                            next[qIdx] = { ...next[qIdx], correctIndex: optIdx };
                            setQuestions(next);
                          }}
                          title="Mark correct answer"
                        />
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => {
                            const next = [...questions];
                            const opts = [...next[qIdx].options];
                            opts[optIdx] = e.target.value;
                            next[qIdx] = { ...next[qIdx], options: opts };
                            setQuestions(next);
                          }}
                          placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {submitting ? 'Publishing Quiz...' : 'Publish Quiz'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Active Quizzes ({quizzes.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {quizzes.map((quiz) => (
                <div key={quiz.id} className="px-6 py-4">
                  <p className="text-sm font-semibold text-slate-900">{quiz.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {quiz.subject_name} · {quiz.class_name} · {quiz.questions.length} questions ·{' '}
                    {quiz.total_marks} marks
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CREATE EXAM (create_exam.html) */}
      {section === 'create-exam' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateExam}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900">Upload Examination Paper</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Exam Title</label>
                <input
                  type="text"
                  required
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="e.g. Term 1 Final Physics Examination"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Subject</label>
                <select
                  value={examSubject}
                  onChange={(e) => setExamSubject(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {subjectNames.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Exam Type</label>
                <select
                  value={examType}
                  onChange={(e) => setExamType(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="End of Term Exam">End of Term Exam</option>
                  <option value="Mid-Term Exam">Mid-Term Exam</option>
                  <option value="Continuous Assessment">Continuous Assessment</option>
                  <option value="Practical Test">Practical Test</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Class</label>
                <input
                  type="text"
                  list="teacher-senior-classes"
                  required
                  value={examClass}
                  onChange={(e) => setExamClass(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Exam Date</label>
                <input
                  type="date"
                  required
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Duration (Minutes)
                </label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={examDuration}
                  onChange={(e) => setExamDuration(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Total Marks</label>
                <input
                  type="number"
                  min={10}
                  max={200}
                  value={examMarks}
                  onChange={(e) => setExamMarks(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Candidate Instructions
              </label>
              <textarea
                rows={3}
                required
                value={examInstructions}
                onChange={(e) => setExamInstructions(e.target.value)}
                placeholder="Specify sections, permitted materials, and submission rules..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Attach Exam Paper (Optional — PDF, TXT, DOCX)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.md,.doc,.docx"
                onChange={(e) => setExamFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {submitting ? 'Uploading Exam...' : 'Upload Exam'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Scheduled Examinations ({exams.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {exams.map((ex) => (
                <div key={ex.id} className="px-6 py-4">
                  <p className="text-sm font-semibold text-slate-900">{ex.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {ex.subject_name} · {ex.exam_type} · {ex.exam_date}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* GRADEBOOK / RECORD RESULTS */}
      {section === 'gradebook' && (
        <form
          onSubmit={handleRecordGrade}
          className="max-w-2xl bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">Record Student Assessment Result</h2>
          <p className="text-xs text-slate-500">
            Grades (A–F) and Pass/Fail status are calculated automatically and appear immediately on
            the End-of-Term Student Report Site when students look up their code.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Student</label>
              <select
                value={gradeStudentId}
                onChange={(e) => setGradeStudentId(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name} ({st.student_code} · {st.class_name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Subject</label>
              <select
                value={gradeSubject}
                onChange={(e) => setGradeSubject(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {subjectNames.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Assessment Type
              </label>
              <select
                value={gradeType}
                onChange={(e) => setGradeType(e.target.value as 'Exam' | 'Quiz' | 'Assignment')}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="Exam">Exam</option>
                <option value="Quiz">Quiz</option>
                <option value="Assignment">Assignment</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Academic Term
              </label>
              <input
                type="text"
                list="teacher-term-options"
                required
                value={gradeTerm}
                onChange={(e) => setGradeTerm(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Assessment Title
              </label>
              <input
                type="text"
                required
                value={gradeTitle}
                onChange={(e) => setGradeTitle(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Score</label>
              <input
                type="number"
                min={0}
                max={gradeTotal}
                required
                value={gradeScore}
                onChange={(e) => setGradeScore(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Total Marks</label>
              <input
                type="number"
                min={1}
                max={500}
                required
                value={gradeTotal}
                onChange={(e) => setGradeTotal(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || students.length === 0}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting ? 'Saving Result...' : 'Save Student Result'}
          </button>
        </form>
      )}

      {/* STUDENT CLASS & SUBJECT ATTENDANCE */}
      {section === 'attendance' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveAttendance}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="p-6 border-b border-slate-200 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Subject &amp; Class Attendance Register
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Select your subject and choose any Senior class to access all enrolled students
                    and record their attendance.
                  </p>
                </div>
                {hasSavedSessionForCurrent && (
                  <span className="text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
                    Saved register loaded for editing
                  </span>
                )}
              </div>

              {/* Subject, Class Dropdown & Date controls */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className={attSubject === '__custom__' ? 'md:col-span-3' : 'md:col-span-5'}>
                  <label
                    htmlFor="att-subject"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Subject
                  </label>
                  <select
                    id="att-subject"
                    value={attSubject}
                    onChange={(e) => handleAttendanceSubjectChange(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                  >
                    {subjects.length > 0 ? (
                      <>
                        {myAssignedSubjects.length > 0 && (
                          <optgroup label="My Assigned Subjects">
                            {myAssignedSubjects.map((sub) => (
                              <option key={sub.id} value={sub.name}>
                                {sub.name} ({sub.class_name})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otherSchoolSubjects.length > 0 && (
                          <optgroup
                            label={
                              myAssignedSubjects.length > 0
                                ? 'Other School Subjects'
                                : 'School Subjects'
                            }
                          >
                            {otherSchoolSubjects.map((sub) => (
                              <option key={sub.id} value={sub.name}>
                                {sub.name} ({sub.class_name})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </>
                    ) : (
                      DEFAULT_FALLBACK_SUBJECTS.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))
                    )}
                    <option value="__custom__">Other Subject (Enter Name)</option>
                  </select>
                </div>

                {attSubject === '__custom__' && (
                  <div className="md:col-span-3">
                    <label
                      htmlFor="att-custom-subject"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Custom Subject Name
                    </label>
                    <input
                      id="att-custom-subject"
                      type="text"
                      required
                      value={customSubject}
                      onChange={(e) => setCustomSubject(e.target.value)}
                      placeholder="e.g. Biology"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                    />
                  </div>
                )}

                <div className={attSubject === '__custom__' ? 'md:col-span-3' : 'md:col-span-4'}>
                  <label
                    htmlFor="att-class"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Class (Senior Level)
                  </label>
                  <select
                    id="att-class"
                    value={attClass}
                    onChange={(e) => setAttClass(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                  >
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls} ({classStudentCounts[cls] ?? 0} students)
                      </option>
                    ))}
                    <option value="ALL_CLASSES">
                      All Senior Classes ({students.length} students)
                    </option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label
                    htmlFor="att-date"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Session Date
                  </label>
                  <input
                    id="att-date"
                    type="date"
                    required
                    value={attDate}
                    onChange={(e) => setAttDate(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                  />
                </div>
              </div>

              {/* Quick Senior Class switcher strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                  {availableClasses.map((cls) => {
                    const isSelected =
                      attClass !== 'ALL_CLASSES' &&
                      normalizeClassKey(attClass) === normalizeClassKey(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => setAttClass(cls)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cls}{' '}
                        <span className="font-mono tabular-nums text-slate-400">
                          ({classStudentCounts[cls] ?? 0})
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setAttClass('ALL_CLASSES')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      attClass === 'ALL_CLASSES'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Senior{' '}
                    <span className="font-mono tabular-nums text-slate-400">
                      ({students.length})
                    </span>
                  </button>
                </div>

                {subjects.length > 0 && myAssignedSubjects.length === 0 && user.role === 'teacher' && (
                  <p className="text-xs text-slate-500">
                    No subject explicitly assigned yet — showing all school subjects.
                  </p>
                )}
              </div>
            </div>

            {/* Roll-call toolbar + live counters */}
            <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  Class Roster:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {classStudents.length}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Present:{' '}
                  <strong className="font-mono tabular-nums text-emerald-700">
                    {draftSummary.Present}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Absent:{' '}
                  <strong className="font-mono tabular-nums text-red-700">
                    {draftSummary.Absent}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Late:{' '}
                  <strong className="font-mono tabular-nums text-amber-700">
                    {draftSummary.Late}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Excused:{' '}
                  <strong className="font-mono tabular-nums text-[#0F2D52]">
                    {draftSummary.Excused}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={attSearch}
                    onChange={(e) => setAttSearch(e.target.value)}
                    placeholder="Filter student..."
                    aria-label="Filter students in selected class"
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg w-44 focus:outline-none focus:border-[#0F2D52]"
                  />
                </div>
                <button
                  type="button"
                  disabled={classStudents.length === 0}
                  onClick={() => applyBulkStatus('Present')}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  disabled={classStudents.length === 0}
                  onClick={() => applyBulkStatus('Absent')}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark All Absent
                </button>
              </div>
            </div>

            {/* Class Student Roll-Call Table */}
            {classStudents.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  {students.length === 0
                    ? 'No student accounts are registered yet.'
                    : `No students are currently enrolled in ${
                        attClass === 'ALL_CLASSES' ? 'any Senior class' : attClass
                      }.`}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {students.length === 0
                    ? 'Once students register or are added by the Administrator under a Senior class (Senior 1–Senior 6), they will appear here for roll call.'
                    : 'Choose another Senior class tab above that has enrolled students, or switch to All Senior.'}
                </p>
                {students.length > 0 && attClass !== 'ALL_CLASSES' && (
                  <button
                    type="button"
                    onClick={() => setAttClass('ALL_CLASSES')}
                    className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    View All Senior Students ({students.length})
                  </button>
                )}
              </div>
            ) : visibleRollStudents.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No students in {attClass === 'ALL_CLASSES' ? 'Senior classes' : attClass} match “{attSearch}”.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-3">Student ID</th>
                      <th className="text-left font-medium px-5 py-3">Student Name</th>
                      <th className="text-left font-medium px-5 py-3">Class</th>
                      <th className="text-left font-medium px-5 py-3">Attendance Status</th>
                      <th className="text-left font-medium px-5 py-3">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRollStudents.map((st) => {
                      const current = attendanceDraft[st.id] ?? { status: 'Present', remarks: '' };
                      return (
                        <tr key={st.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {st.student_code}
                          </td>
                          <td className="px-5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                            {st.full_name}
                          </td>
                          <td className="px-5 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                            {st.class_name}
                          </td>
                          <td className="px-5 py-2.5">
                            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                              {(['Present', 'Absent', 'Late', 'Excused'] as StudentAttendanceStatus[]).map(
                                (statusOption) => {
                                  const isActive = current.status === statusOption;
                                  return (
                                    <button
                                      key={statusOption}
                                      type="button"
                                      onClick={() => updateStudentStatus(st.id, statusOption)}
                                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                        isActive
                                          ? statusStyles[statusOption].active
                                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                      }`}
                                    >
                                      {statusOption}
                                    </button>
                                  );
                                }
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-2.5 min-w-[180px]">
                            <input
                              type="text"
                              value={current.remarks}
                              onChange={(e) => updateStudentRemarks(st.id, e.target.value)}
                              placeholder="Optional note..."
                              maxLength={200}
                              className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0F2D52]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Subject: <span className="font-semibold text-slate-700">{effectiveAttSubject || 'Not selected'}</span> ·{' '}
                Class:{' '}
                <span className="font-semibold text-slate-700">
                  {attClass === 'ALL_CLASSES' ? 'All Senior Classes' : attClass}
                </span>{' '}
                · Date: <span className="font-mono text-slate-700">{attDate}</span>
              </p>

              <button
                type="submit"
                disabled={submitting || classStudents.length === 0 || !effectiveAttSubject}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarCheck className="w-4 h-4" />
                {submitting
                  ? 'Saving Attendance...'
                  : hasSavedSessionForCurrent
                  ? 'Update Class Attendance'
                  : 'Save Class Attendance'}
              </button>
            </div>
          </form>

          {/* Recorded Sessions Summary + Detailed History */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Saved Class Sessions ({recentSessions.length})
                </h2>
              </div>
              {recentSessions.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No attendance sessions saved yet. Mark students above and click Save Class Attendance.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                  {recentSessions.map((sess) => (
                    <div
                      key={sess.key}
                      className="px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {sess.subject_name} · {sess.class_name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                          {sess.date} · {sess.present}/{sess.total} present
                          {sess.absent > 0 ? ` · ${sess.absent} absent` : ''}
                          {sess.late > 0 ? ` · ${sess.late} late` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAttSubject(
                            subjectNames.includes(sess.subject_name) ? sess.subject_name : '__custom__'
                          );
                          if (!subjectNames.includes(sess.subject_name)) {
                            setCustomSubject(sess.subject_name);
                          }
                          setAttClass(sess.class_name);
                          setAttDate(sess.date);
                          setFeedback(null);
                          setError(null);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Attendance Records ({filteredAttendanceLogs.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={attLogFilterSubject}
                    onChange={(e) => setAttLogFilterSubject(e.target.value)}
                    aria-label="Filter attendance log by subject"
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="ALL">All Subjects</option>
                    {loggedSubjectNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={attLogFilterClass}
                    onChange={(e) => setAttLogFilterClass(e.target.value)}
                    aria-label="Filter attendance log by class"
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="ALL">All Classes</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={filteredAttendanceLogs.length === 0}
                    onClick={exportAttendanceCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>
              </div>

              {filteredAttendanceLogs.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No student attendance entries match the selected filters.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">Date</th>
                        <th className="text-left font-medium px-4 py-2.5">Student</th>
                        <th className="text-left font-medium px-4 py-2.5">Subject &amp; Class</th>
                        <th className="text-left font-medium px-4 py-2.5">Status</th>
                        <th className="text-right font-medium px-4 py-2.5">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAttendanceLogs.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {row.date}
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="text-xs font-semibold text-slate-900">
                              {row.student_name}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {row.student_code}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-700">
                            {row.subject_name} · {row.class_name}
                            {row.remarks ? (
                              <span className="block text-[11px] text-slate-500 truncate max-w-[180px]">
                                {row.remarks}
                              </span>
                            ) : null}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-xs font-semibold whitespace-nowrap ${
                              statusStyles[row.status]?.text ?? 'text-slate-700'
                            }`}
                          >
                            {row.status}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {(user.role === 'admin' ||
                              user.role === 'headteacher' ||
                              row.recorded_by === user.id) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAttendanceEntry(row.id)}
                                aria-label={`Delete attendance entry for ${row.student_name}`}
                                className="p-1 text-slate-400 hover:text-red-700 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MY TIMETABLE (Prepared by Director of Studies) */}
      {section === 'timetable' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[#0F2D52]">
                <CalendarClock className="w-4 h-4" />
                <h2 className="text-base font-semibold text-slate-900">
                  Official Teaching Timetable (Issued by Director of Studies)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {user.role === 'teacher'
                  ? `Published weekly teaching periods assigned to ${user.full_name}. Select Take Attendance on any period to open that class register.`
                  : 'Published teaching periods across school faculty prepared by the DOS.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {user.role !== 'teacher' && teacherUsers.length > 0 && (
                <select
                  value={timetableTeacherFilter}
                  onChange={(e) => setTimetableTeacherFilter(e.target.value)}
                  aria-label="Filter timetable by teacher"
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="ALL">All Teachers</option>
                  {teacherUsers.map((t) => (
                    <option key={t.id} value={String(t.id)}>
                      {t.full_name} ({t.student_code})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={timetableDayFilter}
                onChange={(e) => setTimetableDayFilter(e.target.value)}
                aria-label="Filter timetable by weekday"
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
                disabled={visibleTimetableEntries.length === 0}
                onClick={exportTeacherTimetableCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {visibleTimetableEntries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">
                No published timetable periods found yet.
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Once the Director of Studies (DOS) creates and publishes teaching periods for your
                account, your weekly schedule will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {WEEKDAYS.filter(
                (day) => timetableDayFilter === 'ALL' || day === timetableDayFilter
              ).map((day) => {
                const daySlots = visibleTimetableEntries.filter((e) => e.day_of_week === day);
                if (daySlots.length === 0) return null;
                return (
                  <div
                    key={day}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">{day}</h3>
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
                            <th className="text-left font-medium px-5 py-2.5">Class</th>
                            {user.role !== 'teacher' && (
                              <th className="text-left font-medium px-5 py-2.5">Teacher</th>
                            )}
                            <th className="text-left font-medium px-5 py-2.5">Room &amp; Notes</th>
                            <th className="text-right font-medium px-5 py-2.5">Action</th>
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
                              <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                                {slot.class_name}
                              </td>
                              {user.role !== 'teacher' && (
                                <td className="px-5 py-3 text-slate-700">{slot.teacher_name}</td>
                              )}
                              <td className="px-5 py-3 text-xs text-slate-600">
                                <span className="font-medium text-slate-800">{slot.room}</span>
                                {slot.notes ? ` · ${slot.notes}` : ''}
                              </td>
                              <td className="px-5 py-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleJumpToAttendanceFromPeriod(slot)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                                >
                                  <CalendarCheck className="w-3.5 h-3.5" />
                                  Take Attendance
                                </button>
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

      {/* SUBMIT REPORT TO DIRECTOR OF STUDIES (DOS) */}
      {section === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSubmitTeacherReport}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Submit Teaching &amp; Academic Report to DOS
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Send subject progress, term marks analysis, or syllabus reports directly to the
                  Director of Studies.
                </p>
              </div>
              <FileBarChart className="w-4 h-4 text-[#0F2D52] shrink-0 mt-0.5" />
            </div>

            {myResultStats && myResultStats.totalRecords > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  Your recorded marks:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {myResultStats.studentsAssessed} students
                  </span>
                  {myResultStats.averagePercentage !== null && (
                    <> · Avg {myResultStats.averagePercentage}%</>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRepAssessed(myResultStats.studentsAssessed);
                    if (myResultStats.averagePercentage !== null) {
                      setRepAvg(String(myResultStats.averagePercentage));
                    }
                    if (myResultStats.passRate !== null) {
                      setRepPassRate(String(myResultStats.passRate));
                    }
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-[#0F2D52] bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Auto-Fill Stats
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Academic Year
                </label>
                <input
                  type="text"
                  required
                  value={repYear}
                  onChange={(e) => setRepYear(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Academic Term
                </label>
                <input
                  type="text"
                  list="teacher-term-options"
                  required
                  value={repTerm}
                  onChange={(e) => setRepTerm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Senior Class</label>
                <input
                  type="text"
                  list="teacher-senior-classes"
                  required
                  value={repClass}
                  onChange={(e) => setRepClass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <select
                  value={repSubject}
                  onChange={(e) => setRepSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {subjectNames.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Report Type</label>
              <select
                value={repType}
                onChange={(e) => setRepType(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="Term Academic Report">Term Academic Report</option>
                <option value="Syllabus & Class Progress">Syllabus &amp; Class Progress</option>
                <option value="Attendance Summary">Attendance Summary</option>
                <option value="Assessment Analysis">Assessment Analysis</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Report Title <span className="text-red-700">*</span>
              </label>
              <input
                type="text"
                required
                value={repTitle}
                onChange={(e) => setRepTitle(e.target.value)}
                placeholder="e.g. Senior 5 Mathematics Term 1 Performance Report"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Students Assessed
                </label>
                <input
                  type="number"
                  min={0}
                  value={repAssessed}
                  onChange={(e) => setRepAssessed(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Class Avg (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={repAvg}
                  onChange={(e) => setRepAvg(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pass Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={repPassRate}
                  onChange={(e) => setRepPassRate(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Academic Progress &amp; Summary <span className="text-red-700">*</span>
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={repSummary}
                onChange={(e) => setRepSummary(e.target.value)}
                placeholder="Summarize syllabus coverage, student performance, and attendance..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Challenges &amp; Recommendations for DOS
              </label>
              <textarea
                rows={2}
                value={repChallenges}
                onChange={(e) => setRepChallenges(e.target.value)}
                placeholder="Topics requiring remedial support, lab equipment, or timetable needs..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting Report...' : 'Submit Report to DOS'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden h-fit">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                My Submitted Reports to DOS ({teacherReports.length})
              </h2>
            </div>

            {teacherReports.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                You have not submitted any reports to the Director of Studies yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
                {teacherReports.map((rep) => (
                  <div key={rep.id} className="p-6 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{rep.report_title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {rep.subject_name} · {rep.class_name} · {rep.academic_term} (
                          {rep.academic_year}) · {rep.report_type}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-semibold ${
                            rep.status === 'Reviewed by DOS' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {rep.status}
                        </span>
                        {rep.status === 'Submitted' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTeacherReport(rep.id)}
                            aria-label={`Delete ${rep.report_title}`}
                            className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-600 tabular-nums">
                      <span>Assessed: {rep.students_assessed}</span>
                      {rep.average_score !== null && <span>Avg: {rep.average_score}%</span>}
                      {rep.pass_rate !== null && <span>Pass Rate: {rep.pass_rate}%</span>}
                      <span className="text-slate-400">{rep.created_at.slice(0, 10)}</span>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">{rep.summary_notes}</p>
                    {rep.challenges_recommendations && (
                      <p className="text-xs text-slate-600">
                        <span className="font-medium text-slate-800">Recommendations:</span>{' '}
                        {rep.challenges_recommendations}
                      </p>
                    )}

                    {rep.status === 'Reviewed by DOS' && (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                        <span className="font-semibold">
                          DOS Feedback ({rep.reviewed_by || 'DOS'}):
                        </span>{' '}
                        {rep.dos_feedback || 'Report reviewed and accepted.'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <datalist id="teacher-senior-classes">
        {SENIOR_CLASSES.map((cls) => (
          <option key={cls} value={cls} />
        ))}
      </datalist>
      <datalist id="teacher-term-options">
        <option value="Term 1" />
        <option value="Term 2" />
        <option value="Term 3" />
      </datalist>
    </div>
  );
};

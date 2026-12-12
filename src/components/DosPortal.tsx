import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileBarChart,
  Pencil,
  Send,
  ShieldAlert,
  Sliders,
  Trash2,
} from 'lucide-react';
import { apiRequest, toCsv, triggerTextDownload } from '../lib/api';
import type {
  DayOfWeek,
  DosHeadteacherReport,
  DosOverview,
  ExamItem,
  NoteItem,
  QuizItem,
  StudyMode,
  StudySystemSettings,
  TeacherDosReport,
  TimetableEntry,
} from '../types';

export type DosSection = 'overview' | 'timetable' | 'study-control' | 'supervision' | 'reports';

interface DosPortalProps {
  token: string;
  section: DosSection;
  onChangeSection: (section: DosSection) => void;
  onDirectoryChanged?: () => void;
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

const DEFAULT_SUBJECT_OPTIONS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'Entrepreneurship',
  'English',
];

function normalizeClassKey(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const shortMatch = cleaned.match(/^(?:s|senior)\s*([1-6])$/i);
  if (shortMatch) return `senior ${shortMatch[1]}`;
  return cleaned;
}

export const DosPortal: React.FC<DosPortalProps> = ({
  token,
  section,
  onChangeSection,
  onDirectoryChanged,
}) => {
  const [overview, setOverview] = useState<DosOverview | null>(null);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Timetable Form state
  const [editingSlotId, setEditingSlotId] = useState<number | null>(null);
  const [ttTeacherId, setTtTeacherId] = useState<string>('');
  const [ttSubject, setTtSubject] = useState('Mathematics');
  const [ttCustomSubject, setTtCustomSubject] = useState('');
  const [ttClass, setTtClass] = useState('Senior 5');
  const [ttDay, setTtDay] = useState<DayOfWeek>('Monday');
  const [ttStart, setTtStart] = useState('08:00');
  const [ttEnd, setTtEnd] = useState('09:00');
  const [ttRoom, setTtRoom] = useState('Room 101');
  const [ttTerm, setTtTerm] = useState('Term 1');
  const [ttStatus, setTtStatus] = useState<'Published' | 'Draft'>('Published');
  const [ttNotes, setTtNotes] = useState('');

  // Timetable Filters & Term Batch Tools
  const [filterTerm, setFilterTerm] = useState<string>('ALL');
  const [filterTeacherId, setFilterTeacherId] = useState<string>('ALL');
  const [filterClass, setFilterClass] = useState<string>('ALL');
  const [filterDay, setFilterDay] = useState<string>('ALL');
  const [hasInitTerm, setHasInitTerm] = useState(false);
  const [copySourceTerm, setCopySourceTerm] = useState('Term 1');
  const [copyTargetTerm, setCopyTargetTerm] = useState('Term 2');
  const [copyTargetStatus, setCopyTargetStatus] = useState<'Draft' | 'Published'>('Draft');
  const [publishTermTarget, setPublishTermTarget] = useState('Term 1');

  // Study System Settings Form state
  const [studyForm, setStudyForm] = useState<StudySystemSettings>({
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
    updated_by: '',
  });

  // Curriculum Subject Form (DOS assignment)
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [subName, setSubName] = useState('');
  const [subCode, setSubCode] = useState('');
  const [subDept, setSubDept] = useState('Sciences');
  const [subClass, setSubClass] = useState('Senior 5');
  const [subTeacherId, setSubTeacherId] = useState<string>('');

  // Supervision sub-tab
  const [supervisionTab, setSupervisionTab] = useState<'subjects' | 'materials' | 'attendance'>(
    'subjects'
  );
  const [attTeacherId, setAttTeacherId] = useState<string>('');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState<'Present' | 'Late' | 'Absent' | 'On Leave'>('Present');
  const [attClasses, setAttClasses] = useState(4);
  const [attNotes, setAttNotes] = useState('');

  // Teacher -> DOS -> Headteacher Reports state
  const [teacherReports, setTeacherReports] = useState<TeacherDosReport[]>([]);
  const [dosReports, setDosReports] = useState<DosHeadteacherReport[]>([]);
  const [liveReportMetrics, setLiveReportMetrics] = useState<{
    academicYear: string;
    currentTerm: string;
    teacherReportsCount: number;
    reviewedTeacherReportsCount: number;
    studentsAssessed: number;
    schoolAverage: number | null;
    overallPassRate: number | null;
  } | null>(null);
  const [repTermFilter, setRepTermFilter] = useState('ALL');
  const [repStatusFilter, setRepStatusFilter] = useState<'ALL' | 'Submitted' | 'Reviewed by DOS'>('ALL');
  const [dosFeedbackDraft, setDosFeedbackDraft] = useState<Record<number, string>>({});
  const [reviewingReportId, setReviewingReportId] = useState<number | null>(null);

  const [dosRepYear, setDosRepYear] = useState('2026');
  const [dosRepTerm, setDosRepTerm] = useState('Term 1');
  const [dosRepCategory, setDosRepCategory] = useState('Term Study & Academic Report');
  const [dosRepTitle, setDosRepTitle] = useState('');
  const [dosRepTeacherCount, setDosRepTeacherCount] = useState('0');
  const [dosRepAverage, setDosRepAverage] = useState('');
  const [dosRepPassRate, setDosRepPassRate] = useState('');
  const [dosRepSummary, setDosRepSummary] = useState('');
  const [dosRepFindings, setDosRepFindings] = useState('');
  const [dosRepRecs, setDosRepRecs] = useState('');

  const loadDosData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dosRes, noteRes, quizRes, examRes, tRepRes, dRepRes] = await Promise.all([
        apiRequest<DosOverview>('/api/dos/overview', { token }),
        apiRequest<{ notes: NoteItem[] }>('/api/notes', { token }),
        apiRequest<{ quizzes: QuizItem[] }>('/api/quizzes', { token }),
        apiRequest<{ exams: ExamItem[] }>('/api/exams', { token }),
        apiRequest<{ reports: TeacherDosReport[] }>('/api/teacher-reports', { token }),
        apiRequest<{
          reports: DosHeadteacherReport[];
          liveMetrics: {
            academicYear: string;
            currentTerm: string;
            teacherReportsCount: number;
            reviewedTeacherReportsCount: number;
            studentsAssessed: number;
            schoolAverage: number | null;
            overallPassRate: number | null;
          };
        }>('/api/dos-reports', { token }),
      ]);
      setOverview(dosRes);
      setNotes(noteRes.notes);
      setQuizzes(quizRes.quizzes);
      setExams(examRes.exams);
      setTeacherReports(tRepRes.reports);
      setDosReports(dRepRes.reports);
      setLiveReportMetrics(dRepRes.liveMetrics);
      setStudyForm(dosRes.settings);
      if (!hasInitTerm) {
        setTtTerm(dosRes.settings.current_term || 'Term 1');
        setPublishTermTarget(dosRes.settings.current_term || 'Term 1');
        setDosRepYear(dosRes.settings.academic_year || '2026');
        setDosRepTerm(dosRes.settings.current_term || 'Term 1');
        setHasInitTerm(true);
      }

      if (dosRes.teachers.length > 0) {
        setTtTeacherId((prev) =>
          prev && dosRes.teachers.some((t) => String(t.id) === prev)
            ? prev
            : String(dosRes.teachers[0].id)
        );
        setAttTeacherId((prev) =>
          prev && dosRes.teachers.some((t) => String(t.id) === prev)
            ? prev
            : String(dosRes.teachers[0].id)
        );
      }
      if (dosRes.subjects.length > 0 && !editingSlotId) {
        setTtSubject((prev) =>
          dosRes.subjects.some((s) => s.name === prev) ? prev : dosRes.subjects[0].name
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load DOS workspace.');
    } finally {
      setLoading(false);
    }
  }, [token, editingSlotId, hasInitTerm]);

  useEffect(() => {
    loadDosData();
  }, [loadDosData]);

  const teachers = overview?.teachers ?? [];
  const subjects = overview?.subjects ?? [];
  const timetables = overview?.timetables ?? [];

  const subjectNameOptions = useMemo(() => {
    if (subjects.length > 0) return subjects.map((s) => s.name);
    return DEFAULT_SUBJECT_OPTIONS;
  }, [subjects]);

  const effectiveTtSubject =
    ttSubject === '__custom__' ? ttCustomSubject.trim() : ttSubject;

  const availableTerms = useMemo(() => {
    const terms = new Set<string>(['Term 1', 'Term 2', 'Term 3']);
    if (overview?.settings.current_term) terms.add(overview.settings.current_term);
    for (const entry of timetables) {
      if (entry.academic_term) terms.add(entry.academic_term);
    }
    return Array.from(terms);
  }, [timetables, overview?.settings.current_term]);

  const filteredTimetables = useMemo(() => {
    return timetables.filter((entry) => {
      if (
        filterTerm !== 'ALL' &&
        entry.academic_term.trim().toLowerCase() !== filterTerm.trim().toLowerCase()
      ) {
        return false;
      }
      if (filterTeacherId !== 'ALL' && String(entry.teacher_id) !== filterTeacherId) {
        return false;
      }
      if (
        filterClass !== 'ALL' &&
        normalizeClassKey(entry.class_name) !== normalizeClassKey(filterClass)
      ) {
        return false;
      }
      if (filterDay !== 'ALL' && entry.day_of_week !== filterDay) {
        return false;
      }
      return true;
    });
  }, [timetables, filterTerm, filterTeacherId, filterClass, filterDay]);

  const groupedByDay = useMemo(() => {
    const groups = new Map<DayOfWeek, TimetableEntry[]>();
    for (const day of WEEKDAYS) groups.set(day, []);
    for (const item of filteredTimetables) {
      const list = groups.get(item.day_of_week);
      if (list) list.push(item);
    }
    return groups;
  }, [filteredTimetables]);

  async function handleSaveTimetable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!ttTeacherId) {
      setError('Please select a teacher before saving a timetable period.');
      return;
    }
    if (!effectiveTtSubject) {
      setError('Please select or enter a subject.');
      return;
    }

    setSaving(true);
    try {
      const matchedSub = subjects.find(
        (s) => s.name.toLowerCase() === effectiveTtSubject.toLowerCase()
      );
      const payload = {
        teacher_id: Number(ttTeacherId),
        subject_id: matchedSub?.id ?? null,
        subject_name: effectiveTtSubject,
        class_name: ttClass,
        day_of_week: ttDay,
        start_time: ttStart,
        end_time: ttEnd,
        room: ttRoom,
        academic_term: ttTerm,
        notes: ttNotes,
        status: ttStatus,
      };

      if (editingSlotId) {
        await apiRequest(`/api/timetables/${editingSlotId}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        setFeedback('Timetable period updated and synced to teacher schedule.');
      } else {
        await apiRequest('/api/timetables', {
          method: 'POST',
          token,
          body: payload,
        });
        setFeedback('Timetable period added and published to teacher timetable.');
      }

      setEditingSlotId(null);
      setTtNotes('');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save timetable period.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleSlotStatus(entry: TimetableEntry) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/timetables/${entry.id}`, {
        method: 'PUT',
        token,
        body: {
          teacher_id: entry.teacher_id,
          subject_id: entry.subject_id,
          subject_name: entry.subject_name,
          class_name: entry.class_name,
          day_of_week: entry.day_of_week,
          start_time: entry.start_time,
          end_time: entry.end_time,
          room: entry.room,
          academic_term: entry.academic_term,
          notes: entry.notes,
          status: entry.status === 'Published' ? 'Draft' : 'Published',
        },
      });
      setFeedback(
        entry.status === 'Published'
          ? 'Timetable period moved to Draft.'
          : 'Timetable period published to teacher.'
      );
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update timetable status.');
    }
  }

  async function handleDeleteTimetable(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/timetables/${id}`, { method: 'DELETE', token });
      setFeedback('Timetable period deleted.');
      if (editingSlotId === id) setEditingSlotId(null);
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete timetable period.');
    }
  }

  function startEditTimetable(entry: TimetableEntry) {
    setEditingSlotId(entry.id);
    setTtTeacherId(String(entry.teacher_id));
    if (subjectNameOptions.includes(entry.subject_name)) {
      setTtSubject(entry.subject_name);
      setTtCustomSubject('');
    } else {
      setTtSubject('__custom__');
      setTtCustomSubject(entry.subject_name);
    }
    setTtClass(entry.class_name);
    setTtDay(entry.day_of_week);
    setTtStart(entry.start_time);
    setTtEnd(entry.end_time);
    setTtRoom(entry.room);
    setTtTerm(entry.academic_term);
    setTtStatus(entry.status);
    setTtNotes(entry.notes);
    setFeedback(null);
    setError(null);
  }

  async function handlePublishTermDrafts() {
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ updatedCount: number; academic_term: string }>(
        '/api/timetables/term-action',
        {
          method: 'POST',
          token,
          body: { action: 'publish_term', academic_term: publishTermTarget },
        }
      );
      setFeedback(
        `Published ${res.updatedCount} draft period${res.updatedCount === 1 ? '' : 's'} for ${res.academic_term}.`
      );
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish term drafts.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyTermTimetable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const res = await apiRequest<{
        createdCount: number;
        source_term: string;
        target_term: string;
        status: string;
      }>('/api/timetables/term-action', {
        method: 'POST',
        token,
        body: {
          action: 'copy_term',
          source_term: copySourceTerm,
          target_term: copyTargetTerm,
          target_status: copyTargetStatus,
        },
      });
      setFilterTerm(res.target_term);
      setTtTerm(res.target_term);
      setFeedback(
        `Copied ${res.createdCount} periods from ${res.source_term} to ${res.target_term} (${res.status}).`
      );
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to copy term timetable.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveStudySettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: StudySystemSettings }>('/api/study-settings', {
        method: 'PUT',
        token,
        body: studyForm,
      });
      setStudyForm(res.settings);
      setFeedback('School study system rules and academic calendar saved.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save study system settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSubject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const payload = {
        name: subName,
        code: subCode,
        department: subDept,
        class_name: subClass,
        teacher_id: subTeacherId ? Number(subTeacherId) : null,
      };
      if (editingSubjectId) {
        await apiRequest(`/api/subjects/${editingSubjectId}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        setFeedback('Subject and teacher assignment updated.');
      } else {
        await apiRequest('/api/subjects', { method: 'POST', token, body: payload });
        setFeedback('Subject added to school curriculum.');
      }
      setEditingSubjectId(null);
      setSubName('');
      setSubCode('');
      setSubDept('Sciences');
      setSubClass('Senior 5');
      setSubTeacherId('');
      onDirectoryChanged?.();
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save subject.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSubject(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/subjects/${id}`, { method: 'DELETE', token });
      setFeedback('Subject removed.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete subject.');
    }
  }

  async function handleDeleteMaterial(kind: 'notes' | 'quizzes' | 'exams', id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/${kind}/${id}`, { method: 'DELETE', token });
      setFeedback('Academic item removed by DOS supervision.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove academic item.');
    }
  }

  async function handleLogTeacherAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await apiRequest('/api/reports/attendance', {
        method: 'POST',
        token,
        body: {
          teacher_id: Number(attTeacherId),
          date: attDate,
          status: attStatus,
          classes_taught: attClasses,
          notes: attNotes,
        },
      });
      setAttNotes('');
      setFeedback('Teacher teaching session attendance logged.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log teacher attendance.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewTeacherReport(reportId: number) {
    setError(null);
    setFeedback(null);
    setReviewingReportId(reportId);
    try {
      await apiRequest(`/api/teacher-reports/${reportId}/review`, {
        method: 'PATCH',
        token,
        body: { dos_feedback: dosFeedbackDraft[reportId] ?? '' },
      });
      setFeedback('Teacher report marked as reviewed by DOS.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review teacher report.');
    } finally {
      setReviewingReportId(null);
    }
  }

  function handleLoadLiveDosMetrics() {
    if (!liveReportMetrics) return;
    setDosRepYear(liveReportMetrics.academicYear || '2026');
    setDosRepTerm(liveReportMetrics.currentTerm || 'Term 1');
    setDosRepTeacherCount(String(liveReportMetrics.teacherReportsCount));
    if (liveReportMetrics.schoolAverage !== null) {
      setDosRepAverage(String(liveReportMetrics.schoolAverage));
    }
    if (liveReportMetrics.overallPassRate !== null) {
      setDosRepPassRate(String(liveReportMetrics.overallPassRate));
    }
    if (!dosRepTitle.trim()) {
      setDosRepTitle(`${liveReportMetrics.currentTerm} ${liveReportMetrics.academicYear} Academic & Study Report`);
    }
  }

  async function handleSubmitDosReport(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await apiRequest('/api/dos-reports', {
        method: 'POST',
        token,
        body: {
          academic_year: dosRepYear,
          academic_term: dosRepTerm,
          report_category: dosRepCategory,
          report_title: dosRepTitle,
          total_teacher_reports: Number(dosRepTeacherCount) || 0,
          school_average: dosRepAverage.trim() === '' ? null : Number(dosRepAverage),
          overall_pass_rate: dosRepPassRate.trim() === '' ? null : Number(dosRepPassRate),
          executive_summary: dosRepSummary,
          key_findings: dosRepFindings,
          recommendations: dosRepRecs,
        },
      });
      setDosRepTitle('');
      setDosRepSummary('');
      setDosRepFindings('');
      setDosRepRecs('');
      setFeedback('DOS report compiled and submitted to the Headteacher.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report to Headteacher.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDosReport(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/dos-reports/${id}`, { method: 'DELETE', token });
      setFeedback('DOS report removed.');
      await loadDosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete DOS report.');
    }
  }

  const filteredTeacherReports = useMemo(() => {
    return teacherReports.filter((r) => {
      if (
        repTermFilter !== 'ALL' &&
        r.academic_term.trim().toLowerCase() !== repTermFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (repStatusFilter !== 'ALL' && r.status !== repStatusFilter) return false;
      return true;
    });
  }, [teacherReports, repTermFilter, repStatusFilter]);

  function exportTeacherReportsCsv() {
    const csv = toCsv(
      [
        'Term',
        'Year',
        'Teacher',
        'Code',
        'Class',
        'Subject',
        'Title',
        'Type',
        'Assessed',
        'Average %',
        'Pass Rate %',
        'Status',
        'DOS Feedback',
      ],
      filteredTeacherReports.map((r) => [
        r.academic_term,
        r.academic_year,
        r.teacher_name,
        r.teacher_code,
        r.class_name,
        r.subject_name,
        r.report_title,
        r.report_type,
        r.students_assessed,
        r.average_score ?? '',
        r.pass_rate ?? '',
        r.status,
        r.dos_feedback,
      ])
    );
    triggerTextDownload(csv, 'dos_received_teacher_reports.csv', 'text/csv;charset=utf-8');
  }

  function exportTimetableCsv() {
    const csv = toCsv(
      ['Day', 'Start', 'End', 'Teacher', 'Subject', 'Class', 'Room', 'Term', 'Status', 'Notes'],
      filteredTimetables.map((t) => [
        t.day_of_week,
        t.start_time,
        t.end_time,
        t.teacher_name,
        t.subject_name,
        t.class_name,
        t.room,
        t.academic_term,
        t.status,
        t.notes,
      ])
    );
    triggerTextDownload(csv, 'dos_master_timetable.csv', 'text/csv;charset=utf-8');
  }

  const publishedPeriodsCount = timetables.filter((t) => t.status === 'Published').length;
  const pendingTeacherReportsCount = teacherReports.filter((r) => r.status === 'Submitted').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Director of Studies (DOS) Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Prepare teacher timetables, review teacher reports, submit reports to the Headteacher,
            and control the school study system.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['overview', 'DOS Overview'],
              ['timetable', 'Teacher Timetables'],
              ['study-control', 'Study System Control'],
              ['supervision', 'Curriculum & Supervision'],
              ['reports', 'Teacher & HT Reports'],
            ] as Array<[DosSection, string]>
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

      {feedback && (
        <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {loading || !overview ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <>
          {/* DOS OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Scheduled Periods</span>
                      <CalendarClock className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {publishedPeriodsCount}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Across {teachers.length} teaching staff
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('timetable')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    Prepare Timetables
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Study System Status</span>
                      <Sliders className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-lg font-bold text-slate-900">
                      {overview.settings.study_mode}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                      {overview.settings.current_term} {overview.settings.academic_year} · Pass{' '}
                      {overview.settings.pass_mark_percent}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('study-control')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    Control Study System
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Academic Materials</span>
                      <BookOpen className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {overview.notesCount + overview.quizzesCount + overview.examsCount}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                      {overview.notesCount} notes · {overview.quizzesCount} quizzes ·{' '}
                      {overview.examsCount} exams
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('supervision')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    Supervise Curriculum
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-xs font-medium">Teacher &amp; HT Reports</span>
                      <FileBarChart className="w-4 h-4 text-[#0F2D52]" />
                    </div>
                    <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                      {teacherReports.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                      {pendingTeacherReportsCount} awaiting review · {dosReports.length} sent to HT
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('reports')}
                    className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    Review &amp; Submit Reports
                  </button>
                </div>
              </div>

              {overview.settings.dos_directive && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">
                      Active Academic Circular (Visible to Teachers &amp; Students)
                    </p>
                    <p className="mt-1.5 text-sm text-slate-900 leading-relaxed">
                      {overview.settings.dos_directive}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSection('study-control')}
                    className="px-4 py-2 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Update Circular
                  </button>
                </div>
              )}

              {/* Teacher Workload & Timetable Coverage */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    Faculty Teaching Load &amp; Timetable Coverage
                  </h2>
                  <button
                    type="button"
                    onClick={() => onChangeSection('timetable')}
                    className="text-xs font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                  >
                    Open Timetable Builder
                  </button>
                </div>
                {overview.teacherDelivery.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No teachers registered yet. Once teachers register, you can assign subjects and
                    prepare their timetables here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Teacher</th>
                          <th className="text-right font-medium px-6 py-3">Subjects</th>
                          <th className="text-right font-medium px-6 py-3">Weekly Periods</th>
                          <th className="text-right font-medium px-6 py-3">Notes</th>
                          <th className="text-right font-medium px-6 py-3">Quizzes</th>
                          <th className="text-right font-medium px-6 py-3">Exams</th>
                          <th className="text-right font-medium px-6 py-3">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.teacherDelivery.map((t) => (
                          <tr key={t.teacher_id} className="hover:bg-slate-50">
                            <td className="px-6 py-3.5">
                              <p className="font-medium text-slate-900">{t.full_name}</p>
                              <p className="text-xs text-slate-500">
                                {t.student_code} · {t.email}
                                {t.phone ? ` · ${t.phone}` : ''}
                              </p>
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                              {t.subjects_count}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-[#0F2D52]">
                              {t.timetable_periods}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                              {t.notes_count}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                              {t.quizzes_count}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                              {t.exams_count}
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setTtTeacherId(String(t.teacher_id));
                                  setFilterTeacherId(String(t.teacher_id));
                                  onChangeSection('timetable');
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap cursor-pointer"
                              >
                                Prepare Timetable
                              </button>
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

          {/* TEACHER TIMETABLE BUILDER */}
          {section === 'timetable' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveTimetable}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingSlotId ? 'Edit Timetable Period' : 'Prepare Teacher Timetable'}
                  </h2>
                  {editingSlotId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSlotId(null);
                        setTtNotes('');
                      }}
                      className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="dos-tt-teacher"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Assign Teacher
                  </label>
                  <select
                    id="dos-tt-teacher"
                    required
                    value={ttTeacherId}
                    onChange={(e) => setTtTeacherId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {teachers.length === 0 ? (
                      <option value="">No registered teachers yet</option>
                    ) : (
                      teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.full_name} ({t.student_code})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="dos-tt-subject"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Subject
                    </label>
                    <select
                      id="dos-tt-subject"
                      value={ttSubject}
                      onChange={(e) => setTtSubject(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {subjectNameOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                      <option value="__custom__">Other Subject</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="dos-tt-class"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Senior Class
                    </label>
                    <input
                      id="dos-tt-class"
                      type="text"
                      list="dos-senior-classes"
                      required
                      value={ttClass}
                      onChange={(e) => setTtClass(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {ttSubject === '__custom__' && (
                  <div>
                    <label
                      htmlFor="dos-tt-custom-subject"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Custom Subject Name
                    </label>
                    <input
                      id="dos-tt-custom-subject"
                      type="text"
                      required
                      value={ttCustomSubject}
                      onChange={(e) => setTtCustomSubject(e.target.value)}
                      placeholder="e.g. Geography"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="dos-tt-day"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Day of Week
                    </label>
                    <select
                      id="dos-tt-day"
                      value={ttDay}
                      onChange={(e) => setTtDay(e.target.value as DayOfWeek)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {WEEKDAYS.map((day) => (
                        <option key={day} value={day}>
                          {day}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="dos-tt-room"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Classroom / Lab
                    </label>
                    <input
                      id="dos-tt-room"
                      type="text"
                      value={ttRoom}
                      onChange={(e) => setTtRoom(e.target.value)}
                      placeholder="Room 101"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="dos-tt-start"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Start Time
                    </label>
                    <input
                      id="dos-tt-start"
                      type="time"
                      required
                      value={ttStart}
                      onChange={(e) => setTtStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="dos-tt-end"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      End Time
                    </label>
                    <input
                      id="dos-tt-end"
                      type="time"
                      required
                      value={ttEnd}
                      onChange={(e) => setTtEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="dos-tt-term"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Academic Term
                    </label>
                    <input
                      id="dos-tt-term"
                      type="text"
                      list="dos-term-options"
                      required
                      value={ttTerm}
                      onChange={(e) => setTtTerm(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="dos-tt-status"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Visibility
                    </label>
                    <select
                      id="dos-tt-status"
                      value={ttStatus}
                      onChange={(e) => setTtStatus(e.target.value as 'Published' | 'Draft')}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="Published">Published (Live)</option>
                      <option value="Draft">Draft (DOS Only)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="dos-tt-notes"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Lesson Instructions (Optional)
                  </label>
                  <input
                    id="dos-tt-notes"
                    type="text"
                    value={ttNotes}
                    onChange={(e) => setTtNotes(e.target.value)}
                    placeholder="e.g. Lab practical session"
                    maxLength={200}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || teachers.length === 0}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving
                    ? 'Saving Period...'
                    : editingSlotId
                    ? 'Update Timetable Period'
                    : 'Add to Teacher Timetable'}
                </button>
              </form>

              <div className="lg:col-span-8 space-y-6">
                {/* Term Timetable Tools */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 xl:grid-cols-12 gap-4 items-end">
                  <div className="xl:col-span-5 flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Publish Term Drafts
                      </label>
                      <select
                        value={publishTermTarget}
                        onChange={(e) => setPublishTermTarget(e.target.value)}
                        aria-label="Select term to publish drafts"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {availableTerms.map((term) => (
                          <option key={term} value={term}>
                            {term}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handlePublishTermDrafts}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Publish Term
                    </button>
                  </div>

                  <form
                    onSubmit={handleCopyTermTimetable}
                    className="xl:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end"
                  >
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        From Term
                      </label>
                      <select
                        value={copySourceTerm}
                        onChange={(e) => setCopySourceTerm(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {availableTerms.map((term) => (
                          <option key={term} value={term}>
                            {term}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Copy To Term
                      </label>
                      <input
                        type="text"
                        list="dos-term-options"
                        required
                        value={copyTargetTerm}
                        onChange={(e) => setCopyTargetTerm(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Initial Status
                      </label>
                      <select
                        value={copyTargetStatus}
                        onChange={(e) =>
                          setCopyTargetStatus(e.target.value as 'Draft' | 'Published')
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Draft">Draft</option>
                        <option value="Published">Published</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-3 py-1.5 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      Copy Term
                    </button>
                  </form>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Master School Timetable ({filteredTimetables.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Create term timetables, click any period pencil icon to update it, and
                        publish when ready.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={filterTerm}
                        onChange={(e) => setFilterTerm(e.target.value)}
                        aria-label="Filter timetable by term"
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="ALL">All Terms</option>
                        {availableTerms.map((term) => (
                          <option key={term} value={term}>
                            {term}
                          </option>
                        ))}
                      </select>

                      <select
                        value={filterTeacherId}
                        onChange={(e) => setFilterTeacherId(e.target.value)}
                        aria-label="Filter timetable by teacher"
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="ALL">All Teachers</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.full_name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={filterClass}
                        onChange={(e) => setFilterClass(e.target.value)}
                        aria-label="Filter timetable by class"
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="ALL">All Senior Classes</option>
                        {SENIOR_CLASSES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>

                      <select
                        value={filterDay}
                        onChange={(e) => setFilterDay(e.target.value)}
                        aria-label="Filter timetable by day"
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="ALL">All Days</option>
                        {WEEKDAYS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={filteredTimetables.length === 0}
                        onClick={exportTimetableCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                      </button>
                    </div>
                  </div>

                  {filteredTimetables.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                      No timetable periods match your filters. Use the form on the left to assign a
                      teacher’s weekly class periods.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {WEEKDAYS.filter((day) => (groupedByDay.get(day)?.length ?? 0) > 0).map(
                        (day) => {
                          const entries = groupedByDay.get(day) ?? [];
                          return (
                            <div key={day}>
                              <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                                <h3 className="text-xs font-semibold text-slate-700">{day}</h3>
                                <span className="text-xs font-mono text-slate-500 tabular-nums">
                                  {entries.length} period{entries.length === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                  <tbody className="divide-y divide-slate-100">
                                    {entries.map((item) => (
                                      <tr key={item.id} className="hover:bg-slate-50/70">
                                        <td className="px-6 py-3 font-mono text-xs font-semibold text-[#0F2D52] whitespace-nowrap tabular-nums w-32">
                                          {item.start_time} – {item.end_time}
                                        </td>
                                        <td className="px-4 py-3">
                                          <p className="font-medium text-slate-900">
                                            {item.subject_name} · {item.class_name}
                                          </p>
                                          <p className="text-xs text-slate-500">
                                            {item.teacher_name} · {item.academic_term}
                                            {item.room ? ` · ${item.room}` : ''}
                                            {item.notes ? ` · ${item.notes}` : ''}
                                          </p>
                                        </td>
                                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                                          <button
                                            type="button"
                                            onClick={() => handleToggleSlotStatus(item)}
                                            className={`font-semibold cursor-pointer ${
                                              item.status === 'Published'
                                                ? 'text-emerald-700 hover:underline'
                                                : 'text-amber-700 hover:underline'
                                            }`}
                                          >
                                            {item.status}
                                          </button>
                                        </td>
                                        <td className="px-6 py-3 text-right whitespace-nowrap">
                                          <button
                                            type="button"
                                            onClick={() => startEditTimetable(item)}
                                            aria-label={`Edit ${item.subject_name} period`}
                                            className="p-1.5 text-slate-500 hover:text-[#0F2D52] cursor-pointer"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteTimetable(item.id)}
                                            aria-label={`Delete ${item.subject_name} period`}
                                            className="p-1.5 text-slate-500 hover:text-red-700 ml-1 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          );
                        }
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STUDY SYSTEM CONTROL */}
          {section === 'study-control' && (
            <form
              onSubmit={handleSaveStudySettings}
              className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 max-w-4xl"
            >
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Study System Configuration &amp; Academic Controls
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Control the school study schedule, active academic term, grading pass mark, and
                  publishing permissions enforced across Teacher and Student portals.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="study-year"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Academic Year
                  </label>
                  <input
                    id="study-year"
                    type="text"
                    required
                    value={studyForm.academic_year}
                    onChange={(e) =>
                      setStudyForm((prev) => ({ ...prev, academic_year: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="study-term"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Current Term
                  </label>
                  <select
                    id="study-term"
                    value={studyForm.current_term}
                    onChange={(e) =>
                      setStudyForm((prev) => ({ ...prev, current_term: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Term 1">Term 1</option>
                    <option value="Term 2">Term 2</option>
                    <option value="Term 3">Term 3</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="study-mode"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Study System Mode
                  </label>
                  <select
                    id="study-mode"
                    value={studyForm.study_mode}
                    onChange={(e) =>
                      setStudyForm((prev) => ({
                        ...prev,
                        study_mode: e.target.value as StudyMode,
                      }))
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Regular Classes">Regular Classes</option>
                    <option value="Revision Week">Revision Week</option>
                    <option value="Examination Period">Examination Period</option>
                    <option value="Holiday / Suspended">Holiday / Suspended</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="study-passmark"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Pass Mark Threshold (%)
                  </label>
                  <input
                    id="study-passmark"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={studyForm.pass_mark_percent}
                    onChange={(e) =>
                      setStudyForm((prev) => ({
                        ...prev,
                        pass_mark_percent: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="study-start"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Daily Study Start Time
                  </label>
                  <input
                    id="study-start"
                    type="time"
                    required
                    value={studyForm.daily_start_time}
                    onChange={(e) =>
                      setStudyForm((prev) => ({ ...prev, daily_start_time: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="study-end"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Daily Study End Time
                  </label>
                  <input
                    id="study-end"
                    type="time"
                    required
                    value={studyForm.daily_end_time}
                    onChange={(e) =>
                      setStudyForm((prev) => ({ ...prev, daily_end_time: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Academic Portal Controls (Enforced Live)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studyForm.allow_note_uploads}
                      onChange={(e) =>
                        setStudyForm((prev) => ({
                          ...prev,
                          allow_note_uploads: e.target.checked,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-900">
                        Allow Teacher Note Uploads
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Uncheck to pause new study note uploads during examinations.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studyForm.allow_quiz_publishing}
                      onChange={(e) =>
                        setStudyForm((prev) => ({
                          ...prev,
                          allow_quiz_publishing: e.target.checked,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-900">
                        Allow Teacher Quiz Publishing
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Controls whether teachers can publish new interactive quizzes.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studyForm.allow_exam_publishing}
                      onChange={(e) =>
                        setStudyForm((prev) => ({
                          ...prev,
                          allow_exam_publishing: e.target.checked,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-900">
                        Allow Teacher Exam Publishing
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Controls exam paper uploads to the Student Examination Portal.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studyForm.allow_online_quiz_submissions}
                      onChange={(e) =>
                        setStudyForm((prev) => ({
                          ...prev,
                          allow_online_quiz_submissions: e.target.checked,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-900">
                        Allow Student Online Quiz Submissions
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Pause online quiz attempts outside scheduled study hours.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label
                  htmlFor="study-directive"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  DOS Academic Circular / Directive (Shown to Teachers &amp; Students)
                </label>
                <textarea
                  id="study-directive"
                  rows={3}
                  maxLength={500}
                  value={studyForm.dos_directive}
                  onChange={(e) =>
                    setStudyForm((prev) => ({ ...prev, dos_directive: e.target.value }))
                  }
                  placeholder="e.g. All Senior 1–Senior 6 classes follow the revised Term 1 morning timetable. Attendance must be recorded in every period."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <p className="text-xs text-slate-500">
                  {studyForm.updated_at
                    ? `Last updated by ${studyForm.updated_by} (${studyForm.updated_at.slice(0, 10)})`
                    : 'Using default study system settings'}
                </p>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? 'Saving Study Controls...' : 'Save Study System Settings'}
                </button>
              </div>
            </form>
          )}

          {/* CURRICULUM & SUPERVISION */}
          {section === 'supervision' && (
            <div className="space-y-6">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                {(
                  [
                    ['subjects', 'Subjects & Teacher Assignment'],
                    ['materials', 'Study Materials Moderation'],
                    ['attendance', 'Log Teacher Session Attendance'],
                  ] as Array<['subjects' | 'materials' | 'attendance', string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSupervisionTab(key)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      supervisionTab === key
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {supervisionTab === 'subjects' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleSaveSubject}
                    className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-slate-900">
                        {editingSubjectId ? 'Edit Subject Assignment' : 'Assign Subject to Teacher'}
                      </h2>
                      {editingSubjectId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSubjectId(null);
                            setSubName('');
                            setSubCode('');
                            setSubDept('Sciences');
                            setSubClass('Senior 5');
                            setSubTeacherId('');
                          }}
                          className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Subject Name
                      </label>
                      <input
                        type="text"
                        required
                        value={subName}
                        onChange={(e) => setSubName(e.target.value)}
                        placeholder="e.g. Biology"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                        <input
                          type="text"
                          value={subCode}
                          onChange={(e) => setSubCode(e.target.value)}
                          placeholder="BIO-501"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Class</label>
                        <input
                          type="text"
                          list="dos-senior-classes"
                          required
                          value={subClass}
                          onChange={(e) => setSubClass(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Department
                      </label>
                      <input
                        type="text"
                        required
                        value={subDept}
                        onChange={(e) => setSubDept(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Assigned Teacher
                      </label>
                      <select
                        value={subTeacherId}
                        onChange={(e) => setSubTeacherId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="">Unassigned</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.full_name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      {editingSubjectId ? 'Save Subject Assignment' : 'Add Subject'}
                    </button>
                  </form>

                  <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-base font-semibold text-slate-900">
                        Curriculum Subjects ({subjects.length})
                      </h2>
                    </div>
                    {subjects.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        No curriculum subjects configured yet. Add your first subject on the left.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="text-left font-medium px-5 py-3">Code</th>
                              <th className="text-left font-medium px-5 py-3">Subject</th>
                              <th className="text-left font-medium px-5 py-3">Department</th>
                              <th className="text-left font-medium px-5 py-3">Teacher</th>
                              <th className="text-right font-medium px-5 py-3">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {subjects.map((sub) => (
                              <tr key={sub.id} className="hover:bg-slate-50">
                                <td className="px-5 py-3 font-mono text-xs text-slate-600">
                                  {sub.code}
                                </td>
                                <td className="px-5 py-3 font-medium text-slate-900">
                                  {sub.name} ·{' '}
                                  <span className="text-xs text-slate-500">{sub.class_name}</span>
                                </td>
                                <td className="px-5 py-3 text-slate-600">{sub.department}</td>
                                <td className="px-5 py-3 text-slate-600">
                                  {sub.teacher_name || 'Unassigned'}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSubjectId(sub.id);
                                      setSubName(sub.name);
                                      setSubCode(sub.code);
                                      setSubDept(sub.department);
                                      setSubClass(sub.class_name);
                                      setSubTeacherId(sub.teacher_id ? String(sub.teacher_id) : '');
                                    }}
                                    aria-label={`Edit ${sub.name}`}
                                    className="p-1.5 text-slate-500 hover:text-[#0F2D52] cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSubject(sub.id)}
                                    aria-label={`Delete ${sub.name}`}
                                    className="p-1.5 text-slate-500 hover:text-red-700 ml-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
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

              {supervisionTab === 'materials' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Study Notes ({notes.length})
                      </h3>
                    </div>
                    {notes.length === 0 ? (
                      <div className="p-6 text-xs text-slate-500">No study notes published yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                        {notes.map((n) => (
                          <div key={n.id} className="px-5 py-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {n.title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {n.subject_name} · {n.class_name} · {n.uploader_name}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteMaterial('notes', n.id)}
                              aria-label={`Delete note ${n.title}`}
                              className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Quizzes ({quizzes.length})
                      </h3>
                    </div>
                    {quizzes.length === 0 ? (
                      <div className="p-6 text-xs text-slate-500">No quizzes published yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                        {quizzes.map((q) => (
                          <div key={q.id} className="px-5 py-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {q.title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {q.subject_name} · {q.class_name} · {q.uploader_name}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteMaterial('quizzes', q.id)}
                              aria-label={`Delete quiz ${q.title}`}
                              className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Examinations ({exams.length})
                      </h3>
                    </div>
                    {exams.length === 0 ? (
                      <div className="p-6 text-xs text-slate-500">No examinations scheduled yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                        {exams.map((ex) => (
                          <div key={ex.id} className="px-5 py-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {ex.title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {ex.subject_name} · {ex.class_name} · {ex.exam_date}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteMaterial('exams', ex.id)}
                              aria-label={`Delete exam ${ex.title}`}
                              className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {supervisionTab === 'attendance' && (
                <form
                  onSubmit={handleLogTeacherAttendance}
                  className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">
                    Record Teacher Teaching Session Attendance
                  </h2>
                  <p className="text-xs text-slate-500">
                    Log whether a teacher attended their scheduled timetable classes.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Teacher</label>
                      <select
                        required
                        value={attTeacherId}
                        onChange={(e) => setAttTeacherId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                      <input
                        type="date"
                        required
                        value={attDate}
                        onChange={(e) => setAttDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                      <select
                        value={attStatus}
                        onChange={(e) =>
                          setAttStatus(e.target.value as 'Present' | 'Late' | 'Absent' | 'On Leave')
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Present">Present</option>
                        <option value="Late">Late</option>
                        <option value="Absent">Absent</option>
                        <option value="On Leave">On Leave</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Periods Taught
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={12}
                        value={attClasses}
                        onChange={(e) => setAttClasses(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Supervision Notes
                    </label>
                    <input
                      type="text"
                      value={attNotes}
                      onChange={(e) => setAttNotes(e.target.value)}
                      placeholder="Optional observation..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving || teachers.length === 0}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Logging...' : 'Log Teacher Attendance'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TEACHER REPORTS RECEIVED & SUBMIT REPORT TO HEADTEACHER */}
          {section === 'reports' && (
            <div className="space-y-8">
              {/* Part 1: Teacher Reports Received */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Academic Reports Received from Teachers ({filteredTeacherReports.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Review class progress, pass rates, and challenges submitted by teaching staff.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={repTermFilter}
                      onChange={(e) => setRepTermFilter(e.target.value)}
                      aria-label="Filter teacher reports by term"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="ALL">All Terms</option>
                      {availableTerms.map((term) => (
                        <option key={term} value={term}>
                          {term}
                        </option>
                      ))}
                    </select>
                    <select
                      value={repStatusFilter}
                      onChange={(e) =>
                        setRepStatusFilter(
                          e.target.value as 'ALL' | 'Submitted' | 'Reviewed by DOS'
                        )
                      }
                      aria-label="Filter teacher reports by status"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="Submitted">Awaiting Review</option>
                      <option value="Reviewed by DOS">Reviewed by DOS</option>
                    </select>
                    <button
                      type="button"
                      disabled={filteredTeacherReports.length === 0}
                      onClick={exportTeacherReportsCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                {filteredTeacherReports.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No teacher reports match the current filters yet. Teachers submit reports from
                    their Teacher Workspace &rarr; Report to DOS.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredTeacherReports.map((rep) => (
                      <div key={rep.id} className="p-6 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              {rep.report_title}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {rep.teacher_name} ({rep.teacher_code}) · {rep.class_name} ·{' '}
                              {rep.subject_name} · {rep.academic_term} {rep.academic_year} ·{' '}
                              {rep.report_type}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              rep.status === 'Reviewed by DOS'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {rep.status}
                          </span>
                        </div>

                        <p className="text-xs font-mono text-slate-600 tabular-nums">
                          Assessed: {rep.students_assessed}
                          {rep.average_score !== null ? ` · Avg Score: ${rep.average_score}%` : ''}
                          {rep.pass_rate !== null ? ` · Pass Rate: ${rep.pass_rate}%` : ''} ·
                          Submitted {rep.created_at.slice(0, 10)}
                        </p>

                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                          {rep.summary_notes}
                        </p>

                        {rep.challenges_recommendations && (
                          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                            <span className="font-semibold text-slate-800">
                              Challenges &amp; Teacher Recommendations:{' '}
                            </span>
                            {rep.challenges_recommendations}
                          </p>
                        )}

                        <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
                          <input
                            type="text"
                            maxLength={500}
                            value={dosFeedbackDraft[rep.id] ?? rep.dos_feedback ?? ''}
                            onChange={(e) =>
                              setDosFeedbackDraft((prev) => ({
                                ...prev,
                                [rep.id]: e.target.value,
                              }))
                            }
                            placeholder="Write DOS review comments or action directive..."
                            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={reviewingReportId === rep.id}
                            onClick={() => handleReviewTeacherReport(rep.id)}
                            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {reviewingReportId === rep.id
                              ? 'Saving...'
                              : rep.status === 'Reviewed by DOS'
                              ? 'Update DOS Review'
                              : 'Mark Reviewed by DOS'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Part 2: Compile & Submit Report to Headteacher */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSubmitDosReport}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Submit Report to Headteacher
                      </h2>
                      <p className="text-xs text-slate-500">
                        Compile academic findings into an official DOS report for Headteacher
                        oversight.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleLoadLiveDosMetrics}
                      className="px-3 py-1.5 text-xs font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Load Live Metrics
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Academic Year
                      </label>
                      <input
                        type="text"
                        required
                        value={dosRepYear}
                        onChange={(e) => setDosRepYear(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Academic Term
                      </label>
                      <input
                        type="text"
                        list="dos-term-options"
                        required
                        value={dosRepTerm}
                        onChange={(e) => setDosRepTerm(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Report Category
                    </label>
                    <select
                      value={dosRepCategory}
                      onChange={(e) => setDosRepCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="Term Study & Academic Report">Term Study &amp; Academic Report</option>
                      <option value="Faculty & Timetable Compliance">Faculty &amp; Timetable Compliance</option>
                      <option value="Examination Readiness Report">Examination Readiness Report</option>
                      <option value="Curriculum Coverage Review">Curriculum Coverage Review</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Report Title
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={dosRepTitle}
                      onChange={(e) => setDosRepTitle(e.target.value)}
                      placeholder="e.g. Term 1 2026 Academic Standing Report"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Teacher Reports
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={dosRepTeacherCount}
                        onChange={(e) => setDosRepTeacherCount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        School Avg (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        value={dosRepAverage}
                        onChange={(e) => setDosRepAverage(e.target.value)}
                        placeholder="0–100"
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
                        value={dosRepPassRate}
                        onChange={(e) => setDosRepPassRate(e.target.value)}
                        placeholder="0–100"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Executive Summary
                    </label>
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={dosRepSummary}
                      onChange={(e) => setDosRepSummary(e.target.value)}
                      placeholder="Summarize school-wide learning progress, attendance, and assessment outcomes..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Key Findings (Optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={dosRepFindings}
                      onChange={(e) => setDosRepFindings(e.target.value)}
                      placeholder="Strongest subjects, classes needing support, timetable compliance..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Recommendations for Headteacher (Optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={dosRepRecs}
                      onChange={(e) => setDosRepRecs(e.target.value)}
                      placeholder="Proposed policy actions, remedial schedules, or resource requests..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    {saving ? 'Submitting Report...' : 'Submit Report to Headteacher'}
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Reports Submitted to Headteacher ({dosReports.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Track Headteacher acknowledgement and executive remarks.
                      </p>
                    </div>
                    {liveReportMetrics && (
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        Live Avg: {liveReportMetrics.schoolAverage ?? '—'}% · Pass:{' '}
                        {liveReportMetrics.overallPassRate ?? '—'}%
                      </span>
                    )}
                  </div>

                  {dosReports.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No DOS reports submitted to the Headteacher yet. Use the form on the left to
                      compile your first academic summary.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {dosReports.map((rep) => (
                        <div key={rep.id} className="p-6 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-900">
                                {rep.report_title}
                              </h3>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {rep.report_category} · {rep.academic_term} {rep.academic_year} ·{' '}
                                {rep.created_at.slice(0, 10)}
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span
                                className={`text-xs font-semibold ${
                                  rep.status === 'Acknowledged'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {rep.status}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteDosReport(rep.id)}
                                aria-label={`Delete DOS report ${rep.report_title}`}
                                className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-xs font-mono text-slate-600 tabular-nums">
                            Teacher Reports: {rep.total_teacher_reports}
                            {rep.school_average !== null
                              ? ` · School Avg: ${rep.school_average}%`
                              : ''}
                            {rep.overall_pass_rate !== null
                              ? ` · Pass Rate: ${rep.overall_pass_rate}%`
                              : ''}
                          </p>

                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {rep.executive_summary}
                          </p>

                          {rep.key_findings && (
                            <p className="text-xs text-slate-600">
                              <span className="font-semibold text-slate-800">Key Findings: </span>
                              {rep.key_findings}
                            </p>
                          )}

                          {rep.recommendations && (
                            <p className="text-xs text-slate-600">
                              <span className="font-semibold text-slate-800">
                                Recommendations:{' '}
                              </span>
                              {rep.recommendations}
                            </p>
                          )}

                          {rep.status === 'Acknowledged' && (
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                              <p className="font-semibold">
                                Acknowledged by {rep.acknowledged_by || 'Headteacher'}
                                {rep.acknowledged_at ? ` · ${rep.acknowledged_at.slice(0, 10)}` : ''}
                              </p>
                              {rep.headteacher_remarks && (
                                <p className="mt-1">{rep.headteacher_remarks}</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <datalist id="dos-senior-classes">
        {SENIOR_CLASSES.map((cls) => (
          <option key={cls} value={cls} />
        ))}
      </datalist>
      <datalist id="dos-term-options">
        {availableTerms.map((term) => (
          <option key={term} value={term} />
        ))}
      </datalist>
    </div>
  );
};

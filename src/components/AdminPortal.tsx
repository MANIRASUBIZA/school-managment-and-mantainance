import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileBarChart,
  Pencil,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, toCsv, triggerTextDownload } from '../lib/api';
import type {
  BackupLog,
  PromotionPolicy,
  ReportsOverview,
  StudentPromotionLog,
  Subject,
  User,
  UserRole,
} from '../types';

export type AdminSection =
  | 'overview'
  | 'admissions'
  | 'users'
  | 'subjects'
  | 'reports'
  | 'backup';

interface AdminPortalProps {
  token: string;
  section: AdminSection;
  onChangeSection: (section: AdminSection) => void;
  onDirectoryChanged: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  token,
  section,
  onChangeSection,
  onDirectoryChanged,
}) => {
  const [users, setUsers] = useState<User[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [reports, setReports] = useState<ReportsOverview | null>(null);
  const [tableStats, setTableStats] = useState<Array<{ table: string; count: number }>>([]);
  const [backupLogs, setBackupLogs] = useState<BackupLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Manage Users state
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState<UserRole>('student');
  const [uClass, setUClass] = useState('Senior 5');

  // Manage Subjects state
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [sName, setSName] = useState('');
  const [sCode, setSCode] = useState('');
  const [sDept, setSDept] = useState('Sciences');
  const [sClass, setSClass] = useState('Senior 5');
  const [sTeacherId, setSTeacherId] = useState<string>('');

  // Reports sub-tab
  const [reportTab, setReportTab] = useState<'students' | 'attendance' | 'exams' | 'financial'>(
    'students'
  );

  // Add Financial Record form
  const [finDate, setFinDate] = useState('2026-12-11');
  const [finCategory, setFinCategory] = useState('Tuition Fees');
  const [finDesc, setFinDesc] = useState('');
  const [finType, setFinType] = useState<'Income' | 'Expense'>('Income');
  const [finAmount, setFinAmount] = useState('');

  // Add Attendance form
  const [attTeacherId, setAttTeacherId] = useState<string>('');
  const [attDate, setAttDate] = useState('2026-12-11');
  const [attStatus, setAttStatus] = useState<'Present' | 'Late' | 'Absent' | 'On Leave'>('Present');
  const [attClasses, setAttClasses] = useState(4);
  const [attNotes, setAttNotes] = useState('');

  // Admissions & Promotion Policy state
  const [admissionStudents, setAdmissionStudents] = useState<User[]>([]);
  const [promotionLogs, setPromotionLogs] = useState<StudentPromotionLog[]>([]);
  const [admissionFilter, setAdmissionFilter] = useState<'All' | 'Pending' | 'Approved' | 'Rejected'>('All');
  const [admissionRemarks, setAdmissionRemarks] = useState<Record<number, string>>({});
  const [policyForm, setPolicyForm] = useState<PromotionPolicy>({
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
    updated_by: '',
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  async function loadAllAdminData() {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, subRes, repRes, bakRes, admRes] = await Promise.all([
        apiRequest<{ users: User[] }>('/api/admin/users', { token }),
        apiRequest<{ subjects: Subject[] }>('/api/subjects', { token }),
        apiRequest<ReportsOverview>('/api/reports/overview', { token }),
        apiRequest<{ tableStats: Array<{ table: string; count: number }>; logs: BackupLog[] }>(
          '/api/admin/backups',
          { token }
        ),
        apiRequest<{
          students: User[];
          policy: PromotionPolicy;
          promotionLogs: StudentPromotionLog[];
        }>('/api/admin/admissions', { token }),
      ]);
      setUsers(usersRes.users);
      setSubjects(subRes.subjects);
      setReports(repRes);
      setTableStats(bakRes.tableStats);
      setBackupLogs(bakRes.logs);
      setAdmissionStudents(admRes.students);
      setPolicyForm(admRes.policy);
      setPromotionLogs(admRes.promotionLogs);

      const firstTeacher = usersRes.users.find((u) => u.role === 'teacher');
      if (firstTeacher && !attTeacherId) {
        setAttTeacherId(String(firstTeacher.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administration data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAllAdminData();
  }, [token]);

  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const existingAdmin = useMemo(() => users.find((u) => u.role === 'admin') ?? null, [users]);
  const existingHeadteacher = useMemo(
    () => users.find((u) => u.role === 'headteacher') ?? null,
    [users]
  );

  const filteredUsers = useMemo(
    () =>
      users.filter((u) => {
        const matchesRole = roleFilter === 'all' || u.role === roleFilter;
        const q = userSearch.trim().toLowerCase();
        const matchesQuery =
          !q ||
          u.full_name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.student_code.toLowerCase().includes(q);
        return matchesRole && matchesQuery;
      }),
    [users, roleFilter, userSearch]
  );

  const pendingAdmissionsCount = useMemo(
    () => admissionStudents.filter((s) => s.admission_status === 'Pending').length,
    [admissionStudents]
  );

  const filteredAdmissionStudents = useMemo(() => {
    if (admissionFilter === 'All') return admissionStudents;
    return admissionStudents.filter((s) => s.admission_status === admissionFilter);
  }, [admissionStudents, admissionFilter]);

  async function handleConfirmAdmission(studentId: number) {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ student: User }>(`/api/admin/admissions/${studentId}/confirm`, {
        method: 'POST',
        token,
        body: { remarks: admissionRemarks[studentId] || '' },
      });
      setFeedback(
        `Registration confirmed for ${res.student.full_name}. Admission Letter ${res.student.admission_letter_code} issued.`
      );
      await loadAllAdminData();
      onDirectoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm student registration.');
    }
  }

  async function handleRejectAdmission(studentId: number) {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ student: User }>(`/api/admin/admissions/${studentId}/reject`, {
        method: 'POST',
        token,
        body: { remarks: admissionRemarks[studentId] || '' },
      });
      setFeedback(`Registration declined for ${res.student.full_name}.`);
      await loadAllAdminData();
      onDirectoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decline student registration.');
    }
  }

  async function handleSavePromotionPolicy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSavingPolicy(true);
    try {
      const res = await apiRequest<{ policy: PromotionPolicy }>('/api/promotion-policy', {
        method: 'PUT',
        token,
        body: policyForm,
      });
      setPolicyForm(res.policy);
      setFeedback(
        `Academic year ${res.policy.academic_year} promotion marks policy saved (${res.policy.min_promotion_marks}% default threshold).`
      );
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save promotion marks policy.');
    } finally {
      setSavingPolicy(false);
    }
  }

  function exportPromotionLogsCsv() {
    const csv = toCsv(
      ['Student ID', 'Name', 'From', 'To', 'Entered Marks', 'DB Marks', 'Required', 'Outcome', 'Reason', 'Date'],
      promotionLogs.map((l) => [
        l.student_code,
        l.student_name,
        `${l.from_class} (${l.from_year})`,
        `${l.to_class} (${l.to_year})`,
        `${l.entered_marks}%`,
        l.database_marks !== null ? `${l.database_marks}%` : '—',
        `${l.required_marks}%`,
        l.outcome,
        l.reason,
        l.created_at,
      ])
    );
    triggerTextDownload(csv, 'annual_promotion_verification_log.csv', 'text/csv;charset=utf-8');
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      if (editingUserId) {
        await apiRequest(`/api/admin/users/${editingUserId}`, {
          method: 'PUT',
          token,
          body: {
            full_name: uName,
            email: uEmail,
            phone: uPhone.trim() || null,
            role: uRole,
            class_name: uClass,
          },
        });
        setFeedback('User record updated in database.');
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          token,
          body: {
            full_name: uName,
            email: uEmail,
            phone: uPhone.trim() || null,
            password: uPassword,
            role: uRole,
            class_name: uClass,
          },
        });
        setFeedback('New user account created.');
      }
      setEditingUserId(null);
      setUName('');
      setUEmail('');
      setUPhone('');
      setUPassword('');
      setURole('student');
      setUClass('Senior 5');
      await loadAllAdminData();
      onDirectoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save user.');
    }
  }

  async function handleDeleteUser(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/users/${id}`, { method: 'DELETE', token });
      setFeedback('User removed from database.');
      await loadAllAdminData();
      onDirectoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    }
  }

  async function handleSaveSubject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const payload = {
        name: sName,
        code: sCode,
        department: sDept,
        class_name: sClass,
        teacher_id: sTeacherId ? Number(sTeacherId) : null,
      };
      if (editingSubjectId) {
        await apiRequest(`/api/subjects/${editingSubjectId}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        setFeedback('Subject updated.');
      } else {
        await apiRequest('/api/subjects', {
          method: 'POST',
          token,
          body: payload,
        });
        setFeedback('Subject added to curriculum.');
      }
      setEditingSubjectId(null);
      setSName('');
      setSCode('');
      setSDept('Sciences');
      setSClass('Senior 5');
      setSTeacherId('');
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save subject.');
    }
  }

  async function handleDeleteSubject(id: number) {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/subjects/${id}`, { method: 'DELETE', token });
      setFeedback('Subject deleted.');
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete subject.');
    }
  }

  async function handleAddAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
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
      setFeedback('Teacher attendance entry logged.');
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record attendance.');
    }
  }

  async function handleAddFinancial(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/reports/financials', {
        method: 'POST',
        token,
        body: {
          date: finDate,
          category: finCategory,
          description: finDesc,
          record_type: finType,
          amount: Number(finAmount),
        },
      });
      setFinDesc('');
      setFinAmount('');
      setFeedback('Financial ledger record added.');
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add financial record.');
    }
  }

  async function handleDownloadBackup(format: 'json' | 'sql') {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        filename: string;
        format: string;
        totalRecords: number;
        content: string;
      }>('/api/admin/backup', {
        method: 'POST',
        token,
        body: { format },
      });
      triggerTextDownload(
        res.content,
        res.filename,
        format === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8'
      );
      setFeedback(`Backup ${res.filename} generated (${res.totalRecords} total records).`);
      await loadAllAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Database backup failed.');
    }
  }

  function exportSelectedReportCsv() {
    if (!reports) return;
    if (reportTab === 'students') {
      const csv = toCsv(
        ['ID', 'Name', 'Class', 'Assessments', 'Score', 'Total', 'Percentage', 'Division', 'Status'],
        reports.studentPerformance.map((s) => [
          s.student_code,
          s.full_name,
          s.class_name,
          s.assessments,
          s.total_score,
          s.total_marks,
          `${s.percentage}%`,
          s.division,
          s.status,
        ])
      );
      triggerTextDownload(csv, 'student_performance_report.csv', 'text/csv;charset=utf-8');
    } else if (reportTab === 'attendance') {
      const csv = toCsv(
        ['Date', 'Teacher', 'Status', 'Classes Taught', 'Notes'],
        reports.attendance.map((a) => [a.date, a.teacher_name, a.status, a.classes_taught, a.notes])
      );
      triggerTextDownload(csv, 'teacher_attendance_report.csv', 'text/csv;charset=utf-8');
    } else if (reportTab === 'exams') {
      const csv = toCsv(
        ['Student', 'Code', 'Subject', 'Assessment', 'Type', 'Score', 'Total', 'Grade', 'Status'],
        reports.examResults.map((r) => [
          r.student_name,
          r.student_code,
          r.subject_name,
          r.assessment_title,
          r.assessment_type,
          r.score,
          r.total_marks,
          r.grade,
          r.status,
        ])
      );
      triggerTextDownload(csv, 'examination_results_report.csv', 'text/csv;charset=utf-8');
    } else {
      const csv = toCsv(
        ['Date', 'Category', 'Description', 'Type', 'Amount (USD)'],
        reports.financials.records.map((f) => [
          f.date,
          f.category,
          f.description,
          f.record_type,
          f.amount,
        ])
      );
      triggerTextDownload(csv, 'school_financial_report.csv', 'text/csv;charset=utf-8');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage accounts, curriculum subjects, institutional reports, and SQLite database backups.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['overview', 'Overview'],
              [
                'admissions',
                pendingAdmissionsCount > 0
                  ? `Admissions (${pendingAdmissionsCount})`
                  : 'Admissions & Promotion',
              ],
              ['users', 'Manage Users'],
              ['subjects', 'Manage Subjects'],
              ['reports', 'Reports'],
              ['backup', 'Database Backup'],
            ] as Array<[AdminSection, string]>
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
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <>
          {/* OVERVIEW (admin.html) */}
          {section === 'overview' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-medium">Admissions &amp; Promotion</span>
                    <Award className="w-4 h-4 text-[#0F2D52]" />
                  </div>
                  <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                    {pendingAdmissionsCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Pending student approvals · Min {policyForm.min_promotion_marks}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('admissions')}
                  className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                >
                  Review Admissions
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-medium">Manage Users</span>
                    <Users className="w-4 h-4 text-[#0F2D52]" />
                  </div>
                  <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                    {users.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Students, teachers, DOS, headteacher &amp; admin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('users')}
                  className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                >
                  Open User Directory
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-medium">Manage Subjects</span>
                    <BookOpen className="w-4 h-4 text-[#0F2D52]" />
                  </div>
                  <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                    {subjects.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Curriculum courses &amp; assignments</p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('subjects')}
                  className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                >
                  Open Subjects
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-medium">Generate Reports</span>
                    <FileBarChart className="w-4 h-4 text-[#0F2D52]" />
                  </div>
                  <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">4</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Performance, attendance, exams &amp; finance
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('reports')}
                  className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                >
                  Open Reports
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-medium">Database Backup</span>
                    <Database className="w-4 h-4 text-[#0F2D52]" />
                  </div>
                  <p className="mt-3 text-3xl font-bold font-mono text-slate-900 tabular-nums">
                    {tableStats.reduce((sum, t) => sum + t.count, 0)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Total rows across {tableStats.length || 12} SQLite tables
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeSection('backup')}
                  className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                >
                  Open Backup Console
                </button>
              </div>
            </div>
          )}

          {/* ADMISSIONS CONFIRMATION & ACADEMIC YEAR PROMOTION POLICY */}
          {section === 'admissions' && (
            <div className="space-y-6">
              {/* Student Registration Confirmations */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      New Student Registrations &amp; Admission Letters ({filteredAdmissionStudents.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Review entry marks submitted by registering students. Confirming registration
                      automatically issues an Official Admission Letter.
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['All', 'Pending', 'Approved', 'Rejected'] as const).map((statusTab) => (
                      <button
                        key={statusTab}
                        type="button"
                        onClick={() => setAdmissionFilter(statusTab)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          admissionFilter === statusTab
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {statusTab}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredAdmissionStudents.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No student records match the {admissionFilter} filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-3">Student</th>
                          <th className="text-left font-medium px-5 py-3">Class &amp; Year</th>
                          <th className="text-right font-medium px-5 py-3">Entry Marks</th>
                          <th className="text-left font-medium px-5 py-3">Status &amp; Letter</th>
                          <th className="text-left font-medium px-5 py-3">Remarks / Note</th>
                          <th className="text-right font-medium px-5 py-3">Decision</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAdmissionStudents.map((st) => {
                          const belowMinEntry =
                            st.entry_marks !== null && st.entry_marks < policyForm.min_entry_marks;
                          return (
                            <tr key={st.id} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3.5">
                                <p className="font-medium text-slate-900">{st.full_name}</p>
                                <p className="text-xs text-slate-500">
                                  <span className="font-mono">{st.student_code}</span> · {st.email}
                                </p>
                              </td>
                              <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                                {st.class_name} ·{' '}
                                <span className="font-mono">{st.academic_year}</span>
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                                <span
                                  className={`font-semibold ${
                                    belowMinEntry ? 'text-amber-700' : 'text-slate-900'
                                  }`}
                                >
                                  {st.entry_marks !== null ? `${st.entry_marks}%` : '—'}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-xs">
                                <p
                                  className={`font-semibold ${
                                    st.admission_status === 'Approved'
                                      ? 'text-emerald-700'
                                      : st.admission_status === 'Rejected'
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {st.admission_status}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  {st.admission_letter_code || 'Not issued'}
                                </p>
                              </td>
                              <td className="px-5 py-3.5">
                                {st.admission_status === 'Approved' ? (
                                  <span className="text-xs text-slate-600">
                                    {st.admission_remarks || `Confirmed by ${st.approved_by || 'Admin'}`}
                                  </span>
                                ) : (
                                  <input
                                    type="text"
                                    value={admissionRemarks[st.id] ?? ''}
                                    onChange={(e) =>
                                      setAdmissionRemarks((prev) => ({
                                        ...prev,
                                        [st.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Optional remarks..."
                                    maxLength={250}
                                    className="w-44 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                                  />
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                {st.admission_status !== 'Approved' && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmAdmission(st.id)}
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                                  >
                                    Confirm &amp; Issue Letter
                                  </button>
                                )}
                                {st.admission_status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleRejectAdmission(st.id)}
                                    className="ml-2 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                                  >
                                    Decline
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Start-of-Year Promotion Policy Setup */}
              <form
                onSubmit={handleSavePromotionPolicy}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
              >
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Academic Year Promotion Marks Policy (Start of Year Setup)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Set the minimum marks required for students to promote from one year/class to the
                    next. Students entering marks below this requirement are automatically denied
                    promotion.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="promo-year"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Target Academic Year
                    </label>
                    <input
                      id="promo-year"
                      type="text"
                      required
                      value={policyForm.academic_year}
                      onChange={(e) =>
                        setPolicyForm((prev) => ({ ...prev, academic_year: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="promo-min-marks"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Default Promotion Marks (%)
                    </label>
                    <input
                      id="promo-min-marks"
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      required
                      value={policyForm.min_promotion_marks}
                      onChange={(e) =>
                        setPolicyForm((prev) => ({
                          ...prev,
                          min_promotion_marks: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="promo-entry-marks"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Benchmark Entry Marks (%)
                    </label>
                    <input
                      id="promo-entry-marks"
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      required
                      value={policyForm.min_entry_marks}
                      onChange={(e) =>
                        setPolicyForm((prev) => ({
                          ...prev,
                          min_entry_marks: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-700 mb-2">
                    Minimum Promotion Marks by Target Class (%)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {['Senior 1', 'Senior 2', 'Senior 3', 'Senior 4', 'Senior 5', 'Senior 6'].map(
                      (cls) => (
                        <div key={cls}>
                          <label
                            htmlFor={`promo-cls-${cls}`}
                            className="block text-[11px] text-slate-500 mb-1"
                          >
                            {cls}
                          </label>
                          <input
                            id={`promo-cls-${cls}`}
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            required
                            value={policyForm.class_thresholds[cls] ?? policyForm.min_promotion_marks}
                            onChange={(e) =>
                              setPolicyForm((prev) => ({
                                ...prev,
                                class_thresholds: {
                                  ...prev.class_thresholds,
                                  [cls]: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                      )
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policyForm.allow_student_annual_update}
                      onChange={(e) =>
                        setPolicyForm((prev) => ({
                          ...prev,
                          allow_student_annual_update: e.target.checked,
                        }))
                      }
                    />
                    Allow students to submit annual year-to-year account updates
                  </label>
                  <button
                    type="submit"
                    disabled={savingPolicy}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 cursor-pointer"
                  >
                    {savingPolicy ? 'Saving Policy...' : 'Save Promotion Policy'}
                  </button>
                </div>
              </form>

              {/* Annual Promotion Verification Log */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Annual Account Promotion &amp; Marks Verification Log ({promotionLogs.length})
                  </h2>
                  <button
                    type="button"
                    disabled={promotionLogs.length === 0}
                    onClick={exportPromotionLogsCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>
                {promotionLogs.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No student annual account updates attempted yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-3">Student</th>
                          <th className="text-left font-medium px-5 py-3">Transition</th>
                          <th className="text-right font-medium px-5 py-3">Entered</th>
                          <th className="text-right font-medium px-5 py-3">DB Marks</th>
                          <th className="text-right font-medium px-5 py-3">Required</th>
                          <th className="text-left font-medium px-5 py-3">Outcome</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {promotionLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="px-5 py-3">
                              <p className="font-medium text-slate-900">{log.student_name}</p>
                              <p className="text-xs font-mono text-slate-500">{log.student_code}</p>
                            </td>
                            <td className="px-5 py-3 text-xs text-slate-700 whitespace-nowrap">
                              {log.from_class} ({log.from_year}) → {log.to_class} ({log.to_year})
                            </td>
                            <td className="px-5 py-3 text-right font-mono tabular-nums">
                              {log.entered_marks}%
                            </td>
                            <td className="px-5 py-3 text-right font-mono tabular-nums">
                              {log.database_marks !== null ? `${log.database_marks}%` : '—'}
                            </td>
                            <td className="px-5 py-3 text-right font-mono tabular-nums">
                              {log.required_marks}%
                            </td>
                            <td className="px-5 py-3 text-xs">
                              <p
                                className={`font-semibold ${
                                  log.outcome === 'Promoted' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {log.outcome}
                              </p>
                              <p className="text-[11px] text-slate-500">{log.reason}</p>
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

          {/* MANAGE USERS (manage_users.html) */}
          {section === 'users' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveUser}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingUserId ? 'Edit User' : 'Add User'}
                  </h2>
                  {editingUserId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUserId(null);
                        setUName('');
                        setUEmail('');
                        setUPhone('');
                        setUPassword('');
                        setURole('student');
                        setUClass('Senior 5');
                      }}
                      className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={uName}
                    onChange={(e) => setUName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="user@school.edu"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {!editingUserId && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Initial Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                    <select
                      value={uRole}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRole;
                        setURole(nextRole);
                        if (!editingUserId) {
                          if (nextRole === 'dos') setUClass('Academic Office');
                          else if (nextRole === 'headteacher') setUClass('Administration');
                          else if (nextRole === 'admin') setUClass('System Administration');
                          else if (nextRole === 'teacher' && (uClass === 'Senior 5' || uClass === 'Academic Office')) {
                            setUClass('Sciences Dept');
                          } else if (nextRole === 'student') {
                            setUClass('Senior 5');
                          }
                        }
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                      <option value="dos">Director of Studies (DOS)</option>
                      <option value="headteacher">
                        {existingHeadteacher && existingHeadteacher.id !== editingUserId
                          ? 'Headteacher (Assigned)'
                          : 'Headteacher'}
                      </option>
                      <option value="admin">
                        {existingAdmin && existingAdmin.id !== editingUserId
                          ? 'Admin (Assigned)'
                          : 'Admin'}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Class / Dept
                    </label>
                    <input
                      type="text"
                      list={uRole === 'student' ? 'admin-senior-classes' : undefined}
                      required
                      value={uClass}
                      onChange={(e) => setUClass(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number {uRole === 'teacher' ? <span className="text-red-700">*</span> : '(Optional)'}
                  </label>
                  <input
                    type="tel"
                    required={uRole === 'teacher'}
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    placeholder="+250 788 123 456"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {uRole === 'admin' && existingAdmin && existingAdmin.id !== editingUserId && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    An Administrator account already exists ({existingAdmin.full_name}). Only one Administrator is allowed.
                  </p>
                )}

                {uRole === 'headteacher' &&
                  existingHeadteacher &&
                  existingHeadteacher.id !== editingUserId && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      A Headteacher account already exists ({existingHeadteacher.full_name}). Only one Headteacher is allowed.
                    </p>
                  )}

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                >
                  {editingUserId ? 'Save Changes' : 'Add User'}
                </button>
              </form>

              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search users..."
                      className="pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52"
                    />
                  </div>
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    aria-label="Filter users by role"
                    className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="all">All Roles</option>
                    <option value="student">Students</option>
                    <option value="teacher">Teachers</option>
                    <option value="dos">Directors of Studies</option>
                    <option value="headteacher">Headteachers</option>
                    <option value="admin">Admins</option>
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-5 py-3">ID</th>
                        <th className="text-left font-medium px-5 py-3">Name &amp; Email</th>
                        <th className="text-left font-medium px-5 py-3">Role</th>
                        <th className="text-left font-medium px-5 py-3">Class / Dept</th>
                        <th className="text-right font-medium px-5 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-mono text-xs text-slate-600">
                            {u.student_code}
                          </td>
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900">{u.full_name}</p>
                            <p className="text-xs text-slate-500">
                              {u.email}
                              {u.phone ? ` · ${u.phone}` : ''}
                            </p>
                          </td>
                          <td className="px-5 py-3 capitalize text-slate-700">{u.role}</td>
                          <td className="px-5 py-3 text-slate-600">{u.class_name}</td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUserId(u.id);
                                setUName(u.full_name);
                                setUEmail(u.email);
                                setUPhone(u.phone ?? '');
                                setURole(u.role);
                                setUClass(u.class_name);
                              }}
                              aria-label={`Edit ${u.full_name}`}
                              className="p-1.5 text-slate-500 hover:text-[#0F2D52] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u.id)}
                              aria-label={`Delete ${u.full_name}`}
                              className="p-1.5 text-slate-500 hover:text-red-700 cursor-pointer ml-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* MANAGE SUBJECTS (manage_subjects.html) */}
          {section === 'subjects' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveSubject}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingSubjectId ? 'Edit Subject' : 'Add Subject'}
                  </h2>
                  {editingSubjectId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjectId(null);
                        setSName('');
                        setSCode('');
                        setSDept('Sciences');
                        setSClass('Senior 5');
                        setSTeacherId('');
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
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                    placeholder="e.g. Chemistry"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Course Code
                    </label>
                    <input
                      type="text"
                      value={sCode}
                      onChange={(e) => setSCode(e.target.value)}
                      placeholder="CHM-505"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Class</label>
                    <input
                      type="text"
                      list="admin-senior-classes"
                      required
                      value={sClass}
                      onChange={(e) => setSClass(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <input
                    type="text"
                    required
                    value={sDept}
                    onChange={(e) => setSDept(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Teacher
                  </label>
                  <select
                    value={sTeacherId}
                    onChange={(e) => setSTeacherId(e.target.value)}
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
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  {editingSubjectId ? 'Save Subject' : 'Add Subject'}
                </button>
              </form>

              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">
                    Curriculum Subjects ({subjects.length})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-5 py-3">Code</th>
                        <th className="text-left font-medium px-5 py-3">Subject</th>
                        <th className="text-left font-medium px-5 py-3">Department</th>
                        <th className="text-left font-medium px-5 py-3">Assigned Teacher</th>
                        <th className="text-right font-medium px-5 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {subjects.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-mono text-xs text-slate-600">{sub.code}</td>
                          <td className="px-5 py-3 font-medium text-slate-900">
                            {sub.name} · <span className="text-xs text-slate-500">{sub.class_name}</span>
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
                                setSName(sub.name);
                                setSCode(sub.code);
                                setSDept(sub.department);
                                setSClass(sub.class_name);
                                setSTeacherId(sub.teacher_id ? String(sub.teacher_id) : '');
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
                              className="p-1.5 text-slate-500 hover:text-red-700 cursor-pointer ml-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* REPORTS (reports.html — all 4 reports interactive & CSV-exportable) */}
          {section === 'reports' && reports && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
                  {(
                    [
                      ['students', 'Student Performance'],
                      ['attendance', 'Teacher Attendance'],
                      ['exams', 'Examination Results'],
                      ['financial', 'School Financial'],
                    ] as Array<['students' | 'attendance' | 'exams' | 'financial', string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReportTab(key)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        reportTab === key
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={exportSelectedReportCsv}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>

              {reportTab === 'students' && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-base font-semibold text-slate-900">
                      Student Performance Report
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Student</th>
                          <th className="text-left font-medium px-6 py-3">Class</th>
                          <th className="text-right font-medium px-6 py-3">Assessments</th>
                          <th className="text-right font-medium px-6 py-3">Score</th>
                          <th className="text-right font-medium px-6 py-3">Percentage</th>
                          <th className="text-left font-medium px-6 py-3">Division</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reports.studentPerformance.map((s) => (
                          <tr key={s.student_id}>
                            <td className="px-6 py-3 font-medium text-slate-900">
                              {s.full_name} ·{' '}
                              <span className="font-mono text-xs text-slate-500">
                                {s.student_code}
                              </span>
                            </td>
                            <td className="px-6 py-3 text-slate-600">{s.class_name}</td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums">
                              {s.assessments}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums">
                              {s.total_score}/{s.total_marks}
                            </td>
                            <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums">
                              {s.percentage}%
                            </td>
                            <td className="px-6 py-3 text-slate-700">{s.division}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {reportTab === 'attendance' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleAddAttendance}
                    className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
                  >
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Teacher</label>
                      <select
                        value={attTeacherId}
                        onChange={(e) => setAttTeacherId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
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
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                      <select
                        value={attStatus}
                        onChange={(e) =>
                          setAttStatus(e.target.value as 'Present' | 'Late' | 'Absent' | 'On Leave')
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Present">Present</option>
                        <option value="Late">Late</option>
                        <option value="Absent">Absent</option>
                        <option value="On Leave">On Leave</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Classes Taught
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={12}
                        value={attClasses}
                        onChange={(e) => setAttClasses(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                    >
                      Log Attendance
                    </button>
                  </form>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-base font-semibold text-slate-900">
                        Teacher Attendance Report
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="text-left font-medium px-6 py-3">Date</th>
                            <th className="text-left font-medium px-6 py-3">Teacher</th>
                            <th className="text-left font-medium px-6 py-3">Status</th>
                            <th className="text-right font-medium px-6 py-3">Classes</th>
                            <th className="text-left font-medium px-6 py-3">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reports.attendance.map((a) => (
                            <tr key={a.id}>
                              <td className="px-6 py-3 font-mono text-xs text-slate-600">{a.date}</td>
                              <td className="px-6 py-3 font-medium text-slate-900">
                                {a.teacher_name}
                              </td>
                              <td
                                className={`px-6 py-3 font-semibold ${
                                  a.status === 'Present'
                                    ? 'text-emerald-700'
                                    : a.status === 'Late'
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                                }`}
                              >
                                {a.status}
                              </td>
                              <td className="px-6 py-3 text-right font-mono tabular-nums">
                                {a.classes_taught}
                              </td>
                              <td className="px-6 py-3 text-slate-600 text-xs">{a.notes || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {reportTab === 'exams' && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-base font-semibold text-slate-900">
                      Examination Results Report ({reports.examResults.length} records)
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Student</th>
                          <th className="text-left font-medium px-6 py-3">Subject</th>
                          <th className="text-left font-medium px-6 py-3">Assessment</th>
                          <th className="text-right font-medium px-6 py-3">Score</th>
                          <th className="text-center font-medium px-6 py-3">Grade</th>
                          <th className="text-right font-medium px-6 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reports.examResults.map((r) => (
                          <tr key={r.id}>
                            <td className="px-6 py-3 font-medium text-slate-900">
                              {r.student_name}{' '}
                              <span className="font-mono text-xs text-slate-500">
                                ({r.student_code})
                              </span>
                            </td>
                            <td className="px-6 py-3 text-slate-700">{r.subject_name}</td>
                            <td className="px-6 py-3 text-slate-600">
                              {r.assessment_title} · {r.assessment_type}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums">
                              {r.score} / {r.total_marks}
                            </td>
                            <td className="px-6 py-3 text-center font-mono font-semibold">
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
                </div>
              )}

              {reportTab === 'financial' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Total Income</p>
                      <p className="mt-1 text-2xl font-bold font-mono text-emerald-700 tabular-nums">
                        ${reports.financials.totalIncome.toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Total Expenses</p>
                      <p className="mt-1 text-2xl font-bold font-mono text-red-700 tabular-nums">
                        ${reports.financials.totalExpense.toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Net School Balance</p>
                      <p className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                        ${reports.financials.netBalance.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={handleAddFinancial}
                    className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                      <input
                        type="date"
                        required
                        value={finDate}
                        onChange={(e) => setFinDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                      <select
                        value={finType}
                        onChange={(e) => setFinType(e.target.value as 'Income' | 'Expense')}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Income">Income</option>
                        <option value="Expense">Expense</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Category
                      </label>
                      <input
                        type="text"
                        required
                        value={finCategory}
                        onChange={(e) => setFinCategory(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Description
                      </label>
                      <input
                        type="text"
                        required
                        value={finDesc}
                        onChange={(e) => setFinDesc(e.target.value)}
                        placeholder="Ledger memo..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Amount ($)
                        </label>
                        <input
                          type="number"
                          min={1}
                          step="0.01"
                          required
                          value={finAmount}
                          onChange={(e) => setFinAmount(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer whitespace-nowrap"
                      >
                        Add
                      </button>
                    </div>
                  </form>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-base font-semibold text-slate-900">
                        School Financial Report
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="text-left font-medium px-6 py-3">Date</th>
                            <th className="text-left font-medium px-6 py-3">Category</th>
                            <th className="text-left font-medium px-6 py-3">Description</th>
                            <th className="text-left font-medium px-6 py-3">Type</th>
                            <th className="text-right font-medium px-6 py-3">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reports.financials.records.map((f) => (
                            <tr key={f.id}>
                              <td className="px-6 py-3 font-mono text-xs text-slate-600">
                                {f.date}
                              </td>
                              <td className="px-6 py-3 font-medium text-slate-900">{f.category}</td>
                              <td className="px-6 py-3 text-slate-600">{f.description}</td>
                              <td
                                className={`px-6 py-3 font-semibold ${
                                  f.record_type === 'Income' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {f.record_type}
                              </td>
                              <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                                ${f.amount.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DATABASE BACKUP (backup.html) */}
          {section === 'backup' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-8">
                <h2 className="text-xl font-bold text-slate-900">SQLite Database Backup</h2>
                <p className="mt-2 text-sm text-slate-600 max-w-2xl">
                  Generate and download a complete snapshot of all {tableStats.length || 14} school
                  database tables (users, subjects, notes, quizzes, exams, results, teacher
                  attendance, student attendance, timetables, headteacher handover logs, student
                  promotion logs, teacher-to-DOS reports, DOS-to-headteacher reports, and financial
                  records). Sensitive password hashes are automatically omitted from exported files.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => handleDownloadBackup('sql')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Backup Database (.SQL Dump)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadBackup('json')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Export Snapshot (.JSON)
                  </button>
                </div>

                <div className="mt-8 pt-6 border-t border-slate-200">
                  <h3 className="text-xs font-semibold text-slate-500">
                    Live Table Inventory
                  </h3>
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {tableStats.map((t) => (
                      <div key={t.table} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                        <p className="text-xs font-mono text-slate-600 truncate">{t.table}</p>
                        <p className="mt-1 text-lg font-bold font-mono text-slate-900 tabular-nums">
                          {t.count}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">Backup History Log</h2>
                </div>
                {backupLogs.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No database backups exported yet. Click either button above to create your first
                    snapshot.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-6 py-3">Filename</th>
                          <th className="text-left font-medium px-6 py-3">Format</th>
                          <th className="text-right font-medium px-6 py-3">Records</th>
                          <th className="text-left font-medium px-6 py-3">Created By</th>
                          <th className="text-right font-medium px-6 py-3">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {backupLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="px-6 py-3 font-mono text-xs text-slate-900">
                              {log.filename}
                            </td>
                            <td className="px-6 py-3 font-mono text-xs text-slate-600">
                              {log.format}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums">
                              {log.total_records}
                            </td>
                            <td className="px-6 py-3 text-slate-700">{log.created_by}</td>
                            <td className="px-6 py-3 text-right font-mono text-xs text-slate-500">
                              {log.created_at}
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
        </>
      )}
      <datalist id="admin-senior-classes">
        <option value="Senior 1" />
        <option value="Senior 2" />
        <option value="Senior 3" />
        <option value="Senior 4" />
        <option value="Senior 5" />
        <option value="Senior 6" />
      </datalist>
    </div>
  );
};

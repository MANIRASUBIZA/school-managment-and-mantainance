import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileBarChart, Settings, ShieldAlert, UserCheck } from 'lucide-react';
import { apiRequest, toCsv, triggerTextDownload } from '../lib/api';
import type {
  DosHeadteacherReport,
  HeadteacherHandoverLog,
  ReportsOverview,
  User,
} from '../types';

type HeadteacherTab = 'school' | 'teachers' | 'students' | 'dos-reports' | 'settings';

interface HeadteacherPortalProps {
  user: User;
  token: string;
  initialTab?: HeadteacherTab;
  onSessionRefresh?: (updatedUser: User, newToken: string) => void;
  onEmergencySignOut?: () => void;
  onDirectoryChanged?: () => void;
}

interface HeadteacherSettingsPayload {
  headteacher: User | null;
  staffCandidates: User[];
  handoverLogs: HeadteacherHandoverLog[];
}

export const HeadteacherPortal: React.FC<HeadteacherPortalProps> = ({
  user,
  token,
  initialTab = 'school',
  onSessionRefresh,
  onEmergencySignOut,
  onDirectoryChanged,
}) => {
  const [tab, setTab] = useState<HeadteacherTab>(initialTab);
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [dosReports, setDosReports] = useState<DosHeadteacherReport[]>([]);
  const [dosRemarksDraft, setDosRemarksDraft] = useState<Record<number, string>>({});
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);
  const [settingsData, setSettingsData] = useState<HeadteacherSettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Emergency Headteacher Update / Handover state
  const [handoverMode, setHandoverMode] = useState<'replace' | 'promote'>('replace');
  const [htName, setHtName] = useState('');
  const [htEmail, setHtEmail] = useState('');
  const [htPhone, setHtPhone] = useState('');
  const [htNewPassword, setHtNewPassword] = useState('');
  const [targetStaffId, setTargetStaffId] = useState<string>('');
  const [handoverReason, setHandoverReason] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [savingHandover, setSavingHandover] = useState(false);
  const [handoverCompletedNotice, setHandoverCompletedNotice] = useState<{
    newName: string;
    newEmail: string;
    newCode: string;
  } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAllHeadteacherData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reportsRes, settingsRes, dosRepRes] = await Promise.all([
        apiRequest<ReportsOverview>('/api/reports/overview', { token }),
        apiRequest<HeadteacherSettingsPayload>('/api/headteacher/settings', { token }),
        apiRequest<{ reports: DosHeadteacherReport[] }>('/api/dos-reports', { token }),
      ]);
      setData(reportsRes);
      setSettingsData(settingsRes);
      setDosReports(dosRepRes.reports);

      if (settingsRes.headteacher) {
        setHtName(settingsRes.headteacher.full_name);
        setHtEmail(settingsRes.headteacher.email);
        setHtPhone(settingsRes.headteacher.phone ?? '');
      }
      if (settingsRes.staffCandidates.length > 0) {
        setTargetStaffId((prev) =>
          prev && settingsRes.staffCandidates.some((c) => String(c.id) === prev)
            ? prev
            : String(settingsRes.staffCandidates[0].id)
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Headteacher dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAllHeadteacherData();
  }, [loadAllHeadteacherData]);

  const schoolAverage =
    data && data.subjectPerformance.length > 0
      ? Math.round(
          (data.subjectPerformance.reduce((sum, s) => sum + s.average_percentage, 0) /
            data.subjectPerformance.length) *
            10
        ) / 10
      : 0;

  const overallPassRate =
    data && data.studentPerformance.length > 0
      ? Math.round(
          (data.studentPerformance.filter((s) => s.status === 'Pass').length /
            data.studentPerformance.length) *
            1000
        ) / 10
      : 0;

  function exportActiveTabCsv() {
    if (!data) return;
    if (tab === 'school') {
      const csv = toCsv(
        ['Subject', 'Assessment Attempts', 'Average (%)', 'Pass Rate (%)'],
        data.subjectPerformance.map((s) => [
          s.subject_name,
          s.attempts,
          s.average_percentage,
          s.pass_rate,
        ])
      );
      triggerTextDownload(csv, 'school_performance_report.csv', 'text/csv;charset=utf-8');
    } else if (tab === 'teachers') {
      const csv = toCsv(
        [
          'Code',
          'Teacher',
          'Email',
          'Phone',
          'Subjects',
          'Notes',
          'Quizzes',
          'Exams',
          'Classes Taught',
          'Attendance (%)',
        ],
        data.teacherActivity.map((t) => [
          t.student_code,
          t.full_name,
          t.email,
          t.phone ?? '',
          t.subjects_count,
          t.notes_count,
          t.quizzes_count,
          t.exams_count,
          t.classes_taught,
          t.attendance_rate,
        ])
      );
      triggerTextDownload(csv, 'teacher_activity_report.csv', 'text/csv;charset=utf-8');
    } else if (tab === 'students') {
      const csv = toCsv(
        [
          'Student ID',
          'Name',
          'Class',
          'Assessments',
          'Score',
          'Total Marks',
          'Percentage',
          'Division',
          'Status',
        ],
        data.studentPerformance.map((s) => [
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
    } else if (tab === 'dos-reports') {
      const csv = toCsv(
        [
          'Title',
          'Term',
          'Year',
          'Category',
          'DOS',
          'Teacher Reports',
          'School Avg (%)',
          'Pass Rate (%)',
          'Status',
          'Summary',
          'Headteacher Remarks',
        ],
        dosReports.map((r) => [
          r.report_title,
          r.academic_term,
          r.academic_year,
          r.report_category,
          r.dos_name,
          r.total_teacher_reports,
          r.school_average ?? '',
          r.overall_pass_rate ?? '',
          r.status,
          r.executive_summary,
          r.headteacher_remarks,
        ])
      );
      triggerTextDownload(csv, 'dos_submitted_reports.csv', 'text/csv;charset=utf-8');
    } else if (settingsData) {
      const csv = toCsv(
        ['Date', 'Mode', 'Previous Headteacher', 'New Headteacher', 'Reason', 'Authorized By'],
        settingsData.handoverLogs.map((l) => [
          l.created_at,
          l.mode,
          `${l.previous_name} (${l.previous_email})`,
          `${l.new_name} (${l.new_email})`,
          l.reason,
          `${l.changed_by_name} (${l.changed_by_role})`,
        ])
      );
      triggerTextDownload(csv, 'headteacher_handover_log.csv', 'text/csv;charset=utf-8');
    }
  }

  async function handleAcknowledgeDosReport(reportId: number) {
    setError(null);
    setFeedback(null);
    setAcknowledgingId(reportId);
    try {
      await apiRequest(`/api/dos-reports/${reportId}/acknowledge`, {
        method: 'PATCH',
        token,
        body: { headteacher_remarks: dosRemarksDraft[reportId] || '' },
      });
      setFeedback('DOS report acknowledged and recorded.');
      await loadAllHeadteacherData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge DOS report.');
    } finally {
      setAcknowledgingId(null);
    }
  }

  async function handleEmergencyUpdate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSavingHandover(true);

    try {
      const payload =
        handoverMode === 'promote'
          ? {
              mode: 'promote',
              target_user_id: Number(targetStaffId),
              reason: handoverReason,
              current_password: currentPassword,
            }
          : {
              mode: 'replace',
              full_name: htName,
              email: htEmail,
              phone: htPhone.trim() || null,
              new_password: htNewPassword,
              reason: handoverReason,
              current_password: currentPassword,
            };

      const res = await apiRequest<{
        headteacher: User;
        handoverLog: HeadteacherHandoverLog;
        replacedSelf: boolean;
        selfUpdated: boolean;
        token?: string;
      }>('/api/headteacher/emergency-update', {
        method: 'POST',
        token,
        body: payload,
      });

      setCurrentPassword('');
      setHtNewPassword('');
      setHandoverReason('');
      onDirectoryChanged?.();

      if (res.selfUpdated && res.token) {
        onSessionRefresh?.(res.headteacher, res.token);
      }

      if (res.replacedSelf) {
        setHandoverCompletedNotice({
          newName: res.headteacher.full_name,
          newEmail: res.headteacher.email,
          newCode: res.headteacher.student_code,
        });
        setFeedback(
          `Emergency handover complete. ${res.headteacher.full_name} (${res.headteacher.email}) is now the active Headteacher.`
        );
      } else {
        setFeedback(
          `Headteacher seat updated to ${res.headteacher.full_name} (${res.headteacher.email}). Audit log recorded.`
        );
        await loadAllHeadteacherData();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete emergency Headteacher update.'
      );
    } finally {
      setSavingHandover(false);
    }
  }

  if (handoverCompletedNotice) {
    return (
      <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-xl p-8 space-y-5">
        <div className="flex items-center gap-3 text-emerald-700">
          <UserCheck className="w-6 h-6 shrink-0" />
          <h1 className="text-xl font-bold text-slate-900">
            Emergency Headteacher Handover Completed
          </h1>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Headteacher authority has been transferred immediately in the school database. Please
          sign out so the incoming Headteacher can sign in with their updated credentials.
        </p>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-y border-slate-100 text-sm">
          <div>
            <dt className="text-xs text-slate-500">New Active Headteacher</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {handoverCompletedNotice.newName}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">School ID</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">
              {handoverCompletedNotice.newCode}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">Sign-In Email</dt>
            <dd className="mt-1 font-mono text-slate-900">{handoverCompletedNotice.newEmail}</dd>
          </div>
        </dl>

        <button
          type="button"
          onClick={() => onEmergencySignOut?.()}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
        >
          Sign Out &amp; Return to Login
        </button>
      </div>
    );
  }

  const activeHeadteacher = settingsData?.headteacher ?? null;
  const staffCandidates = settingsData?.staffCandidates ?? [];
  const handoverLogs = settingsData?.handoverLogs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Headteacher Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Academic oversight across school performance, teacher delivery, student standings, and
            emergency leadership settings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab(tab === 'settings' ? 'school' : 'settings');
              setFeedback(null);
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'settings'
                ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Emergency Settings
          </button>

          <button
            type="button"
            onClick={exportActiveTabCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Report CSV
          </button>
        </div>
      </div>

      {/* Interactive drill-down cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => setTab('school')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
            tab === 'school'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'school' ? 'text-slate-200' : 'text-slate-500'}`}>
            School Performance
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">{schoolAverage}%</p>
          <p className={`mt-1 text-xs ${tab === 'school' ? 'text-slate-200' : 'text-slate-500'}`}>
            Mean avg · {overallPassRate}% pass
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('teachers')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
            tab === 'teachers'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'teachers' ? 'text-slate-200' : 'text-slate-500'}`}>
            Teacher Reports
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
            {data ? data.teacherActivity.length : '—'}
          </p>
          <p className={`mt-1 text-xs ${tab === 'teachers' ? 'text-slate-200' : 'text-slate-500'}`}>
            Faculty attendance &amp; uploads
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('students')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
            tab === 'students'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'students' ? 'text-slate-200' : 'text-slate-500'}`}>
            Student Standings
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
            {data ? data.studentPerformance.length : '—'}
          </p>
          <p className={`mt-1 text-xs ${tab === 'students' ? 'text-slate-200' : 'text-slate-500'}`}>
            Divisions &amp; transcripts
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('dos-reports')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
            tab === 'dos-reports'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p
            className={`text-xs font-medium ${
              tab === 'dos-reports' ? 'text-slate-200' : 'text-slate-500'
            }`}
          >
            DOS Submitted Reports
          </p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">{dosReports.length}</p>
          <p
            className={`mt-1 text-xs ${
              tab === 'dos-reports' ? 'text-slate-200' : 'text-slate-500'
            }`}
          >
            {dosReports.filter((r) => r.status === 'Submitted').length} awaiting review
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
            tab === 'settings'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'settings' ? 'text-slate-200' : 'text-slate-500'}`}>
            Emergency Settings
          </p>
          <p className="mt-2 text-base font-bold truncate">
            {activeHeadteacher ? activeHeadteacher.full_name : 'Seat Open'}
          </p>
          <p className={`mt-1 text-xs ${tab === 'settings' ? 'text-slate-200' : 'text-slate-500'}`}>
            Update Headteacher seat
          </p>
        </button>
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

      {loading || !data ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <>
          {tab === 'school' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Subject Performance Breakdown
                </h2>
              </div>
              {data.subjectPerformance.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No assessment results have been recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-6 py-3">Subject</th>
                        <th className="text-right font-medium px-6 py-3">Recorded Assessments</th>
                        <th className="text-right font-medium px-6 py-3">Average Score</th>
                        <th className="text-right font-medium px-6 py-3">Pass Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.subjectPerformance.map((row) => (
                        <tr key={row.subject_name} className="hover:bg-slate-50">
                          <td className="px-6 py-3.5 font-medium text-slate-900">
                            {row.subject_name}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-600">
                            {row.attempts}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {row.average_percentage}%
                          </td>
                          <td
                            className={`px-6 py-3.5 text-right font-mono font-semibold tabular-nums ${
                              row.pass_rate >= 70 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {row.pass_rate}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'teachers' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Teacher Activity &amp; Attendance Report
                </h2>
              </div>
              {data.teacherActivity.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No teachers are registered yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-6 py-3">Teacher</th>
                        <th className="text-right font-medium px-6 py-3">Subjects</th>
                        <th className="text-right font-medium px-6 py-3">Notes</th>
                        <th className="text-right font-medium px-6 py-3">Quizzes</th>
                        <th className="text-right font-medium px-6 py-3">Exams</th>
                        <th className="text-right font-medium px-6 py-3">Classes Taught</th>
                        <th className="text-right font-medium px-6 py-3">Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.teacherActivity.map((t) => (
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
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                            {t.notes_count}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                            {t.quizzes_count}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                            {t.exams_count}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                            {t.classes_taught}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-emerald-700">
                            {t.attendance_rate}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'students' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Student Academic Performance Roster
                </h2>
              </div>
              {data.studentPerformance.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No students are enrolled yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-6 py-3">Student</th>
                        <th className="text-left font-medium px-6 py-3">Class</th>
                        <th className="text-right font-medium px-6 py-3">Score</th>
                        <th className="text-right font-medium px-6 py-3">Percentage</th>
                        <th className="text-left font-medium px-6 py-3">Division</th>
                        <th className="text-right font-medium px-6 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.studentPerformance.map((st) => (
                        <tr key={st.student_id} className="hover:bg-slate-50">
                          <td className="px-6 py-3.5">
                            <p className="font-medium text-slate-900">{st.full_name}</p>
                            <p className="text-xs font-mono text-slate-500">{st.student_code}</p>
                          </td>
                          <td className="px-6 py-3.5 text-slate-600">{st.class_name}</td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-700">
                            {st.total_score} / {st.total_marks}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {st.percentage}%
                          </td>
                          <td className="px-6 py-3.5 text-slate-700">{st.division}</td>
                          <td
                            className={`px-6 py-3.5 text-right font-semibold ${
                              st.assessments === 0
                                ? 'text-slate-500'
                                : st.status === 'Pass'
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {st.assessments === 0 ? 'Pending' : st.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'dos-reports' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <FileBarChart className="w-4 h-4 text-[#0F2D52]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Academic Reports Submitted by Director of Studies ({dosReports.length})
                  </h2>
                </div>
                <span className="text-xs text-slate-500">
                  Compiled from Teacher reports and term academic performance
                </span>
              </div>

              {dosReports.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No official DOS reports have been submitted to the Headteacher yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dosReports.map((rep) => (
                    <div key={rep.id} className="p-6 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-semibold text-slate-900">
                            {rep.report_title}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Submitted by <span className="font-medium text-slate-700">{rep.dos_name}</span>{' '}
                            (<span className="font-mono">{rep.dos_code}</span>) · {rep.report_category} ·{' '}
                            {rep.academic_term} ({rep.academic_year})
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            rep.status === 'Acknowledged' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {rep.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-5 text-xs font-mono text-slate-600 tabular-nums">
                        <span>Teacher Reports Reviewed: {rep.total_teacher_reports}</span>
                        {rep.school_average !== null && (
                          <span>School Avg: {rep.school_average}%</span>
                        )}
                        {rep.overall_pass_rate !== null && (
                          <span>Overall Pass Rate: {rep.overall_pass_rate}%</span>
                        )}
                        <span className="text-slate-400">{rep.created_at.slice(0, 10)}</span>
                      </div>

                      <p className="text-sm text-slate-800 leading-relaxed">
                        {rep.executive_summary}
                      </p>

                      {rep.key_findings && (
                        <p className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">Key Findings:</span>{' '}
                          {rep.key_findings}
                        </p>
                      )}
                      {rep.recommendations && (
                        <p className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">DOS Recommendations:</span>{' '}
                          {rep.recommendations}
                        </p>
                      )}

                      {rep.status === 'Acknowledged' ? (
                        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                          <span className="font-semibold">
                            Headteacher Remarks ({rep.acknowledged_by || 'Headteacher'}):
                          </span>{' '}
                          {rep.headteacher_remarks || 'Report acknowledged.'}
                        </div>
                      ) : (
                        <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
                          <input
                            type="text"
                            value={dosRemarksDraft[rep.id] ?? ''}
                            onChange={(e) =>
                              setDosRemarksDraft((prev) => ({
                                ...prev,
                                [rep.id]: e.target.value,
                              }))
                            }
                            placeholder="Add Headteacher remarks or directive for the DOS..."
                            maxLength={600}
                            className="flex-1 px-3.5 py-2 text-xs border border-slate-300 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={acknowledgingId === rep.id}
                            onClick={() => handleAcknowledgeDosReport(rep.id)}
                            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {acknowledgingId === rep.id
                              ? 'Acknowledging...'
                              : 'Acknowledge Report'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Emergency Headteacher Change / Handover Form */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Emergency Headteacher Update &amp; Handover
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Immediately update Headteacher credentials, replace the outgoing Headteacher,
                      or transfer leadership to an existing Teacher or DOS.
                    </p>
                  </div>
                </div>

                {/* Current Headteacher Summary */}
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs font-semibold text-slate-700">Current Active Headteacher Seat</p>
                  {activeHeadteacher ? (
                    <dl className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Name &amp; Code</dt>
                        <dd className="mt-0.5 font-semibold text-slate-900">
                          {activeHeadteacher.full_name} ·{' '}
                          <span className="font-mono">{activeHeadteacher.student_code}</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Email</dt>
                        <dd className="mt-0.5 font-mono text-slate-800 truncate">
                          {activeHeadteacher.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Phone</dt>
                        <dd className="mt-0.5 font-mono text-slate-800">
                          {activeHeadteacher.phone || 'Not provided'}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-2 text-xs text-amber-800">
                      No Headteacher account is currently assigned. Fill the form below to assign
                      one immediately.
                    </p>
                  )}
                </div>

                {/* Handover Mode Switcher */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setHandoverMode('replace');
                      setError(null);
                    }}
                    className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      handoverMode === 'replace'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Replace / Update Headteacher
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoverMode('promote');
                      setError(null);
                    }}
                    className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      handoverMode === 'promote'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Transfer to Existing Staff
                  </button>
                </div>

                <form onSubmit={handleEmergencyUpdate} className="space-y-4">
                  {handoverMode === 'replace' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="ht-fullname"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Headteacher Full Name
                        </label>
                        <input
                          id="ht-fullname"
                          type="text"
                          required
                          minLength={2}
                          maxLength={60}
                          value={htName}
                          onChange={(e) => setHtName(e.target.value)}
                          placeholder="Full Name"
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="ht-phone"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Emergency Phone Contact
                        </label>
                        <input
                          id="ht-phone"
                          type="tel"
                          value={htPhone}
                          onChange={(e) => setHtPhone(e.target.value)}
                          placeholder="+250 788 000 000"
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="ht-email"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Headteacher Email Address
                        </label>
                        <input
                          id="ht-email"
                          type="email"
                          required
                          value={htEmail}
                          onChange={(e) => setHtEmail(e.target.value)}
                          placeholder="new.headteacher@school.edu"
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="ht-new-password"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          New Headteacher Password{' '}
                          {!activeHeadteacher ||
                          htEmail.trim().toLowerCase() !== activeHeadteacher.email.toLowerCase() ? (
                            <span className="text-red-700">* (Required for new email)</span>
                          ) : (
                            <span className="text-slate-400">(Leave blank to keep current)</span>
                          )}
                        </label>
                        <input
                          id="ht-new-password"
                          type="password"
                          minLength={8}
                          required={
                            !activeHeadteacher ||
                            htEmail.trim().toLowerCase() !== activeHeadteacher.email.toLowerCase()
                          }
                          value={htNewPassword}
                          onChange={(e) => setHtNewPassword(e.target.value)}
                          placeholder="Minimum 8 characters with letters and numbers"
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="ht-staff-select"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Select Acting / Incoming Staff Member (Teacher or DOS)
                        </label>
                        {staffCandidates.length === 0 ? (
                          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                            No Teacher or DOS accounts are available for promotion yet. Use the
                            “Replace / Update Headteacher” tab to enter a new Headteacher directly.
                          </div>
                        ) : (
                          <select
                            id="ht-staff-select"
                            value={targetStaffId}
                            onChange={(e) => setTargetStaffId(e.target.value)}
                            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                          >
                            {staffCandidates.map((staff) => (
                              <option key={staff.id} value={staff.id}>
                                {staff.full_name} ({staff.role.toUpperCase()} · {staff.student_code}{' '}
                                · {staff.email})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        The current Headteacher seat will be reassigned to Teacher access while
                        preserving all uploaded notes, exams, and historical records.
                      </p>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="ht-reason"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Emergency Reason / Handover Note <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="ht-reason"
                      type="text"
                      required
                      minLength={3}
                      maxLength={250}
                      value={handoverReason}
                      onChange={(e) => setHandoverReason(e.target.value)}
                      placeholder="e.g. Emergency medical leave — immediate leadership transfer"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                    />
                  </div>

                  <div className="pt-3 border-t border-slate-200">
                    <label
                      htmlFor="ht-confirm-pw"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Verify Your Current Password ({user.email}){' '}
                      <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="ht-confirm-pw"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter your current password to authorize change"
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2D52]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      savingHandover || (handoverMode === 'promote' && staffCandidates.length === 0)
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                    {savingHandover
                      ? 'Applying Emergency Update...'
                      : handoverMode === 'promote'
                      ? 'Transfer Headteacher Role Now'
                      : 'Save Emergency Headteacher Update'}
                  </button>
                </form>
              </div>

              {/* Right: Emergency Handover Audit Log */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden h-fit">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">
                    Headteacher Change Audit Log ({handoverLogs.length})
                  </h2>
                </div>
                {handoverLogs.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No emergency Headteacher changes have been recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                    {handoverLogs.map((log) => (
                      <div key={log.id} className="px-6 py-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-800">{log.mode}</span>
                          <span className="font-mono tabular-nums">{log.created_at}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900">
                          {log.previous_name} → {log.new_name}
                        </p>
                        <p className="text-xs font-mono text-slate-500 truncate">
                          {log.previous_email} → {log.new_email}
                        </p>
                        <p className="text-xs text-slate-700">Reason: {log.reason}</p>
                        <p className="text-[11px] text-slate-400">
                          Authorized by {log.changed_by_name} ({log.changed_by_role})
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

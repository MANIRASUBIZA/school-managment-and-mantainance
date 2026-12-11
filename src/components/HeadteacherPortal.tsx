import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest, toCsv, triggerTextDownload } from '../lib/api';
import type { ReportsOverview } from '../types';

type HeadteacherTab = 'school' | 'teachers' | 'students';

interface HeadteacherPortalProps {
  token: string;
}

export const HeadteacherPortal: React.FC<HeadteacherPortalProps> = ({ token }) => {
  const [tab, setTab] = useState<HeadteacherTab>('school');
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<ReportsOverview>('/api/reports/overview', { token })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load reports.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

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
        ['Code', 'Teacher', 'Email', 'Phone', 'Subjects', 'Notes', 'Quizzes', 'Exams', 'Classes Taught', 'Attendance (%)'],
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
    } else {
      const csv = toCsv(
        ['Student ID', 'Name', 'Class', 'Assessments', 'Score', 'Total Marks', 'Percentage', 'Division', 'Status'],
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
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Headteacher Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Academic oversight across school performance, teacher delivery, and student standings.
          </p>
        </div>

        <button
          type="button"
          onClick={exportActiveTabCsv}
          disabled={!data}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Export Report CSV
        </button>
      </div>

      {/* Three interactive drill-down cards (upgrading headteacher.html) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <button
          type="button"
          onClick={() => setTab('school')}
          className={`text-left p-6 rounded-xl border transition-colors cursor-pointer ${
            tab === 'school'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'school' ? 'text-slate-200' : 'text-slate-500'}`}>
            School Performance Reports
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums">{schoolAverage}%</p>
          <p className={`mt-1 text-xs ${tab === 'school' ? 'text-slate-200' : 'text-slate-500'}`}>
            Mean subject average · {overallPassRate}% student pass rate
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('teachers')}
          className={`text-left p-6 rounded-xl border transition-colors cursor-pointer ${
            tab === 'teachers'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'teachers' ? 'text-slate-200' : 'text-slate-500'}`}>
            Teacher Reports
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums">
            {data ? data.teacherActivity.length : '—'}
          </p>
          <p className={`mt-1 text-xs ${tab === 'teachers' ? 'text-slate-200' : 'text-slate-500'}`}>
            Active teaching staff · attendance &amp; uploads
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab('students')}
          className={`text-left p-6 rounded-xl border transition-colors cursor-pointer ${
            tab === 'students'
              ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${tab === 'students' ? 'text-slate-200' : 'text-slate-500'}`}>
            Student Performance
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums">
            {data ? data.studentPerformance.length : '—'}
          </p>
          <p className={`mt-1 text-xs ${tab === 'students' ? 'text-slate-200' : 'text-slate-500'}`}>
            Individual transcripts &amp; division rankings
          </p>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {tab === 'school' && (
            <>
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Subject Performance Breakdown
                </h2>
              </div>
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
            </>
          )}

          {tab === 'teachers' && (
            <>
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Teacher Activity &amp; Attendance Report
                </h2>
              </div>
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
            </>
          )}

          {tab === 'students' && (
            <>
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Student Academic Performance Roster
                </h2>
              </div>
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
            </>
          )}
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileBarChart,
  Printer,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest, triggerTextDownload } from '../lib/api';
import type { PublicStudentReport } from '../types';

interface StudentReportSiteProps {
  onBackHome: () => void;
  onNavigateLogin: () => void;
}

const DEFAULT_TERMS = ['ALL', 'Term 1', 'Term 2', 'Term 3'];

export const StudentReportSite: React.FC<StudentReportSiteProps> = ({
  onBackHome,
  onNavigateLogin,
}) => {
  const [studentCode, setStudentCode] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('ALL');
  const [report, setReport] = useState<PublicStudentReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLookup(e: React.FormEvent, overrideTerm?: string) {
    e.preventDefault();
    const cleanedCode = studentCode.trim().toUpperCase();
    if (!cleanedCode) {
      setError('Enter your Student Code (for example STD001) to view your report.');
      return;
    }

    const termToUse = overrideTerm ?? selectedTerm;
    setLoading(true);
    setError(null);

    try {
      const data = await apiRequest<PublicStudentReport>(
        `/api/public/student-report?code=${encodeURIComponent(cleanedCode)}&term=${encodeURIComponent(
          termToUse
        )}`
      );
      setReport(data);
    } catch (err) {
      setReport(null);
      setError(
        err instanceof Error ? err.message : 'Unable to retrieve student report for this code.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleTermSwitch(newTerm: string) {
    setSelectedTerm(newTerm);
    if (!studentCode.trim() || !report) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<PublicStudentReport>(
        `/api/public/student-report?code=${encodeURIComponent(
          studentCode.trim().toUpperCase()
        )}&term=${encodeURIComponent(newTerm)}`
      );
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to filter report by term.');
    } finally {
      setLoading(false);
    }
  }

  function handleDownloadReportTxt() {
    if (!report) return;
    const termHeading = report.termFilter === 'ALL' ? 'All Terms' : report.termFilter;
    const lines = [
      'SCHOOL MANAGEMENT SYSTEM — OFFICIAL END-OF-TERM STUDENT REPORT',
      '====================================================================',
      `Student Name       : ${report.student.full_name}`,
      `Student Code       : ${report.student.student_code}`,
      `Class              : ${report.student.class_name}`,
      `Academic Year      : ${report.student.academic_year}`,
      `Admission Status   : ${report.student.admission_status}`,
      `Report Term Scope  : ${termHeading}`,
      '--------------------------------------------------------------------',
      `Assessments        : ${report.summary.assessments}`,
      `Total Score        : ${report.summary.totalScore} / ${report.summary.totalMarks}`,
      `Average Percentage : ${report.summary.percentage}%`,
      `Division Standing  : ${report.summary.division}`,
      `Overall Status     : ${report.summary.overallStatus}`,
      `Pass Mark Policy   : ${report.studyContext.pass_mark_percent}% (Promotion Min: ${report.studyContext.required_promotion_marks}%)`,
      '====================================================================',
      '',
      'SUBJECT BREAKDOWN:',
      ...(report.results.length === 0
        ? ['No assessments recorded for the selected term yet.']
        : report.results.map(
            (r, idx) =>
              `${idx + 1}. ${r.subject_name} | ${r.academic_term || 'Term 1'} | ${
                r.assessment_title
              } (${r.assessment_type}) : ${r.score}/${r.total_marks} | Grade ${r.grade} | ${
                r.status
              }`
          )),
      '',
      `Generated on ${new Date().toISOString().slice(0, 10)}`,
    ];
    triggerTextDownload(
      lines.join('\n'),
      `student_report_${report.student.student_code}_${termHeading.replace(/\s+/g, '_')}.txt`,
      'text/plain;charset=utf-8'
    );
  }

  const termOptions = Array.from(
    new Set([...DEFAULT_TERMS, ...(report?.availableTerms ?? [])])
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Top Bar (Hidden when printing) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 print:hidden">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Home
            </button>
            <span className="text-slate-300">|</span>
            <span className="font-display text-base font-bold tracking-tight text-[#0F2D52] whitespace-nowrap shrink-0">
              End-of-Term Student Report Site
            </span>
          </div>

          <button
            type="button"
            onClick={onNavigateLogin}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Portal Sign In
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 space-y-6">
        {/* Lookup Panel */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 print:hidden">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-semibold text-[#0F2D52] tracking-wide">
                END-OF-TERM RESULTS VERIFICATION
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">
                Check Your End-of-Term Academic Report
              </h1>
              <p className="mt-1.5 text-sm text-slate-500 max-w-2xl">
                Enter your official Student Code to look up your term marks, grades, division
                standing, and promotion eligibility without signing into the student portal.
              </p>
            </div>
            <FileBarChart className="w-7 h-7 text-[#0F2D52] shrink-0 hidden sm:block" />
          </div>

          <form
            onSubmit={(e) => handleLookup(e)}
            className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end"
          >
            <div className="sm:col-span-6">
              <label
                htmlFor="report-student-code"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Student Code
              </label>
              <input
                id="report-student-code"
                type="text"
                required
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                placeholder="Enter Student Code (e.g. STD001)"
                className="w-full px-4 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="report-term-select"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Academic Term
              </label>
              <select
                id="report-term-select"
                value={selectedTerm}
                onChange={(e) => handleTermSwitch(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {termOptions.map((term) => (
                  <option key={term} value={term}>
                    {term === 'ALL' ? 'All Terms' : term}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Search className="w-4 h-4" />
                {loading ? 'Checking...' : 'Look Up Marks'}
              </button>
            </div>
          </form>

          {error && (
            <div className="mt-5 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Official Report Card */}
        {report && (
          <section className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div>
                  <p className="text-xs font-semibold text-[#0F2D52]">
                    OFFICIAL END-OF-TERM ACADEMIC REPORT CARD
                  </p>
                  <h2 className="mt-1 text-xl font-bold text-slate-900">
                    {report.student.full_name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                    Code: {report.student.student_code} · Class: {report.student.class_name} ·
                    Year: {report.student.academic_year} · Scope:{' '}
                    {report.termFilter === 'ALL' ? 'All Terms' : report.termFilter}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 print:hidden">
                  <button
                    type="button"
                    onClick={handleDownloadReportTxt}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Slip (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Report Card
                  </button>
                </div>
              </div>

              {/* 4 KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
                  <p className="text-xs text-slate-500 font-medium">Assessments Graded</p>
                  <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                    {report.summary.assessments}
                  </p>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
                  <p className="text-xs text-slate-500 font-medium">Total Score</p>
                  <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                    {report.summary.totalScore} / {report.summary.totalMarks}
                  </p>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
                  <p className="text-xs text-slate-500 font-medium">Overall Average</p>
                  <p className="mt-2 text-2xl font-bold font-mono text-[#0F2D52] tabular-nums">
                    {report.summary.assessments > 0 ? `${report.summary.percentage}%` : '—'}
                  </p>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
                  <p className="text-xs text-slate-500 font-medium">Standing &amp; Promotion</p>
                  <p className="mt-2 text-base font-bold text-slate-900">
                    {report.summary.division}
                  </p>
                  <p
                    className={`mt-1 text-xs font-semibold ${
                      report.summary.overallStatus === 'Pass'
                        ? 'text-emerald-700'
                        : report.summary.overallStatus === 'Fail'
                        ? 'text-red-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {report.summary.overallStatus} ·{' '}
                    {report.summary.assessments === 0
                      ? 'Pending marks'
                      : report.summary.meetsPromotionThreshold
                      ? 'Meets promotion threshold'
                      : `Below ${report.studyContext.required_promotion_marks}% promotion mark`}
                  </p>
                </div>
              </div>

              {/* Subject & Assessment Marks Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Subject Marks &amp; Grades
                  </h3>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Pass Mark: {report.studyContext.pass_mark_percent}% · Promotion Mark:{' '}
                    {report.studyContext.required_promotion_marks}%
                  </span>
                </div>

                {report.results.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No assessment marks have been published for{' '}
                    {report.termFilter === 'ALL' ? 'this student' : report.termFilter} yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-white text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-3">Subject</th>
                          <th className="text-left font-medium px-5 py-3">Term</th>
                          <th className="text-left font-medium px-5 py-3">Assessment</th>
                          <th className="text-left font-medium px-5 py-3">Type</th>
                          <th className="text-right font-medium px-5 py-3">Score</th>
                          <th className="text-right font-medium px-5 py-3">%</th>
                          <th className="text-center font-medium px-5 py-3">Grade</th>
                          <th className="text-right font-medium px-5 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.results.map((r) => {
                          const pct =
                            r.total_marks > 0 ? Math.round((r.score / r.total_marks) * 100) : 0;
                          return (
                            <tr key={r.id} className="hover:bg-slate-50">
                              <td className="px-5 py-3 font-medium text-slate-900">
                                {r.subject_name}
                              </td>
                              <td className="px-5 py-3 text-xs text-slate-600">
                                {r.academic_term || 'Term 1'}
                              </td>
                              <td className="px-5 py-3 text-slate-700">{r.assessment_title}</td>
                              <td className="px-5 py-3 text-xs text-slate-500">
                                {r.assessment_type}
                              </td>
                              <td className="px-5 py-3 text-right font-mono tabular-nums">
                                {r.score}/{r.total_marks}
                              </td>
                              <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                                {pct}%
                              </td>
                              <td className="px-5 py-3 text-center font-mono font-bold text-[#0F2D52]">
                                {r.grade}
                              </td>
                              <td
                                className={`px-5 py-3 text-right font-semibold ${
                                  r.status === 'Pass' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {r.status}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    Verified official record · Active School Calendar:{' '}
                    {report.studyContext.current_term} {report.studyContext.academic_year}
                  </span>
                </div>
                <span className="font-mono">
                  Admission Status: {report.student.admission_status}
                </span>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};

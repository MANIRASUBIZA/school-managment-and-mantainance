import React from 'react';
import { ArrowRight, BookOpen, FileBarChart, ShieldCheck, Users } from 'lucide-react';
import type { PublicSummary } from '../types';

interface LandingViewProps {
  summary: PublicSummary | null;
  onNavigateAuth: (mode: 'login' | 'register' | 'claim-admin') => void;
  onOpenReportSite: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  summary,
  onNavigateAuth,
  onOpenReportSite,
}) => {
  const counts = summary?.counts;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            className="font-display text-lg font-bold tracking-tight text-[#0F2D52] whitespace-nowrap shrink-0"
          >
            School Management
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#overview"
              className="hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </a>
            <a
              href="#portals"
              className="hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0"
            >
              Role Portals
            </a>
            <a
              href="#academics"
              className="hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0"
            >
              Academics
            </a>
            <button
              type="button"
              onClick={onOpenReportSite}
              className="hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Report Site
            </button>
            <a
              href="#getting-started"
              className="hover:text-[#0F2D52] transition-colors whitespace-nowrap shrink-0"
            >
              Quick Guide
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section id="overview" className="max-w-6xl mx-auto px-6 pt-16 pb-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-sm font-medium text-slate-500 mb-3">
                Unified Academic Portal · Student, Teacher, DOS, Headteacher &amp; Admin
              </p>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] max-w-2xl">
                School Management in one unified workspace.
              </h1>
              <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                Access lecture notes, take auto-graded quizzes, download examinations, review
                academic transcripts, and manage school-wide records backed by a live relational
                database.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigateAuth('register')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors whitespace-nowrap cursor-pointer"
                >
                  Create Account
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateAuth(summary?.adminClaimRequired ? 'claim-admin' : 'login')
                  }
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0F2D52] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {summary?.adminClaimRequired ? 'Set Up Admin Account' : 'Sign In to Portal'}
                </button>
                <button
                  type="button"
                  onClick={onOpenReportSite}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0F2D52] bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileBarChart className="w-4 h-4" />
                  End-of-Term Report Site
                </button>
              </div>
            </div>

            {/* Right panel: Structured Academic Summary */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Live School Directory &amp; Repository
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  All school pages consolidated inside one persistent SQLite database.
                </p>

                <dl className="mt-6 divide-y divide-slate-100">
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Enrolled Students</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {counts ? counts.students : '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Active Faculty</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {counts ? counts.teachers : '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Directors of Studies (DOS)</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {counts ? counts.dos : '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Curriculum Subjects</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {counts ? counts.subjects : '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Published Notes, Quizzes &amp; Exams</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {counts ? counts.notes + counts.quizzes + counts.exams : '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between text-sm">
                    <dt className="text-slate-600">Headteacher Seat</dt>
                    <dd className="font-semibold text-slate-900">
                      {summary ? (summary.headteacherExists ? 'Assigned (1 of 1)' : 'Open (0 of 1)') : '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500">
                {summary?.adminClaimRequired
                  ? 'First-run setup ready: claim the single Administrator account to unlock all management modules.'
                  : 'Single-seat governance active for the Administrator and Headteacher accounts.'}
              </div>
            </div>
          </div>

          {/* 4-column metric strip below hero split */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Study Notes</p>
              <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {counts ? counts.notes : '0'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Downloadable &amp; readable inline</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Interactive Quizzes</p>
              <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {counts ? counts.quizzes : '0'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Auto-graded into transcripts</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Examinations</p>
              <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {counts ? counts.exams : '0'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Term, mid-term &amp; practical papers</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Core Subjects</p>
              <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {counts ? counts.subjects : '0'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Configured by administrator</p>
            </div>
          </div>
        </section>

        {/* Role Portals Section */}
        <section id="portals" className="border-t border-slate-200 bg-white">
          <div className="max-w-6xl mx-auto px-6 py-16">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Five dedicated workspaces, connected by one database
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Every workflow from teacher timetables and study system rules to emergency
                headteacher handover shares live relational tables.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-6">
              <div className="lg:col-span-3 p-6 border border-slate-200 rounded-xl bg-[#F8FAFC]">
                <div className="flex items-center gap-3 text-[#0F2D52]">
                  <BookOpen className="w-5 h-5" />
                  <h3 className="text-base font-semibold text-slate-900">01. Student Portal</h3>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Browse and download class notes, view published class timetables, complete
                  interactive multiple-choice quizzes with instant grading, download examination
                  papers, and inspect overall division transcripts.
                </p>
                <p className="mt-4 text-xs text-slate-500">
                  Notes · Class Timetable · Interactive Quizzes · Academic Results
                </p>
              </div>

              <div className="lg:col-span-3 p-6 border border-slate-200 rounded-xl bg-[#F8FAFC]">
                <div className="flex items-center gap-3 text-[#0F2D52]">
                  <Users className="w-5 h-5" />
                  <h3 className="text-base font-semibold text-slate-900">02. Teacher Workspace</h3>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Dedicated teacher workspace to follow DOS timetables, take Senior class attendance
                  by subject, upload lecture notes, author quizzes and formal exams, record grades,
                  and submit term reports to the DOS.
                </p>
                <p className="mt-4 text-xs text-slate-500">
                  My Timetable · Class Attendance · Gradebook · Report to DOS
                </p>
              </div>

              <div className="lg:col-span-2 p-6 border border-slate-200 rounded-xl bg-[#F8FAFC]">
                <div className="flex items-center gap-3 text-[#0F2D52]">
                  <BookOpen className="w-5 h-5" />
                  <h3 className="text-base font-semibold text-slate-900">
                    03. DOS Control Center
                  </h3>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Prepare teacher timetables, govern study modes and pass marks, review academic
                  reports from teachers, and submit compiled reports to the Headteacher.
                </p>
                <p className="mt-4 text-xs text-slate-500">
                  Timetables · Study Control · Teacher &amp; HT Reports
                </p>
              </div>

              <div className="lg:col-span-2 p-6 border border-slate-200 rounded-xl bg-[#F8FAFC]">
                <div className="flex items-center gap-3 text-[#0F2D52]">
                  <FileBarChart className="w-5 h-5" />
                  <h3 className="text-base font-semibold text-slate-900">
                    04. Headteacher Oversight
                  </h3>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Reserved for one registered Headteacher. Review school performance and reports
                  submitted by the DOS, and execute emergency leadership handovers when needed.
                </p>
                <p className="mt-4 text-xs text-slate-500">
                  Single Account · DOS Reports · Emergency Settings
                </p>
              </div>

              <div className="lg:col-span-2 p-6 border border-slate-200 rounded-xl bg-[#F8FAFC]">
                <div className="flex items-center gap-3 text-[#0F2D52]">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="text-base font-semibold text-slate-900">
                    05. Administrator Console
                  </h3>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Reserved for one Administrator. Manage user accounts, configure curriculum
                  subjects, export school CSV reports, and download full SQLite backups.
                </p>
                <p className="mt-4 text-xs text-slate-500">
                  Single Account · Users &amp; Subjects · SQLite Backup
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Academics & Quick Guide Section */}
        <section id="academics" className="max-w-6xl mx-auto px-6 py-16">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Centralized Academic Records &amp; Governance
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Keep curriculum materials, assessments, faculty contact details, attendance logs,
                and financial ledgers structured in a single place with clear accountability across
                every school role.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                <li>· Strictly one Administrator account and one Headteacher account</li>
                <li>· Required phone numbers for all registered teachers</li>
                <li>· Automated grading (A–F) and division transcripts updated immediately</li>
                <li>· One-click CSV reports and full SQL or JSON database backups</li>
              </ul>
            </div>

            <div id="getting-started" className="bg-white border border-slate-200 rounded-xl p-7">
              <h2 className="text-xl font-bold tracking-tight text-slate-900">
                Quick Start Guide
              </h2>
              <ol className="mt-4 space-y-3 text-sm text-slate-600 list-decimal list-inside">
                <li>
                  <span className="font-medium text-slate-900">Students:</span> Register as a
                  Student or sign in, then open <span className="font-medium">Student Portal</span>{' '}
                  to view notes, class timetables, quizzes, exams, and results.
                </li>
                <li>
                  <span className="font-medium text-slate-900">Teachers:</span> Register with your
                  phone number, then open <span className="font-medium">Teacher Workspace</span> to
                  check your DOS timetable, take class attendance, and publish notes or assessments.
                </li>
                <li>
                  <span className="font-medium text-slate-900">Director of Studies (DOS):</span>{' '}
                  Prepare conflict-free teacher timetables, set active study modes and pass marks,
                  and supervise curriculum delivery.
                </li>
                <li>
                  <span className="font-medium text-slate-900">Headteacher:</span> Register the
                  single Headteacher account to inspect school, teacher, and student performance
                  reports or perform emergency leadership updates.
                </li>
                <li>
                  <span className="font-medium text-slate-900">Administrator:</span> Claim the
                  single first-run Admin account to manage users, subjects, financial &amp;
                  attendance reports, and database backups.
                </li>
              </ol>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>&copy; 2026 School Management System · Created by Elie</p>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={onOpenReportSite}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Student Report Site
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('register')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Register
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

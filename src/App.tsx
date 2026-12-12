import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Compass,
  Database,
  FileBarChart,
  FileText,
  GraduationCap,
  LogOut,
  Menu,
  Send,
  Settings,
  ShieldCheck,
  Sliders,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AdminPortal, type AdminSection } from './components/AdminPortal';
import { AuthView } from './components/AuthView';
import { DosPortal, type DosSection } from './components/DosPortal';
import { HeadteacherPortal } from './components/HeadteacherPortal';
import { LandingView } from './components/LandingView';
import { StudentPortal, type StudentSection } from './components/StudentPortal';
import { StudentReportSite } from './components/StudentReportSite';
import { TeacherPortal, type TeacherSection } from './components/TeacherPortal';
import { apiRequest } from './lib/api';
import type { PublicSummary, User } from './types';

type WorkspaceRoute =
  | 'start'
  | 'student-overview'
  | 'student-admission'
  | 'student-notes'
  | 'student-quizzes'
  | 'student-exams'
  | 'student-results'
  | 'student-timetable'
  | 'teacher-notes'
  | 'teacher-quiz'
  | 'teacher-exam'
  | 'teacher-gradebook'
  | 'teacher-attendance'
  | 'teacher-timetable'
  | 'teacher-reports'
  | 'dos-overview'
  | 'dos-timetable'
  | 'dos-study-control'
  | 'dos-supervision'
  | 'dos-reports'
  | 'headteacher'
  | 'headteacher-dos-reports'
  | 'headteacher-settings'
  | 'admin-overview'
  | 'admin-admissions'
  | 'admin-users'
  | 'admin-subjects'
  | 'admin-reports'
  | 'admin-backup';

interface NavEntry {
  route: WorkspaceRoute;
  label: string;
  icon: React.ReactNode;
}

export function App() {
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [screen, setScreen] = useState<'landing' | 'auth' | 'report-site' | 'workspace'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (window.location.hash === '#report' || params.get('page') === 'report') {
        return 'report-site';
      }
    }
    return 'landing';
  });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register' | 'claim-admin'>('login');

  // Session held strictly in React memory (never persisted to localStorage/sessionStorage)
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [directory, setDirectory] = useState<User[]>([]);
  const [activeRoute, setActiveRoute] = useState<WorkspaceRoute>('start');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const data = await apiRequest<PublicSummary>('/api/public/summary');
      setSummary(data);
    } catch {
      // Keep UI responsive even if summary fetch fails transiently
    }
  }, []);

  const loadDirectory = useCallback(async (authToken: string) => {
    try {
      const res = await apiRequest<{ users: User[] }>('/api/directory', { token: authToken });
      setDirectory(res.users);
    } catch {
      // Ignore if token expired
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  function getDefaultRouteForRole(role: User['role']): WorkspaceRoute {
    switch (role) {
      case 'admin':
        return 'admin-overview';
      case 'headteacher':
        return 'headteacher';
      case 'dos':
        return 'dos-overview';
      case 'teacher':
        return 'teacher-timetable';
      default:
        return 'student-overview';
    }
  }

  function handleAuthComplete(signedInUser: User, authToken: string, showWelcome?: boolean) {
    setUser(signedInUser);
    setToken(authToken);
    setActiveRoute(showWelcome ? 'start' : getDefaultRouteForRole(signedInUser.role));
    setScreen('workspace');
    loadDirectory(authToken);
    loadSummary();
  }

  function handleSignOut() {
    setUser(null);
    setToken(null);
    setDirectory([]);
    setScreen('landing');
    loadSummary();
  }

  if (screen === 'report-site') {
    return (
      <StudentReportSite
        onBackHome={() => setScreen(user && token ? 'workspace' : 'landing')}
        onNavigateLogin={() => {
          setAuthInitialMode('login');
          loadSummary();
          setScreen('auth');
        }}
      />
    );
  }

  if (screen === 'landing' || !user || !token) {
    if (screen === 'auth') {
      return (
        <AuthView
          initialMode={authInitialMode}
          summary={summary}
          onBackHome={() => setScreen('landing')}
          onAuthComplete={handleAuthComplete}
        />
      );
    }
    return (
      <LandingView
        summary={summary}
        onNavigateAuth={(mode) => {
          setAuthInitialMode(mode);
          loadSummary();
          setScreen('auth');
        }}
        onOpenReportSite={() => setScreen('report-site')}
      />
    );
  }

  // Strict portal isolation per role:
  // - Teacher dashboard: no Student portal
  // - DOS dashboard: no Student or Teacher portal
  // - Headteacher dashboard: no Student, Teacher, or DOS portal
  const canAccessStudent = user.role === 'student' || user.role === 'admin';
  const canAccessTeacher = user.role === 'teacher' || user.role === 'admin';
  const canAccessDos = user.role === 'dos' || user.role === 'admin';
  const canAccessHeadteacher = user.role === 'headteacher' || user.role === 'admin';
  const canAccessAdmin = user.role === 'admin';

  const navGroups: Array<{ title: string; items: NavEntry[] }> = [
    {
      title: 'General',
      items: [
        { route: 'start', label: 'Start Guide', icon: <Compass className="w-4 h-4" /> },
      ],
    },
  ];

  if (canAccessStudent) {
    navGroups.push({
      title: 'Student Portal',
      items: [
        { route: 'student-overview', label: 'Student Dashboard', icon: <GraduationCap className="w-4 h-4" /> },
        { route: 'student-admission', label: 'Admission & Renewal', icon: <Award className="w-4 h-4" /> },
        { route: 'student-notes', label: 'Notes Portal', icon: <BookOpen className="w-4 h-4" /> },
        { route: 'student-quizzes', label: 'Quiz Portal', icon: <ClipboardList className="w-4 h-4" /> },
        { route: 'student-exams', label: 'Exam Portal', icon: <FileText className="w-4 h-4" /> },
        { route: 'student-results', label: 'Results Transcript', icon: <FileBarChart className="w-4 h-4" /> },
        { route: 'student-timetable', label: 'Class Timetable', icon: <CalendarClock className="w-4 h-4" /> },
      ],
    });
  }

  if (canAccessTeacher) {
    navGroups.push({
      title: 'Teacher Workspace',
      items: [
        { route: 'teacher-timetable', label: 'My Timetable', icon: <CalendarClock className="w-4 h-4" /> },
        { route: 'teacher-attendance', label: 'Attendance', icon: <CalendarCheck className="w-4 h-4" /> },
        { route: 'teacher-notes', label: 'Upload Notes', icon: <Upload className="w-4 h-4" /> },
        { route: 'teacher-quiz', label: 'Create Quiz', icon: <ClipboardList className="w-4 h-4" /> },
        { route: 'teacher-exam', label: 'Create Exam', icon: <FileText className="w-4 h-4" /> },
        { route: 'teacher-gradebook', label: 'Record Results', icon: <GraduationCap className="w-4 h-4" /> },
        { route: 'teacher-reports', label: 'Report to DOS', icon: <Send className="w-4 h-4" /> },
      ],
    });
  }

  if (canAccessDos) {
    navGroups.push({
      title: 'DOS Control Center',
      items: [
        { route: 'dos-overview', label: 'DOS Overview', icon: <BookOpen className="w-4 h-4" /> },
        { route: 'dos-timetable', label: 'Teacher Timetables', icon: <CalendarClock className="w-4 h-4" /> },
        { route: 'dos-study-control', label: 'Study System Control', icon: <Sliders className="w-4 h-4" /> },
        { route: 'dos-supervision', label: 'Curriculum & Supervision', icon: <ClipboardCheck className="w-4 h-4" /> },
        { route: 'dos-reports', label: 'Teacher & HT Reports', icon: <FileBarChart className="w-4 h-4" /> },
      ],
    });
  }

  if (canAccessHeadteacher) {
    navGroups.push({
      title: 'Headteacher',
      items: [
        { route: 'headteacher', label: 'Oversight & Analytics', icon: <FileBarChart className="w-4 h-4" /> },
        { route: 'headteacher-dos-reports', label: 'DOS Submitted Reports', icon: <ClipboardCheck className="w-4 h-4" /> },
        { route: 'headteacher-settings', label: 'Emergency Settings', icon: <Settings className="w-4 h-4" /> },
      ],
    });
  }

  if (canAccessAdmin) {
    navGroups.push({
      title: 'Admin Console',
      items: [
        { route: 'admin-overview', label: 'Admin Dashboard', icon: <ShieldCheck className="w-4 h-4" /> },
        {
          route: 'admin-admissions',
          label:
            summary && summary.pendingAdmissions > 0
              ? `Admissions (${summary.pendingAdmissions})`
              : 'Admissions & Promotion',
          icon: <Award className="w-4 h-4" />,
        },
        { route: 'admin-users', label: 'Manage Users', icon: <Users className="w-4 h-4" /> },
        { route: 'admin-subjects', label: 'Manage Subjects', icon: <BookOpen className="w-4 h-4" /> },
        { route: 'admin-reports', label: 'School Reports', icon: <FileBarChart className="w-4 h-4" /> },
        { route: 'admin-backup', label: 'Database Backup', icon: <Database className="w-4 h-4" /> },
      ],
    });
  }

  function getBreadcrumb(route: WorkspaceRoute): string {
    const map: Record<WorkspaceRoute, string> = {
      start: 'General / Start Guide',
      'student-overview': 'Student Portal / Dashboard',
      'student-admission': 'Student Portal / Admission & Annual Renewal',
      'student-notes': 'Student Portal / Notes',
      'student-quizzes': 'Student Portal / Quizzes',
      'student-exams': 'Student Portal / Examinations',
      'student-results': 'Student Portal / Results',
      'student-timetable': 'Student Portal / Class Timetable',
      'teacher-notes': 'Teacher Workspace / Upload Notes',
      'teacher-quiz': 'Teacher Workspace / Create Quiz',
      'teacher-exam': 'Teacher Workspace / Create Exam',
      'teacher-gradebook': 'Teacher Workspace / Record Results',
      'teacher-attendance': 'Teacher Workspace / Student Attendance',
      'teacher-timetable': 'Teacher Workspace / My Timetable',
      'teacher-reports': 'Teacher Workspace / Report to DOS',
      'dos-overview': 'DOS Control Center / Overview',
      'dos-timetable': 'DOS Control Center / Teacher Timetables',
      'dos-study-control': 'DOS Control Center / Study System Control',
      'dos-supervision': 'DOS Control Center / Curriculum & Supervision',
      'dos-reports': 'DOS Control Center / Teacher & HT Reports',
      headteacher: 'Headteacher / Oversight Dashboard',
      'headteacher-dos-reports': 'Headteacher / DOS Submitted Reports',
      'headteacher-settings': 'Headteacher / Emergency Settings',
      'admin-overview': 'Admin Console / Dashboard',
      'admin-admissions': 'Admin Console / Admissions & Promotion Policy',
      'admin-users': 'Admin Console / Manage Users',
      'admin-subjects': 'Admin Console / Manage Subjects',
      'admin-reports': 'Admin Console / School Reports',
      'admin-backup': 'Admin Console / Database Backup',
    };
    return map[route];
  }

  function mapStudentSection(route: WorkspaceRoute): StudentSection {
    if (route === 'student-admission') return 'admission';
    if (route === 'student-notes') return 'notes';
    if (route === 'student-quizzes') return 'quizzes';
    if (route === 'student-exams') return 'exams';
    if (route === 'student-results') return 'results';
    if (route === 'student-timetable') return 'timetable';
    return 'overview';
  }

  function mapTeacherSection(route: WorkspaceRoute): TeacherSection {
    if (route === 'teacher-quiz') return 'create-quiz';
    if (route === 'teacher-exam') return 'create-exam';
    if (route === 'teacher-gradebook') return 'gradebook';
    if (route === 'teacher-attendance') return 'attendance';
    if (route === 'teacher-timetable') return 'timetable';
    if (route === 'teacher-reports') return 'reports';
    return 'notes';
  }

  function mapDosSection(route: WorkspaceRoute): DosSection {
    if (route === 'dos-timetable') return 'timetable';
    if (route === 'dos-study-control') return 'study-control';
    if (route === 'dos-supervision') return 'supervision';
    if (route === 'dos-reports') return 'reports';
    return 'overview';
  }

  function mapAdminSection(route: WorkspaceRoute): AdminSection {
    if (route === 'admin-admissions') return 'admissions';
    if (route === 'admin-users') return 'users';
    if (route === 'admin-subjects') return 'subjects';
    if (route === 'admin-reports') return 'reports';
    if (route === 'admin-backup') return 'backup';
    return 'overview';
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
        <span className="font-display text-base font-bold text-[#0F2D52] whitespace-nowrap">
          School Management
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {navGroups.map((group) => (
          <div key={group.title}>
            <p className="px-3 mb-2 text-[11px] font-semibold text-slate-400 tracking-wide">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = activeRoute === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => {
                      setActiveRoute(item.route);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-[#0F2D52] text-white font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200">
        <p className="text-xs font-semibold text-slate-900 truncate">{user.full_name}</p>
        <p className="text-xs text-slate-500 capitalize truncate">
          {user.role} · {user.student_code}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white h-full border-r border-slate-200 shadow-lg">
            {sidebarContent}
          </div>
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-6 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-600 truncate">
              {getBreadcrumb(activeRoute)}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
              {user.full_name} · <span className="capitalize">{user.role}</span>
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8">
          {/* START GUIDE (start.html) */}
          {activeRoute === 'start' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">
                  Welcome, {user.full_name}
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  {user.student_code} · <span className="capitalize">{user.role}</span> ·{' '}
                  {user.class_name}
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-7 space-y-5">
                <h2 className="text-base font-semibold text-slate-900">
                  School Management Quick Navigation
                </h2>
                <ol className="space-y-3 text-sm text-slate-600 list-decimal list-inside">
                  {canAccessStudent && (
                    <li>
                      To access course notes, take interactive quizzes, download examinations, and
                      view your transcript, open the{' '}
                      <button
                        type="button"
                        onClick={() => setActiveRoute('student-overview')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        Student Portal
                      </button>{' '}
                      or open the{' '}
                      <button
                        type="button"
                        onClick={() => setScreen('report-site')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        End-of-Term Student Report Site
                      </button>
                      .
                    </li>
                  )}
                  {canAccessTeacher && (
                    <li>
                      To view your published timetable, take class attendance, upload lecture notes,
                      record grades, or submit reports to the DOS, open the{' '}
                      <button
                        type="button"
                        onClick={() => setActiveRoute('teacher-timetable')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        Teacher Workspace
                      </button>
                      .
                    </li>
                  )}
                  {canAccessDos && (
                    <li>
                      To prepare teacher timetables, manage study hours and pass marks, review
                      teacher reports, and submit compiled reports to the Headteacher, open the{' '}
                      <button
                        type="button"
                        onClick={() => setActiveRoute('dos-overview')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        DOS Control Center
                      </button>
                      .
                    </li>
                  )}
                  {canAccessHeadteacher && (
                    <li>
                      To inspect school-wide pass rates, review DOS submitted reports, or update
                      Headteacher credentials in an emergency, open{' '}
                      <button
                        type="button"
                        onClick={() => setActiveRoute('headteacher')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        Headteacher Oversight
                      </button>
                      .
                    </li>
                  )}
                  {canAccessAdmin && (
                    <li>
                      To manage users, curriculum subjects, financial and attendance reports, or
                      download SQLite backups, open the{' '}
                      <button
                        type="button"
                        onClick={() => setActiveRoute('admin-overview')}
                        className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                      >
                        Admin Console
                      </button>
                      .
                    </li>
                  )}
                </ol>
              </div>
            </div>
          )}

          {activeRoute.startsWith('student-') && canAccessStudent && (
            <StudentPortal
              user={user}
              token={token}
              section={mapStudentSection(activeRoute)}
              onChangeSection={(sec) => {
                const routeMap: Record<StudentSection, WorkspaceRoute> = {
                  overview: 'student-overview',
                  admission: 'student-admission',
                  notes: 'student-notes',
                  quizzes: 'student-quizzes',
                  exams: 'student-exams',
                  results: 'student-results',
                  timetable: 'student-timetable',
                };
                setActiveRoute(routeMap[sec]);
              }}
              directory={directory}
              onSessionRefresh={(updatedUser, newToken) => {
                setUser(updatedUser);
                setToken(newToken);
                loadDirectory(newToken);
                loadSummary();
              }}
            />
          )}

          {activeRoute.startsWith('teacher-') && canAccessTeacher && (
            <TeacherPortal
              user={user}
              token={token}
              section={mapTeacherSection(activeRoute)}
              onChangeSection={(sec) => {
                const routeMap: Record<TeacherSection, WorkspaceRoute> = {
                  notes: 'teacher-notes',
                  'create-quiz': 'teacher-quiz',
                  'create-exam': 'teacher-exam',
                  gradebook: 'teacher-gradebook',
                  attendance: 'teacher-attendance',
                  timetable: 'teacher-timetable',
                  reports: 'teacher-reports',
                };
                setActiveRoute(routeMap[sec]);
              }}
              directory={directory}
            />
          )}

          {activeRoute.startsWith('dos-') && canAccessDos && (
            <DosPortal
              token={token}
              section={mapDosSection(activeRoute)}
              onChangeSection={(sec) => {
                const routeMap: Record<DosSection, WorkspaceRoute> = {
                  overview: 'dos-overview',
                  timetable: 'dos-timetable',
                  'study-control': 'dos-study-control',
                  supervision: 'dos-supervision',
                  reports: 'dos-reports',
                };
                setActiveRoute(routeMap[sec]);
              }}
              onDirectoryChanged={() => {
                loadDirectory(token);
                loadSummary();
              }}
            />
          )}

          {(activeRoute === 'headteacher' ||
            activeRoute === 'headteacher-dos-reports' ||
            activeRoute === 'headteacher-settings') &&
            canAccessHeadteacher && (
              <HeadteacherPortal
                user={user}
                token={token}
                initialTab={
                  activeRoute === 'headteacher-settings'
                    ? 'settings'
                    : activeRoute === 'headteacher-dos-reports'
                    ? 'dos-reports'
                    : 'school'
                }
                onSessionRefresh={(updatedUser, newToken) => {
                  setUser(updatedUser);
                  setToken(newToken);
                  loadDirectory(newToken);
                  loadSummary();
                }}
                onEmergencySignOut={handleSignOut}
                onDirectoryChanged={() => {
                  loadDirectory(token);
                  loadSummary();
                }}
              />
            )}

          {activeRoute.startsWith('admin-') && canAccessAdmin && (
            <AdminPortal
              token={token}
              section={mapAdminSection(activeRoute)}
              onChangeSection={(sec) => {
                const routeMap: Record<AdminSection, WorkspaceRoute> = {
                  overview: 'admin-overview',
                  admissions: 'admin-admissions',
                  users: 'admin-users',
                  subjects: 'admin-subjects',
                  reports: 'admin-reports',
                  backup: 'admin-backup',
                };
                setActiveRoute(routeMap[sec]);
              }}
              onDirectoryChanged={() => {
                loadDirectory(token);
                loadSummary();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;

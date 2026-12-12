import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicSummary, User, UserRole } from '../types';

export type AuthMode = 'login' | 'register' | 'claim-admin' | 'registered-success';

interface AuthViewProps {
  initialMode: 'login' | 'register' | 'claim-admin';
  summary: PublicSummary | null;
  onBackHome: () => void;
  onAuthComplete: (user: User, token: string, showWelcome?: boolean) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialMode,
  summary,
  onBackHome,
  onAuthComplete,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register form
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [className, setClassName] = useState('Senior 5');
  const [entryMarks, setEntryMarks] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('male');

  // Claim Admin form (single administrator)
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Newly registered pending session
  const [pendingSession, setPendingSession] = useState<{ user: User; token: string } | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ user: User; token: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: loginEmail, password: loginPassword },
      });
      onAuthComplete(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (role === 'headteacher' && summary?.headteacherExists) {
      setError('A Headteacher account already exists. Only one Headteacher is allowed.');
      return;
    }

    if (role === 'teacher' && !regPhone.trim()) {
      setError('Phone number is required when registering as a Teacher.');
      return;
    }

    let parsedEntryMarks: number | null = null;
    if (role === 'student') {
      if (!entryMarks.trim()) {
        setError('Please enter your prior / entry marks (0–100%) to submit a student registration.');
        return;
      }
      const num = Number(entryMarks);
      if (Number.isNaN(num) || num < 0 || num > 100) {
        setError('Entry marks must be a valid number between 0 and 100.');
        return;
      }
      parsedEntryMarks = Math.round(num * 10) / 10;
    }

    setLoading(true);
    try {
      const data = await apiRequest<{ user: User; token: string }>('/api/auth/register', {
        method: 'POST',
        body: {
          full_name: fullName,
          email: regEmail,
          phone: regPhone.trim() || null,
          password: regPassword,
          role,
          class_name: className,
          entry_marks: parsedEntryMarks,
          dob: dob || null,
          gender,
        },
      });
      setPendingSession(data);
      setMode('registered-success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ user: User; token: string }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: {
          full_name: adminName,
          email: adminEmail,
          password: adminPassword,
        },
      });
      onAuthComplete(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim administrator access.');
    } finally {
      setLoading(false);
    }
  }

  if (mode === 'registered-success' && pendingSession) {
    const isPendingStudent =
      pendingSession.user.role === 'student' && pendingSession.user.admission_status === 'Pending';

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 className="w-6 h-6 shrink-0" />
            <h1 className="text-2xl font-bold text-slate-900">
              {isPendingStudent
                ? 'Registration Submitted — Awaiting Admin Confirmation'
                : 'Registration Confirmed'}
            </h1>
          </div>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">
            Welcome,{' '}
            <span className="font-semibold text-slate-900">{pendingSession.user.full_name}</span>.{' '}
            {isPendingStudent
              ? 'Your student registration and entry marks have been recorded. An Administrator will review and confirm your registration before your Official Admission Letter and academic portals are unlocked.'
              : 'Your account has been created and saved securely to the school database. Your personal information is protected and used strictly within the school management portal.'}
          </p>

          <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-y border-slate-100 py-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">School ID</dt>
              <dd className="mt-1 font-mono font-semibold text-slate-900">
                {pendingSession.user.student_code}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Assigned Role</dt>
              <dd className="mt-1 font-semibold text-slate-900 capitalize">
                {pendingSession.user.role}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Class / Dept</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {pendingSession.user.class_name} · {pendingSession.user.academic_year}
              </dd>
            </div>
            {pendingSession.user.role === 'student' && (
              <div>
                <dt className="text-xs text-slate-500">Submitted Entry Marks</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {pendingSession.user.entry_marks !== null
                    ? `${pendingSession.user.entry_marks}%`
                    : '—'}{' '}
                  <span className="font-sans text-xs font-medium text-amber-700">
                    ({pendingSession.user.admission_status})
                  </span>
                </dd>
              </div>
            )}
            {pendingSession.user.phone && (
              <div>
                <dt className="text-xs text-slate-500">Phone Number</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900">
                  {pendingSession.user.phone}
                </dd>
              </div>
            )}
          </dl>

          <div className="mt-6">
            <h2 className="text-sm font-semibold text-slate-900">What happens next</h2>
            {isPendingStudent ? (
              <ul className="mt-2.5 space-y-1.5 text-sm text-slate-600">
                <li>· School Administration reviews your submitted entry marks and student record</li>
                <li>· Once confirmed by the Admin, your Official Admission Letter is issued automatically</li>
                <li>· Course notes, quizzes, exams, results, and class timetables unlock immediately upon confirmation</li>
              </ul>
            ) : (
              <ul className="mt-2.5 space-y-1.5 text-sm text-slate-600">
                <li>· Access course notes, interactive quizzes, and examination papers</li>
                <li>· Track academic results, division standings, and attendance reports</li>
                <li>· Manage school resources according to your assigned role</li>
              </ul>
            )}
          </div>

          <div className="mt-8 flex items-center gap-4">
            <button
              type="button"
              onClick={() =>
                onAuthComplete(pendingSession.user, pendingSession.token, !isPendingStudent)
              }
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
            >
              {isPendingStudent ? 'Check Admission Status' : 'Get Started — Open Workspace'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </button>
          <span className="font-display text-base font-bold text-[#0F2D52] whitespace-nowrap">
            School Management
          </span>
          <div className="w-24" />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8">
          {/* Interactive Mode Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Account
            </button>
            {summary?.adminClaimRequired && (
              <button
                type="button"
                onClick={() => {
                  setMode('claim-admin');
                  setError(null);
                }}
                className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'claim-admin'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Claim Admin
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900">Sign in to School Management</h1>
                <p className="mt-1 text-xs text-slate-500">
                  Enter your registered school email and password.
                </p>
              </div>

              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="name@school.edu"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <p className="text-xs text-slate-500 text-center pt-2">
                New to School Management?{' '}
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                >
                  Create an account
                </button>
                {summary?.adminClaimRequired && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={() => setMode('claim-admin')}
                      className="font-semibold text-[#0F2D52] hover:underline cursor-pointer"
                    >
                      Claim Administrator setup
                    </button>
                  </>
                )}
              </p>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="mt-6 space-y-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900">Create your account</h1>
                <p className="mt-1 text-xs text-slate-500">
                  Register as a Student, Teacher, Director of Studies (DOS), or Headteacher (only
                  one Headteacher account is allowed). Passwords require at least 8 characters with
                  letters and numbers.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Role
                  </label>
                  <select
                    id="reg-role"
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setRole(nextRole);
                      setError(null);
                      if (nextRole === 'headteacher') setClassName('Administration');
                      else if (nextRole === 'dos') setClassName('Academic Office');
                      else if (
                        nextRole === 'teacher' &&
                        (className === 'Senior 5' ||
                          className === 'Administration' ||
                          className === 'Academic Office')
                      ) {
                        setClassName('Sciences Dept');
                      } else if (
                        nextRole === 'student' &&
                        (className === 'Administration' ||
                          className === 'Sciences Dept' ||
                          className === 'Academic Office')
                      ) {
                        setClassName('Senior 5');
                      }
                    }}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  >
                    <option value="student">Student</option>
                    <option value="teacher">Teacher (phone required)</option>
                    <option value="dos">Director of Studies (DOS)</option>
                    <option value="headteacher">
                      {summary?.headteacherExists ? 'Headteacher (Already Exists)' : 'Headteacher'}
                    </option>
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-class" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Class / Department
                  </label>
                  <input
                    id="reg-class"
                    type="text"
                    list={role === 'student' ? 'reg-senior-classes' : undefined}
                    required
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="Senior 5"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  />
                  <datalist id="reg-senior-classes">
                    <option value="Senior 1" />
                    <option value="Senior 2" />
                    <option value="Senior 3" />
                    <option value="Senior 4" />
                    <option value="Senior 5" />
                    <option value="Senior 6" />
                  </datalist>
                </div>

                {role === 'headteacher' && summary?.headteacherExists && (
                  <div className="sm:col-span-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <span>
                      A Headteacher account already exists. Only one Headteacher is allowed—please
                      sign in or choose Student or Teacher instead.
                    </span>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Elie Manirasubiza"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="name@school.edu"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  />
                </div>

                {role === 'student' && (
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="reg-entry-marks"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Prior / Entry Marks (%) <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="reg-entry-marks"
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      required
                      value={entryMarks}
                      onChange={(e) => setEntryMarks(e.target.value)}
                      placeholder="e.g. 76.5"
                      className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Required for new student applications. The Administrator reviews your marks to
                      confirm registration and issue your Official Admission Letter.
                    </p>
                  </div>
                )}

                {role === 'teacher' && (
                  <div className="sm:col-span-2">
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Teacher Phone Number <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="e.g. +250 788 123 456"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 8 characters (letters & numbers)"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  />
                </div>

                <div>
                  <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Date of Birth
                  </label>
                  <input
                    id="reg-dob"
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  />
                </div>

                <div>
                  <label htmlFor="reg-gender" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Gender
                  </label>
                  <select
                    id="reg-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Prefer not to say</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loading ? 'Creating Account...' : 'Register Account'}
              </button>
            </form>
          )}

          {mode === 'claim-admin' && (
            <form onSubmit={handleClaimAdmin} className="mt-6 space-y-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900">First-Run Administrator Setup</h1>
                <p className="mt-1 text-xs text-slate-500">
                  Only one Administrator account is allowed for the entire school. Set your
                  credentials once to manage users, subjects, reports, and database backups.
                </p>
              </div>

              <div>
                <label htmlFor="admin-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Administrator Name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                />
              </div>

              <div>
                <label htmlFor="admin-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Administrator Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Choose Admin Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  minLength={8}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2D52]/20 focus:border-[#0F2D52]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loading ? 'Securing Admin Account...' : 'Claim Administrator Account'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};

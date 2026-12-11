import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, toCsv, triggerTextDownload } from '../lib/api';
import type { ExamItem, NoteItem, QuizItem, ResultItem, User } from '../types';

export type StudentSection = 'overview' | 'notes' | 'quizzes' | 'exams' | 'results';

interface StudentPortalProps {
  user: User;
  token: string;
  section: StudentSection;
  onChangeSection: (section: StudentSection) => void;
  directory: User[];
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  user,
  token,
  section,
  onChangeSection,
  directory,
}) => {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');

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
      const resultsUrl =
        user.role === 'student' ? '/api/results' : `/api/results?studentId=${targetStudentId}`;
      const [notesRes, quizzesRes, examsRes, resultsRes] = await Promise.all([
        apiRequest<{ notes: NoteItem[] }>('/api/notes', { token }),
        apiRequest<{ quizzes: QuizItem[] }>('/api/quizzes', { token }),
        apiRequest<{ exams: ExamItem[] }>('/api/exams', { token }),
        apiRequest<{ results: ResultItem[] }>(resultsUrl, { token }),
      ]);
      setNotes(notesRes.notes);
      setQuizzes(quizzesRes.quizzes);
      setExams(examsRes.exams);
      setResults(resultsRes.results);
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
    if (user.role === 'student') return user;
    return studentList.find((s) => s.id === selectedStudentId) ?? user;
  }, [user, studentList, selectedStudentId]);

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

  return (
    <div className="space-y-6">
      {/* Section Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['overview', 'Dashboard'],
              ['notes', 'Notes'],
              ['quizzes', 'Quizzes'],
              ['exams', 'Exams'],
              ['results', 'Results'],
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
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Student Dashboard</h1>
                <p className="mt-1 text-sm text-slate-500">
                  {viewedStudent.full_name} · {viewedStudent.student_code} ·{' '}
                  {viewedStudent.class_name}
                </p>
              </div>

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
                            onClick={() => {
                              setActiveQuiz(quiz);
                              setQuizAnswers({});
                              setQuizOutcome(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2D52] rounded-lg hover:bg-[#1A3F6E] transition-colors cursor-pointer"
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

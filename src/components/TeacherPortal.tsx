import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Trash2, Upload } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ExamItem, NoteItem, QuizItem, QuizQuestion, Subject, User } from '../types';

export type TeacherSection = 'notes' | 'create-quiz' | 'create-exam' | 'gradebook';

interface TeacherPortalProps {
  token: string;
  section: TeacherSection;
  onChangeSection: (section: TeacherSection) => void;
  directory: User[];
}

export const TeacherPortal: React.FC<TeacherPortalProps> = ({
  token,
  section,
  onChangeSection,
  directory,
}) => {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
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
  const students = directory.filter((u) => u.role === 'student');
  const [gradeStudentId, setGradeStudentId] = useState<number>(students[0]?.id ?? 0);
  const [gradeSubject, setGradeSubject] = useState('Mathematics');
  const [gradeTitle, setGradeTitle] = useState('Term Assessment');
  const [gradeType, setGradeType] = useState<'Exam' | 'Quiz' | 'Assignment'>('Exam');
  const [gradeTotal, setGradeTotal] = useState(100);
  const [gradeScore, setGradeScore] = useState(80);

  async function refreshTeacherResources() {
    try {
      const [subRes, noteRes, quizRes, examRes] = await Promise.all([
        apiRequest<{ subjects: Subject[] }>('/api/subjects', { token }),
        apiRequest<{ notes: NoteItem[] }>('/api/notes', { token }),
        apiRequest<{ quizzes: QuizItem[] }>('/api/quizzes', { token }),
        apiRequest<{ exams: ExamItem[] }>('/api/exams', { token }),
      ]);
      setSubjects(subRes.subjects);
      setNotes(noteRes.notes);
      setQuizzes(quizRes.quizzes);
      setExams(examRes.exams);
      if (subRes.subjects.length > 0 && !noteSubject) {
        setNoteSubject(subRes.subjects[0].name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load teaching resources.');
    }
  }

  useEffect(() => {
    refreshTeacherResources();
  }, [token]);

  useEffect(() => {
    if (students.length > 0 && gradeStudentId === 0) {
      setGradeStudentId(students[0].id);
    }
  }, [students, gradeStudentId]);

  function findSubjectId(name: string): number | undefined {
    return subjects.find((s) => s.name === name)?.id;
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
          total_marks: gradeTotal,
          score: gradeScore,
        },
      });
      setFeedback('Assessment grade recorded and synced to the Student Results database.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record grade.');
    } finally {
      setSubmitting(false);
    }
  }

  const subjectNames =
    subjects.length > 0
      ? subjects.map((s) => s.name)
      : ['Mathematics', 'Physics', 'Entrepreneurship', 'Computer Science'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Teacher Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Upload notes, publish interactive quizzes and exams, and record student grades.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              ['notes', 'Upload Notes'],
              ['create-quiz', 'Create Quiz'],
              ['create-exam', 'Create Exam'],
              ['gradebook', 'Record Results'],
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
            Grades (A–F) and Pass/Fail status are calculated automatically and appear immediately in
            the Student Results Portal and Headteacher Reports.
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
            <div className="sm:col-span-2">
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
    </div>
  );
};

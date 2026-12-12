import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Flag, CheckSquare, AlertTriangle, LogOut } from 'lucide-react';
import type { JeeQuestion, JeeSubject, MockExamSessionRecord } from '../types';
import { JEE_QUESTION_BANK } from '../jee/jeeQuestionBank';
import { evaluateJeeAnswer } from '../jee/jeeIntelligenceEngine';

interface JeeMockSimulatorProps {
  isOpen: boolean;
  initialDurationMinutes?: number;
  onExitMock: () => void;
  onSubmitted: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export const JeeMockSimulator: React.FC<JeeMockSimulatorProps> = ({
  isOpen,
  initialDurationMinutes = 30,
  onExitMock,
  onSubmitted,
}) => {
  const [durationMinutes, setDurationMinutes] = useState<number>(initialDurationMinutes);
  const [started, setStarted] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<JeeSubject>('Physics');
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(initialDurationMinutes * 60);

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>({});
  const [submittedResult, setSubmittedResult] = useState<MockExamSessionRecord | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Build balanced 15-question mock set (5 Physics, 5 Chemistry, 5 Mathematics)
  const examQuestions = useMemo<JeeQuestion[]>(() => {
    const pick = (s: JeeSubject) => JEE_QUESTION_BANK.filter((q) => q.subject === s).slice(0, 5);
    return [...pick('Physics'), ...pick('Chemistry'), ...pick('Mathematics')];
  }, []);

  const sectionQuestions = useMemo(
    () => examQuestions.filter((q) => q.subject === activeSection),
    [examQuestions, activeSection]
  );
  const activeQuestion = sectionQuestions[currentIdx] || examQuestions[0];

  useEffect(() => {
    setDurationMinutes(initialDurationMinutes);
    setSecondsRemaining(initialDurationMinutes * 60);
  }, [initialDurationMinutes, isOpen]);

  // Countdown + per-question timer
  useEffect(() => {
    if (!isOpen || !started || submittedResult) return;
    const timer = window.setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          void handleSubmitExam();
          return 0;
        }
        return prev - 1;
      });
      if (activeQuestion) {
        setQuestionTimes((prev) => ({
          ...prev,
          [activeQuestion.id]: (prev[activeQuestion.id] || 0) + 1,
        }));
      }
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, started, submittedResult, activeQuestion?.id]);

  useEffect(() => {
    if (started && activeQuestion) {
      setVisited((prev) => ({ ...prev, [activeQuestion.id]: true }));
    }
  }, [started, activeQuestion]);

  const beginExam = () => {
    setAnswers({});
    setMarked({});
    setVisited({});
    setQuestionTimes({});
    setSubmittedResult(null);
    setActiveSection('Physics');
    setCurrentIdx(0);
    setSecondsRemaining(durationMinutes * 60);
    setStarted(true);
  };

  const handleSubmitExam = async () => {
    if (submitting || submittedResult) return;
    setSubmitting(true);

    const payloadAnswers = examQuestions.map((q) => ({
      questionId: q.id,
      userAnswer: answers[q.id] || '',
      timeSpentSec: questionTimes[q.id] || 30,
    }));

    try {
      const res = await fetch('/api/jee/mock/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationMinutes, answers: payloadAnswers }),
      });
      if (res.ok) {
        const data = await res.json();
        setSubmittedResult(data.session);
        onSubmitted();
        setSubmitting(false);
        return;
      }
    } catch {
      // Offline scoring fallback with exact +4 / -1 rules
    }

    let attemptedCount = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    let score = 0;
    let negativeMarks = 0;
    const subjectBreakdown: Record<string, { attempted: number; correct: number; incorrect: number; score: number }> = {
      Physics: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
      Chemistry: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
      Mathematics: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
    };
    const misses: Record<string, number> = {};

    for (const q of examQuestions) {
      const ans = (answers[q.id] || '').trim();
      if (!ans) continue;
      attemptedCount += 1;
      const ok = evaluateJeeAnswer(q, ans);
      const isNum = q.questionType === 'JEE_MAIN_NUMERICAL' || q.questionType === 'INTEGER';
      if (ok) {
        correctCount += 1;
        score += 4;
        subjectBreakdown[q.subject].attempted += 1;
        subjectBreakdown[q.subject].correct += 1;
        subjectBreakdown[q.subject].score += 4;
      } else {
        incorrectCount += 1;
        const neg = isNum ? 0 : 1;
        score -= neg;
        negativeMarks += neg;
        subjectBreakdown[q.subject].attempted += 1;
        subjectBreakdown[q.subject].incorrect += 1;
        subjectBreakdown[q.subject].score -= neg;
        misses[q.chapter] = (misses[q.chapter] || 0) + 1;
      }
    }

    setSubmittedResult({
      id: Date.now(),
      durationMinutes,
      totalQuestions: examQuestions.length,
      attemptedCount,
      correctCount,
      incorrectCount,
      score,
      maxScore: examQuestions.length * 4,
      negativeMarks,
      accuracyPct: attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0,
      subjectBreakdown,
      weakChapters: Object.entries(misses)
        .sort((a, b) => b[1] - a[1])
        .map(([c]) => c),
      completedAt: new Date().toISOString(),
    });
    onSubmitted();
    setSubmitting(false);
  };

  if (!isOpen) return null;

  const fmtTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const totalAttempted = Object.values(answers).filter((v) => v.trim().length > 0).length;
  const totalMarked = Object.values(marked).filter(Boolean).length;
  const totalUnattempted = examQuestions.length - totalAttempted;

  // Visually distinct full-viewport NTA Exam Simulator Workspace
  return (
    <div className="fixed inset-0 z-50 bg-[#090d16] text-slate-100 flex flex-col overflow-hidden">
      {/* Exam Simulator Top Header (Zero JEE JARVIS AI hints allowed while active) */}
      <header className="h-14 px-5 bg-[#0d1322] border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <span className="font-['Chakra_Petch'] font-bold tracking-[0.14em] text-sm sm:text-base text-white uppercase whitespace-nowrap">
            JEE CBT EXAM SIMULATOR
          </span>
          {started && !submittedResult && (
            <span className="hidden md:inline font-['JetBrains_Mono'] text-xs text-amber-300/90">
              AI Hints & Voice Mentoring Locked Until Submission
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {started && !submittedResult && (
            <div className="px-3 py-1.5 rounded bg-[#050811] border border-slate-700 font-['JetBrains_Mono'] tabular-nums text-sm text-cyan-300 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5" />
              <span>{fmtTime(secondsRemaining)}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setStarted(false);
              setSubmittedResult(null);
              onExitMock();
            }}
            className="h-8 px-3 rounded border border-slate-700 hover:border-rose-500/60 text-xs font-['JetBrains_Mono'] text-slate-300 hover:text-rose-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit Mock Mode</span>
          </button>
        </div>
      </header>

      {/* Pre-start Setup Screen */}
      {!started && !submittedResult && (
        <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
          <div className="w-full max-w-lg rounded-xl bg-[#0d1322] border border-slate-800 p-6 space-y-5">
            <div>
              <h2 className="font-['Chakra_Petch'] text-xl font-bold text-white uppercase tracking-wider">
                Timed Mock Examination
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                15 questions across Physics, Chemistry, and Mathematics. Scoring: +4 correct, -1 incorrect MCQ, 0 numerical negative.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block font-['JetBrains_Mono'] text-xs text-slate-400 uppercase">
                Select Duration
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[15, 30, 60, 180].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDurationMinutes(m)}
                    className={`h-10 rounded-lg border font-['JetBrains_Mono'] text-xs tabular-nums ${
                      durationMinutes === m
                        ? 'bg-cyan-500/20 border-cyan-400 text-white'
                        : 'bg-[#070b16] border-slate-800 text-slate-300'
                    }`}
                  >
                    {m} min
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-lg bg-[#070b16] border border-slate-800 p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>Strict Exam Mode: JEE JARVIS voice explanations and hints are disabled during the mock test until you submit or exit.</span>
            </div>

            <button
              type="button"
              onClick={beginExam}
              className="w-full h-11 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-['Chakra_Petch'] font-bold tracking-wider uppercase text-sm transition-colors"
            >
              Start Mock Exam
            </button>
          </div>
        </div>
      )}

      {/* Active CBT Split Interface */}
      {started && !submittedResult && activeQuestion && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left: Section Tabs & Active Question Stage */}
          <div className="flex-1 flex flex-col min-w-0 overflow-y-auto p-5 sm:p-6 space-y-5">
            {/* Subject Sections */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              {(['Physics', 'Chemistry', 'Mathematics'] as JeeSubject[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setActiveSection(sec);
                    setCurrentIdx(0);
                  }}
                  className={`h-9 px-4 rounded-lg border font-['Chakra_Petch'] text-xs font-semibold uppercase tracking-wider transition-colors ${
                    activeSection === sec
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-[#0d1322] border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {sec}
                </button>
              ))}
            </div>

            {/* Question Card */}
            <div className="space-y-4">
              <div className="flex items-center justify-between font-['JetBrains_Mono'] text-xs text-slate-400">
                <span>
                  Question {currentIdx + 1} of {sectionQuestions.length} · {activeQuestion.chapter} ·{' '}
                  {activeQuestion.questionType === 'JEE_MAIN_NUMERICAL' || activeQuestion.questionType === 'INTEGER'
                    ? '+4 / 0'
                    : '+4 / -1'}
                </span>
                <span className="tabular-nums text-slate-500">Time on Q: {questionTimes[activeQuestion.id] || 0}s</span>
              </div>

              {activeQuestion.assertion && (
                <div className="p-3.5 rounded bg-[#0d1322] border border-slate-800 text-sm space-y-1">
                  <p><strong>Assertion:</strong> {activeQuestion.assertion}</p>
                  <p><strong>Reason:</strong> {activeQuestion.reason}</p>
                </div>
              )}

              <p className="text-base sm:text-[17px] leading-relaxed text-white font-medium">
                {activeQuestion.prompt}
              </p>

              {activeQuestion.options ? (
                <div className="space-y-2.5 max-w-2xl">
                  {activeQuestion.options.map((opt, idx) => {
                    const letter = LETTERS[idx];
                    const currentVal = answers[activeQuestion.id] || '';
                    const isMulti = activeQuestion.questionType === 'MULTI_CORRECT';
                    const isSelected = isMulti ? currentVal.split(',').includes(letter) : currentVal === letter;

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (isMulti) {
                            const list = currentVal ? currentVal.split(',').filter(Boolean) : [];
                            const next = list.includes(letter) ? list.filter((x) => x !== letter) : [...list, letter];
                            setAnswers((prev) => ({ ...prev, [activeQuestion.id]: next.join(',') }));
                          } else {
                            setAnswers((prev) => ({ ...prev, [activeQuestion.id]: letter }));
                          }
                        }}
                        className={`w-full text-left px-4 py-3 rounded-lg border flex items-start gap-3 transition-colors ${
                          isSelected
                            ? 'bg-cyan-500/20 border-cyan-400 text-white'
                            : 'bg-[#0d1322] border-slate-800 hover:border-slate-600 text-slate-200'
                        }`}
                      >
                        <span className="font-['JetBrains_Mono'] text-xs text-cyan-400 mt-0.5">{letter}.</span>
                        <span className="text-sm">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block font-['JetBrains_Mono'] text-xs text-slate-400">
                    Enter Numerical Answer:
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={answers[activeQuestion.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [activeQuestion.id]: e.target.value }))}
                    placeholder="Type numerical answer"
                    className="h-10 w-56 px-3 rounded-lg bg-[#0d1322] border border-slate-700 font-['JetBrains_Mono'] tabular-nums text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMarked((prev) => ({ ...prev, [activeQuestion.id]: !prev[activeQuestion.id] }))}
                  className={`h-9 px-3 rounded-lg border text-xs font-['JetBrains_Mono'] inline-flex items-center gap-1.5 ${
                    marked[activeQuestion.id]
                      ? 'bg-purple-950/40 border-purple-400 text-purple-200'
                      : 'bg-[#0d1322] border-slate-700 text-slate-300'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{marked[activeQuestion.id] ? 'Marked for Review' : 'Mark for Review'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAnswers((prev) => ({ ...prev, [activeQuestion.id]: '' }))}
                  className="h-9 px-3 rounded-lg border border-slate-800 text-xs font-['JetBrains_Mono'] text-slate-400 hover:text-white"
                >
                  Clear Response
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="h-9 px-3 rounded-lg border border-slate-700 text-xs font-['JetBrains_Mono'] disabled:opacity-30"
                >
                  Prev
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (currentIdx + 1 < sectionQuestions.length) {
                      setCurrentIdx((i) => i + 1);
                    } else {
                      const order: JeeSubject[] = ['Physics', 'Chemistry', 'Mathematics'];
                      const nextSec = order[(order.indexOf(activeSection) + 1) % 3];
                      setActiveSection(nextSec);
                      setCurrentIdx(0);
                    }
                  }}
                  className="h-9 px-4 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono']"
                >
                  Save & Next
                </button>
              </div>
            </div>
          </div>

          {/* Right: Question Palette */}
          <aside className="w-full lg:w-72 border-t lg:border-t-0 lg:border-l border-slate-800 bg-[#0b101d] p-4 flex flex-col justify-between gap-4 shrink-0">
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 font-['JetBrains_Mono'] text-[11px] tabular-nums text-center">
                <div className="p-2 rounded bg-[#070b16] border border-slate-800">
                  <div className="text-emerald-400 font-bold text-sm">{totalAttempted}</div>
                  <div className="text-slate-500">Attempted</div>
                </div>
                <div className="p-2 rounded bg-[#070b16] border border-slate-800">
                  <div className="text-slate-300 font-bold text-sm">{totalUnattempted}</div>
                  <div className="text-slate-500">Left</div>
                </div>
                <div className="p-2 rounded bg-[#070b16] border border-slate-800">
                  <div className="text-purple-400 font-bold text-sm">{totalMarked}</div>
                  <div className="text-slate-500">Marked</div>
                </div>
              </div>

              <div>
                <div className="font-['JetBrains_Mono'] text-[11px] text-slate-400 uppercase mb-2">
                  {activeSection} Palette
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {sectionQuestions.map((q, idx) => {
                    const isAns = Boolean((answers[q.id] || '').trim());
                    const isMk = Boolean(marked[q.id]);
                    const isVis = Boolean(visited[q.id]);
                    const isCur = idx === currentIdx;
                    let cls = 'bg-slate-800/70 border-slate-700 text-slate-300';
                    if (isMk) cls = 'bg-purple-600/35 border-purple-400 text-purple-100';
                    else if (isAns) cls = 'bg-emerald-600/35 border-emerald-400 text-emerald-100';
                    else if (isVis) cls = 'bg-amber-600/20 border-amber-500/40 text-amber-200';

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentIdx(idx)}
                        className={`h-9 rounded border font-['JetBrains_Mono'] text-xs tabular-nums ${cls} ${
                          isCur ? 'ring-2 ring-cyan-400' : ''
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitExam}
              className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-['Chakra_Petch'] font-bold tracking-wider uppercase text-xs flex items-center justify-center gap-2"
            >
              <CheckSquare className="w-4 h-4" />
              <span>{submitting ? 'Scoring...' : 'Submit Mock Test'}</span>
            </button>
          </aside>
        </div>
      )}

      {/* Post-Mock Detailed Analytics Report */}
      {submittedResult && (
        <div className="flex-1 overflow-y-auto p-5 sm:p-8 flex justify-center">
          <div className="w-full max-w-3xl space-y-6">
            <div className="border-b border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-['Chakra_Petch'] text-xl font-bold text-white uppercase">
                  Mock Examination Score Report
                </h2>
                <p className="font-['JetBrains_Mono'] text-xs text-slate-400">
                  Scoring applied: +4 Correct · -1 Incorrect MCQ
                </p>
              </div>
              <button
                type="button"
                onClick={beginExam}
                className="h-9 px-4 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono']"
              >
                Take Another Mock
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-['JetBrains_Mono'] tabular-nums">
              <div className="p-4 rounded-lg bg-[#0d1322] border border-slate-800">
                <div className="text-xs text-slate-400">FINAL SCORE</div>
                <div className="text-2xl font-bold text-cyan-300 mt-1">
                  {submittedResult.score} / {submittedResult.maxScore}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[#0d1322] border border-slate-800">
                <div className="text-xs text-slate-400">ACCURACY</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">{submittedResult.accuracyPct}%</div>
              </div>
              <div className="p-4 rounded-lg bg-[#0d1322] border border-slate-800">
                <div className="text-xs text-slate-400">ATTEMPTED</div>
                <div className="text-2xl font-bold text-white mt-1">
                  {submittedResult.attemptedCount} / {submittedResult.totalQuestions}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[#0d1322] border border-slate-800">
                <div className="text-xs text-slate-400">NEGATIVE MARKS</div>
                <div className="text-2xl font-bold text-rose-400 mt-1">-{submittedResult.negativeMarks}</div>
              </div>
            </div>

            <div className="rounded-lg bg-[#0d1322] border border-slate-800 p-4">
              <h3 className="font-['JetBrains_Mono'] text-xs text-cyan-300 uppercase mb-3">Subject-Wise Breakdown</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-['JetBrains_Mono'] text-xs tabular-nums">
                {Object.entries(submittedResult.subjectBreakdown).map(([subj, stat]) => (
                  <div key={subj} className="p-3 rounded bg-[#070b16] border border-slate-800 space-y-1">
                    <div className="text-white font-semibold">{subj}</div>
                    <div className="text-slate-400">
                      Score: <span className="text-cyan-300">{stat.score}</span> · Correct: {stat.correct}/{stat.attempted}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {submittedResult.weakChapters.length > 0 && (
              <div className="rounded-lg bg-[#0d1322] border border-amber-500/30 p-4">
                <h3 className="font-['JetBrains_Mono'] text-xs text-amber-300 uppercase mb-2">
                  Weak Chapters Identified
                </h3>
                <p className="text-sm text-slate-200">{submittedResult.weakChapters.join(' · ')}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

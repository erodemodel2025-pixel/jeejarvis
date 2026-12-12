import React, { useMemo, useState } from 'react';
import { X, Search, CheckCircle2 } from 'lucide-react';
import type { JeeQuestion, JeeQuestionType, JeeSubject } from '../types';
import { queryJeeQuestions } from '../jee/jeeQuestionBank';
import { evaluateJeeAnswer } from '../jee/jeeIntelligenceEngine';

interface JeePyqExplorerProps {
  isOpen: boolean;
  onClose: () => void;
  onAttemptRecorded: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const JeePyqExplorer: React.FC<JeePyqExplorerProps> = ({ isOpen, onClose, onAttemptRecorded }) => {
  const [subject, setSubject] = useState<JeeSubject | 'ALL'>('ALL');
  const [sourceKind, setSourceKind] = useState<'all' | 'pyq' | 'generated'>('pyq');
  const [year, setYear] = useState<string>('ALL');
  const [chapter, setChapter] = useState<string>('ALL');
  const [difficulty, setDifficulty] = useState<string>('ALL');
  const [qType, setQType] = useState<JeeQuestionType | 'ALL'>('ALL');
  const [search, setSearch] = useState<string>('');
  const [activeQuestion, setActiveQuestion] = useState<JeeQuestion | null>(null);
  const [answerInput, setAnswerInput] = useState<string>('');
  const [checkedState, setCheckedState] = useState<{ isCorrect: boolean } | null>(null);

  const catalog = useMemo(() => {
    return queryJeeQuestions({
      subject: subject === 'ALL' ? undefined : subject,
      sourceKind: sourceKind === 'all' ? undefined : sourceKind,
      year: year === 'ALL' ? undefined : Number(year),
      chapter: chapter === 'ALL' ? undefined : chapter,
      difficulty: difficulty === 'ALL' ? undefined : Number(difficulty),
      questionType: qType === 'ALL' ? undefined : qType,
      search: search || undefined,
      limit: 50,
    });
  }, [subject, sourceKind, year, chapter, difficulty, qType, search]);

  const openSolve = (q: JeeQuestion) => {
    setActiveQuestion(q);
    setAnswerInput('');
    setCheckedState(null);
  };

  const handleCheck = async () => {
    if (!activeQuestion || !answerInput.trim()) return;
    const isCorrect = evaluateJeeAnswer(activeQuestion, answerInput);
    setCheckedState({ isCorrect });
    try {
      await fetch('/api/jee/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: activeQuestion.id,
          userAnswer: answerInput,
          timeSpentSec: 30,
          mode: 'jee',
        }),
      });
      onAttemptRecorded();
    } catch {
      // ignore offline DB write
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#070b16] border border-slate-800 p-5 text-slate-100 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-['Chakra_Petch'] text-base font-bold tracking-[0.16em] uppercase text-white">
              JEE PYQ & Question Explorer
            </h2>
            <p className="font-['JetBrains_Mono'] text-xs text-slate-400">
              Strict source labeling: verified historical JEE PYQs vs JEE JARVIS GENERATED drills
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PYQ Explorer"
            className="h-8 w-8 rounded-lg border border-slate-800 hover:border-slate-600 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <div className="col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search topic, chapter, concept..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <select
            value={sourceKind}
            onChange={(e) => setSourceKind(e.target.value as any)}
            aria-label="Source type filter"
            className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="pyq">Verified PYQs</option>
            <option value="generated">JEE JARVIS Generated</option>
            <option value="all">All Sources</option>
          </select>

          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value as any)}
            aria-label="Subject filter"
            className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="ALL">All Subjects</option>
            <option value="Physics">Physics</option>
            <option value="Chemistry">Chemistry</option>
            <option value="Mathematics">Mathematics</option>
          </select>

          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            aria-label="Year filter"
            className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="ALL">All Years</option>
            {catalog.years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            aria-label="Difficulty filter"
            className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="ALL">All Levels</option>
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={String(l)}>
                Level {l}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            aria-label="Chapter filter"
            className="h-8 px-2.5 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="ALL">All Chapters</option>
            {catalog.chapters.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={qType}
            onChange={(e) => setQType(e.target.value as any)}
            aria-label="Question type filter"
            className="h-8 px-2.5 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
          >
            <option value="ALL">All Question Types</option>
            <option value="JEE_MAIN_MCQ">JEE Main MCQ</option>
            <option value="JEE_MAIN_NUMERICAL">JEE Main Numerical</option>
            <option value="JEE_ADV_MCQ">JEE Advanced MCQ</option>
            <option value="MULTI_CORRECT">Multiple Correct</option>
            <option value="INTEGER">Integer Type</option>
            <option value="ASSERTION_REASON">Assertion / Reason</option>
          </select>
        </div>

        {/* Active Solve Drawer inside Explorer */}
        {activeQuestion ? (
          <div className="rounded-xl bg-[#040710] border border-cyan-500/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-['JetBrains_Mono'] text-xs text-cyan-300">
                {activeQuestion.sourceLabel} · {activeQuestion.subject} · {activeQuestion.chapter} · Level {activeQuestion.difficulty}
              </span>
              <button
                type="button"
                onClick={() => setActiveQuestion(null)}
                className="text-xs font-['JetBrains_Mono'] text-slate-400 hover:text-white"
              >
                Back to List
              </button>
            </div>

            {activeQuestion.assertion && (
              <div className="text-xs text-slate-300 bg-[#070b16] p-3 rounded border border-slate-800 space-y-1">
                <p><strong>Assertion:</strong> {activeQuestion.assertion}</p>
                <p><strong>Reason:</strong> {activeQuestion.reason}</p>
              </div>
            )}

            <p className="text-sm sm:text-[15px] text-white leading-relaxed">{activeQuestion.prompt}</p>

            {activeQuestion.options ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeQuestion.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={Boolean(checkedState)}
                    onClick={() => {
                      const letter = OPTION_LETTERS[idx];
                      if (activeQuestion.questionType === 'MULTI_CORRECT') {
                        const cur = answerInput ? answerInput.split(',') : [];
                        const next = cur.includes(letter) ? cur.filter((x) => x !== letter) : [...cur, letter];
                        setAnswerInput(next.join(','));
                      } else {
                        setAnswerInput(letter);
                      }
                    }}
                    className={`text-left px-3 py-2 rounded border text-xs ${
                      answerInput.split(',').includes(OPTION_LETTERS[idx])
                        ? 'bg-cyan-950/40 border-cyan-400 text-white'
                        : 'bg-[#070b16] border-slate-800 text-slate-300'
                    }`}
                  >
                    <strong className="font-['JetBrains_Mono'] text-cyan-400 mr-2">{OPTION_LETTERS[idx]}.</strong>
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <input
                type="text"
                disabled={Boolean(checkedState)}
                value={answerInput}
                onChange={(e) => setAnswerInput(e.target.value)}
                placeholder="Type numerical/integer answer"
                className="w-full max-w-xs h-9 px-3 rounded bg-[#070b16] border border-slate-700 text-xs font-['JetBrains_Mono'] text-white"
              />
            )}

            {!checkedState ? (
              <button
                type="button"
                disabled={!answerInput.trim()}
                onClick={handleCheck}
                className="h-8 px-4 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono'] disabled:opacity-40"
              >
                Verify Answer
              </button>
            ) : (
              <div className="space-y-2 border-t border-slate-800 pt-3 text-xs">
                <div className={`font-['JetBrains_Mono'] font-semibold ${checkedState.isCorrect ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {checkedState.isCorrect ? '● CORRECT' : `▲ INCORRECT — Correct Answer: ${activeQuestion.correctAnswerDisplay}`}
                </div>
                <p className="text-slate-200 leading-relaxed"><strong>Solution:</strong> {activeQuestion.explanation}</p>
                <p className="text-slate-300"><strong>Concept Tested:</strong> {activeQuestion.concept}</p>
                {activeQuestion.trick && <p className="text-cyan-300"><strong>JEE Trick:</strong> {activeQuestion.trick}</p>}
                <p className="text-amber-300"><strong>Common Trap:</strong> {activeQuestion.commonTrap}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg overflow-hidden">
            {catalog.questions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No questions match those filters.</div>
            ) : (
              catalog.questions.map((q) => (
                <div
                  key={q.id}
                  className="p-3.5 hover:bg-slate-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-['JetBrains_Mono'] text-[11px] text-cyan-300 flex flex-wrap items-center gap-x-2">
                      <span>{q.sourceLabel}</span>
                      <span className="text-slate-500">·</span>
                      <span>{q.subject}</span>
                      <span className="text-slate-500">·</span>
                      <span>{q.chapter}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400">Lvl {q.difficulty}</span>
                    </div>
                    <p className="text-sm text-slate-200 line-clamp-2">{q.prompt}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSolve(q)}
                    className="h-8 px-3 rounded-lg bg-[#040710] border border-cyan-500/40 hover:bg-cyan-500/15 text-cyan-200 text-xs font-['JetBrains_Mono'] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Solve</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { X, Lightbulb, ArrowRight, RotateCcw, Volume2 } from 'lucide-react';
import type { JeeAnalyticsSummary, JeeOverlaySection, JeeProfile, JeeQuestion, JeeSubject, MistakeDnaRecord, RevisionQueueItem } from '../types';
import { getJeeQuestionById, JEE_QUESTION_BANK } from '../jee/jeeQuestionBank';
import { classifyMistakeDna, evaluateJeeAnswer, getSuggestedPracticeQuestion } from '../jee/jeeIntelligenceEngine';

interface JeePracticeOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  initialSubject?: JeeSubject;
  initialChapter?: string;
  initialDifficulty?: number;
  profile: JeeProfile | null;
  onAttemptRecorded: (analytics?: JeeAnalyticsSummary) => void;
  onSpeakText: (text: string) => void;
  onSwitchSection?: (section: Exclude<JeeOverlaySection, 'none'>) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const JeePracticeOverlay: React.FC<JeePracticeOverlayProps> = ({
  isOpen,
  onClose,
  initialSubject,
  initialChapter,
  initialDifficulty,
  profile,
  onAttemptRecorded,
  onSpeakText,
  onSwitchSection,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<JeeSubject | 'ALL'>(initialSubject || 'ALL');
  const [chapterFilter, setChapterFilter] = useState<string>(initialChapter || '');
  const [question, setQuestion] = useState<JeeQuestion>(() =>
    getSuggestedPracticeQuestion({
      subject: initialSubject,
      chapter: initialChapter,
      targetDifficulty: initialDifficulty || (initialSubject && profile ? profile.adaptiveDifficulty[initialSubject] : undefined),
    })
  );

  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [multiOptions, setMultiOptions] = useState<number[]>([]);
  const [numericalInput, setNumericalInput] = useState<string>('');
  const [hintStage, setHintStage] = useState<0 | 1 | 2 | 3 | 4>(0); // 1=Concept, 2=Formula, 3=Approach, 4=Solution
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [seenIds, setSeenIds] = useState<string[]>([]);

  const [result, setResult] = useState<{
    isCorrect: boolean;
    correctAnswerDisplay: string;
    explanation: string;
    concept: string;
    commonTrap: string;
    trick?: string | null;
    mistakeAnalysis: MistakeDnaRecord | null;
    difficultyMessage: string;
    revisionItem?: RevisionQueueItem;
  } | null>(null);

  const startTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!isOpen) return;
    if (initialSubject) setSubjectFilter(initialSubject);
    if (initialChapter !== undefined) setChapterFilter(initialChapter);
    const q = getSuggestedPracticeQuestion({
      subject: initialSubject,
      chapter: initialChapter,
      targetDifficulty: initialDifficulty,
    });
    loadQuestion(q);
  }, [isOpen, initialSubject, initialChapter, initialDifficulty]);

  const loadQuestion = (q: JeeQuestion) => {
    setQuestion(q);
    setSelectedOption(null);
    setMultiOptions([]);
    setNumericalInput('');
    setHintStage(0);
    setResult(null);
    startTimeRef.current = Date.now();
  };

  const handleNextQuestion = (forcedId?: string | null, overrideDiffDelta = 0) => {
    if (forcedId) {
      const target = getJeeQuestionById(forcedId);
      if (target) {
        loadQuestion(target);
        return;
      }
    }
    const subj = subjectFilter === 'ALL' ? undefined : subjectFilter;
    const baseDiff = subj && profile ? profile.adaptiveDifficulty[subj] : question.difficulty;
    const next = getSuggestedPracticeQuestion({
      subject: subj,
      chapter: chapterFilter || undefined,
      targetDifficulty: Math.max(1, Math.min(5, baseDiff + overrideDiffDelta)),
      excludeIds: [...seenIds, question.id],
    });
    setSeenIds((prev) => [...prev.slice(-12), question.id]);
    loadQuestion(next);
  };

  const toggleMultiOption = (idx: number) => {
    if (result) return;
    setMultiOptions((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]));
  };

  const getUserAnswerString = (): string => {
    if (question.questionType === 'MULTI_CORRECT') {
      return multiOptions.map((i) => OPTION_LETTERS[i]).join(',');
    }
    if (question.questionType === 'JEE_MAIN_NUMERICAL' || question.questionType === 'INTEGER') {
      return numericalInput.trim();
    }
    return selectedOption !== null ? OPTION_LETTERS[selectedOption] : '';
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const userAnswer = getUserAnswerString();
    if (!userAnswer || result) return;

    const timeSpentSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setSubmitting(true);

    try {
      const res = await fetch('/api/jee/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: question.id,
          userAnswer,
          timeSpentSec,
          mode: 'jee',
          usedHintsCount: Math.min(3, hintStage),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setResult({
          isCorrect: data.isCorrect,
          correctAnswerDisplay: data.correctAnswerDisplay,
          explanation: data.explanation,
          concept: data.concept,
          commonTrap: data.commonTrap,
          trick: data.trick,
          mistakeAnalysis: data.mistakeAnalysis,
          difficultyMessage: data.difficultyMessage,
          revisionItem: data.revisionItem,
        });
        setHintStage(4);
        onAttemptRecorded(data.analytics);
        onSpeakText(
          data.isCorrect
            ? `Correct. ${data.difficultyMessage}`
            : `Not quite. ${data.mistakeAnalysis?.mistakeType.replace(/_/g, ' ') || 'Review the concept'}. ${data.concept}`
        );
        setSubmitting(false);
        return;
      }
    } catch {
      // Offline / local deterministic evaluation fallback
    }

    const localCorrect = evaluateJeeAnswer(question, userAnswer);
    const localMistake = localCorrect
      ? null
      : {
          ...classifyMistakeDna({
            question,
            userAnswer,
            timeSpentSec,
            usedHintsCount: Math.min(3, hintStage),
          }),
          createdAt: new Date().toISOString(),
        };

    setResult({
      isCorrect: localCorrect,
      correctAnswerDisplay: question.correctAnswerDisplay,
      explanation: question.explanation,
      concept: question.concept,
      commonTrap: question.commonTrap,
      trick: question.trick || null,
      mistakeAnalysis: localMistake,
      difficultyMessage: 'Evaluated locally (offline mode).',
    });
    setHintStage(4);
    onAttemptRecorded();
    setSubmitting(false);
  };

  if (!isOpen) return null;

  const isNumerical = question.questionType === 'JEE_MAIN_NUMERICAL' || question.questionType === 'INTEGER';
  const canSubmit = isNumerical
    ? numericalInput.trim().length > 0
    : question.questionType === 'MULTI_CORRECT'
    ? multiOptions.length > 0
    : selectedOption !== null;

  const diffLabels = ['', 'Level 1 · Basic', 'Level 2 · JEE Main', 'Level 3 · Main Hard', 'Level 4 · JEE Adv', 'Level 5 · Challenge'];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#070b16] border border-slate-800 p-5 sm:p-6 text-slate-100 shadow-2xl space-y-5"
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div>
            <h2 className="font-['Chakra_Petch'] text-base font-bold tracking-[0.16em] uppercase text-white">
              Adaptive JEE Practice
            </h2>
            <p className="font-['JetBrains_Mono'] text-xs text-slate-400 mt-0.5">
              {question.sourceLabel} · {question.subject} · {question.chapter} · {diffLabels[question.difficulty]}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Subject filter"
              value={subjectFilter}
              onChange={(e) => {
                const nextSubj = e.target.value as JeeSubject | 'ALL';
                setSubjectFilter(nextSubj);
                setChapterFilter('');
                const q = getSuggestedPracticeQuestion({
                  subject: nextSubj === 'ALL' ? undefined : nextSubj,
                  targetDifficulty: nextSubj !== 'ALL' && profile ? profile.adaptiveDifficulty[nextSubj] : undefined,
                });
                loadQuestion(q);
              }}
              className="h-8 px-2.5 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="ALL">All Subjects</option>
              <option value="Physics">Physics</option>
              <option value="Chemistry">Chemistry</option>
              <option value="Mathematics">Mathematics</option>
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Practice"
              className="h-8 w-8 rounded-lg border border-slate-800 hover:border-slate-600 flex items-center justify-center text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {onSwitchSection && (
          <nav
            aria-label="JEE Study Sections"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
          >
            <button
              type="button"
              aria-current="page"
              className="min-h-[34px] px-3 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-xs font-medium text-cyan-200 whitespace-nowrap shrink-0"
            >
              Practice
            </button>
            {(
              [
                { id: 'pyq', label: 'PYQs' },
                { id: 'mock', label: 'Mock Test' },
                { id: 'formulas', label: 'Formulas' },
                { id: 'analytics', label: 'Progress' },
                { id: 'focus', label: 'Focus Timer' },
              ] as Array<{ id: Exclude<JeeOverlaySection, 'none'>; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSwitchSection(item.id)}
                className="min-h-[34px] px-3 rounded-lg bg-[#040710] hover:bg-white/[0.06] border border-slate-800 hover:border-slate-600 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        {/* Question Prompt */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 font-['JetBrains_Mono'] text-[11px] text-cyan-300/90">
            <span>{question.topic} · {question.questionType.replace(/_/g, ' ')}</span>
            <button
              type="button"
              onClick={() => onSpeakText(question.prompt)}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-cyan-300"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Read Aloud</span>
            </button>
          </div>

          {question.assertion && question.reason && (
            <div className="space-y-2 rounded-lg bg-[#040710] border border-slate-800 p-3.5 text-sm">
              <p><span className="font-['JetBrains_Mono'] text-xs text-cyan-300 mr-2">Assertion:</span>{question.assertion}</p>
              <p><span className="font-['JetBrains_Mono'] text-xs text-cyan-300 mr-2">Reason:</span>{question.reason}</p>
            </div>
          )}

          <p className="text-[15px] sm:text-base leading-relaxed text-slate-100 font-medium">
            {question.prompt}
          </p>
        </div>

        {/* Options / Numerical Input */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {isNumerical ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="text-xs font-['JetBrains_Mono'] text-slate-400 uppercase tracking-wider">
                Numerical / Integer Answer:
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={Boolean(result)}
                value={numericalInput}
                onChange={(e) => setNumericalInput(e.target.value)}
                placeholder="Enter exact value (e.g., 300 or 1.13)"
                className="flex-1 max-w-xs bg-[#03050c] border border-slate-700 rounded-lg px-3 py-2 text-sm font-['JetBrains_Mono'] tabular-nums text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {(question.options || []).map((opt, idx) => {
                const isMulti = question.questionType === 'MULTI_CORRECT';
                const chosen = isMulti ? multiOptions.includes(idx) : selectedOption === idx;
                const isCorrectOpt = isMulti
                  ? (question.correctOptionIndices || []).includes(idx)
                  : question.correctOptionIndex === idx;

                let stateCls = 'bg-[#040710] border-slate-800 hover:border-slate-600 text-slate-200';
                if (result) {
                  if (isCorrectOpt) stateCls = 'bg-emerald-950/35 border-emerald-500/60 text-emerald-100';
                  else if (chosen && !isCorrectOpt) stateCls = 'bg-rose-950/35 border-rose-500/60 text-rose-100';
                } else if (chosen) {
                  stateCls = 'bg-cyan-950/35 border-cyan-400/70 text-white';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={Boolean(result)}
                    onClick={() => (isMulti ? toggleMultiOption(idx) : setSelectedOption(idx))}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors flex items-start gap-3 ${stateCls}`}
                  >
                    <span className="font-['JetBrains_Mono'] text-xs mt-0.5 text-cyan-400 shrink-0">
                      {OPTION_LETTERS[idx]}.
                    </span>
                    <span className="text-sm leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Smart 4-Stage Hint Progression + Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { stage: 1 as const, label: 'Hint 1 · Concept' },
                { stage: 2 as const, label: 'Hint 2 · Formula' },
                { stage: 3 as const, label: 'Hint 3 · Approach' },
                { stage: 4 as const, label: 'Final Solution' },
              ].map((h) => {
                const unlocked = hintStage >= h.stage;
                const nextAllowed = hintStage === h.stage - 1 || unlocked;
                return (
                  <button
                    key={h.stage}
                    type="button"
                    disabled={!nextAllowed && !result}
                    onClick={() => setHintStage((prev) => (prev < h.stage ? h.stage : prev))}
                    className={`h-8 px-2.5 rounded-lg border text-xs font-['JetBrains_Mono'] flex items-center gap-1 transition-colors ${
                      unlocked
                        ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                        : nextAllowed || result
                        ? 'bg-[#040710] border-slate-700 hover:border-amber-500/50 text-slate-300'
                        : 'bg-[#040710] border-slate-800/60 text-slate-600 cursor-not-allowed'
                    }`}
                  >
                    <Lightbulb className="w-3 h-3" />
                    <span>{h.label}</span>
                  </button>
                );
              })}
            </div>

            {!result ? (
              <button
                type="submit"
                disabled={!canSubmit || submitting}
                className="h-9 px-4 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono'] uppercase tracking-wider disabled:opacity-35"
              >
                {submitting ? 'Checking...' : 'Check Answer'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {result.mistakeAnalysis?.similarQuestionId && (
                  <button
                    type="button"
                    onClick={() => handleNextQuestion(result.mistakeAnalysis?.similarQuestionId)}
                    className="h-9 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-['JetBrains_Mono']"
                  >
                    Try Similar Question
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleNextQuestion(null, 0)}
                  className="h-9 px-4 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono'] inline-flex items-center gap-1.5"
                >
                  <span>Next Question</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </form>

        {/* Progressive Hint Ladder Output */}
        {hintStage >= 1 && (
          <div className="rounded-lg bg-[#040710] border border-slate-800 p-3.5 space-y-2 text-xs">
            <div>
              <span className="font-['JetBrains_Mono'] text-amber-300 uppercase mr-2">Hint 1 (Concept):</span>
              <span className="text-slate-200">{question.hints.concept}</span>
            </div>
            {hintStage >= 2 && (
              <div className="pt-1 border-t border-slate-800/70">
                <span className="font-['JetBrains_Mono'] text-amber-300 uppercase mr-2">Hint 2 (Formula):</span>
                <span className="font-['JetBrains_Mono'] text-cyan-200">{question.hints.formula}</span>
              </div>
            )}
            {hintStage >= 3 && (
              <div className="pt-1 border-t border-slate-800/70">
                <span className="font-['JetBrains_Mono'] text-amber-300 uppercase mr-2">Hint 3 (Approach):</span>
                <span className="text-slate-200">{question.hints.approach}</span>
              </div>
            )}
            {hintStage >= 4 && !result && (
              <div className="pt-1 border-t border-slate-800/70 space-y-1">
                <div>
                  <span className="font-['JetBrains_Mono'] text-emerald-300 uppercase mr-2">Answer ({question.correctAnswerDisplay}):</span>
                  <span className="text-slate-200">{question.explanation}</span>
                </div>
                <div className="text-slate-400">Common Trap: {question.commonTrap}</div>
              </div>
            )}
          </div>
        )}

        {/* Evaluation + Mistake DNA Breakdown */}
        {result && (
          <div
            className={`rounded-lg border p-4 space-y-2.5 text-sm ${
              result.isCorrect ? 'bg-emerald-950/20 border-emerald-500/40' : 'bg-rose-950/20 border-rose-500/40'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`font-['JetBrains_Mono'] text-xs font-bold uppercase ${result.isCorrect ? 'text-emerald-300' : 'text-rose-300'}`}>
                {result.isCorrect ? '● CORRECT' : `▲ INCORRECT · Answer: ${result.correctAnswerDisplay}`}
              </span>
              <span className="font-['JetBrains_Mono'] text-[11px] text-slate-400">
                {result.difficultyMessage}
              </span>
            </div>

            <p className="text-slate-200 leading-relaxed">{result.explanation}</p>

            {result.trick && (
              <div className="text-xs text-cyan-300 pt-1">
                <span className="font-['JetBrains_Mono'] uppercase mr-1.5">JEE Shortcut:</span>
                {result.trick}
              </div>
            )}

            {result.mistakeAnalysis && (
              <div className="mt-2 pt-2.5 border-t border-rose-500/25 space-y-1.5 text-xs">
                <div className="font-['JetBrains_Mono'] text-amber-300 uppercase">
                  Mistake DNA: {result.mistakeAnalysis.mistakeType.replace(/_/g, ' ')}
                </div>
                <p className="text-slate-300"><strong className="text-white">Why wrong:</strong> {result.mistakeAnalysis.whyWrong}</p>
                <p className="text-slate-300"><strong className="text-white">Core concept:</strong> {result.mistakeAnalysis.correctConcept}</p>
                <p className="text-slate-300"><strong className="text-white">How to avoid next time:</strong> {result.mistakeAnalysis.howToAvoid}</p>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] font-['JetBrains_Mono'] text-slate-500 pt-1 border-t border-slate-900">
          <span>Bank: {JEE_QUESTION_BANK.length} local offline-ready problems</span>
          <button
            type="button"
            onClick={() => handleNextQuestion(null, 1)}
            className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Harder Question</span>
          </button>
        </div>
      </div>
    </div>
  );
};

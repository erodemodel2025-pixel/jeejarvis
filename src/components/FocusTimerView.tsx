import React, { useEffect, useState } from 'react';
import { X, Play, Pause, Square, CheckCircle2 } from 'lucide-react';
import type { JeeSubject } from '../types';

interface FocusTimerViewProps {
  isOpen: boolean;
  initialMinutes?: number;
  onClose: () => void;
  onSessionComplete: (spokenMessage: string) => void;
}

export const FocusTimerView: React.FC<FocusTimerViewProps> = ({
  isOpen,
  initialMinutes = 25,
  onClose,
  onSessionComplete,
}) => {
  const [plannedMinutes, setPlannedMinutes] = useState<number>(initialMinutes);
  const [subject, setSubject] = useState<JeeSubject>('Physics');
  const [chapter, setChapter] = useState<string>('Rotational Motion');
  const [secondsLeft, setSecondsLeft] = useState<number>(initialMinutes * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [solvedCount, setSolvedCount] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [completedSummary, setCompletedSummary] = useState<{
    elapsedSeconds: number;
    solved: number;
    correct: number;
    accuracyPct: number;
  } | null>(null);

  useEffect(() => {
    setPlannedMinutes(initialMinutes);
    setSecondsLeft(initialMinutes * 60);
  }, [initialMinutes, isOpen]);

  useEffect(() => {
    if (!isOpen || !running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          void finishSession(plannedMinutes * 60);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, running, plannedMinutes]);

  const finishSession = async (forcedElapsed?: number) => {
    setRunning(false);
    const elapsedSeconds = forcedElapsed ?? Math.max(1, plannedMinutes * 60 - secondsLeft);
    const accuracyPct = solvedCount > 0 ? Math.round((correctCount / solvedCount) * 100) : 0;
    setCompletedSummary({
      elapsedSeconds,
      solved: solvedCount,
      correct: correctCount,
      accuracyPct,
    });

    try {
      await fetch('/api/jee/focus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chapter,
          subject,
          plannedMinutes,
          elapsedSeconds,
          questionsSolved: solvedCount,
          correctCount,
          accuracyPct,
        }),
      });
    } catch {
      // offline tolerance
    }

    onSessionComplete('Focus session complete.');
  };

  if (!isOpen) return null;

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const pctDone = Math.round(((plannedMinutes * 60 - secondsLeft) / Math.max(1, plannedMinutes * 60)) * 100);

  return (
    <div className="fixed inset-0 z-40 bg-[#03050c]/95 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#070b16] border border-slate-800 p-6 space-y-6 text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-['Chakra_Petch'] text-sm font-bold tracking-[0.16em] uppercase text-white">
              Focus Study Mode
            </h2>
            <p className="font-['JetBrains_Mono'] text-xs text-slate-400">
              {subject} · {chapter}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Focus Timer"
            className="h-8 w-8 rounded-lg border border-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Duration presets & Chapter */}
        {!running && !completedSummary && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-2">
              {[25, 45, 60, 90].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setPlannedMinutes(m);
                    setSecondsLeft(m * 60);
                  }}
                  className={`h-9 rounded-lg border font-['JetBrains_Mono'] text-xs tabular-nums ${
                    plannedMinutes === m
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-[#040710] border-slate-800 text-slate-400'
                  }`}
                >
                  {m} min
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value as JeeSubject)}
                aria-label="Focus subject"
                className="h-9 px-2.5 rounded-lg bg-[#040710] border border-slate-800 text-xs text-slate-200"
              >
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Mathematics">Mathematics</option>
              </select>
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="Chapter name"
                className="h-9 px-2.5 rounded-lg bg-[#040710] border border-slate-800 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>
        )}

        {/* Quiet Minimal Timer */}
        <div className="text-center space-y-3 py-2">
          <div className="font-['JetBrains_Mono'] text-5xl sm:text-6xl font-bold tracking-wider tabular-nums text-white">
            {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
            <div className="h-full bg-cyan-400 transition-all duration-500" style={{ width: `${pctDone}%` }} />
          </div>
        </div>

        {/* Inline session progress tally */}
        {!completedSummary && (
          <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[#040710] border border-slate-800 text-xs font-['JetBrains_Mono']">
            <span className="text-slate-400">Questions Solved: {solvedCount} ({correctCount} correct)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSolvedCount((s) => s + 1);
                  setCorrectCount((c) => c + 1);
                }}
                className="px-2 py-1 rounded bg-emerald-950/40 border border-emerald-500/40 text-emerald-300"
              >
                +1 Correct
              </button>
              <button
                type="button"
                onClick={() => setSolvedCount((s) => s + 1)}
                className="px-2 py-1 rounded bg-rose-950/40 border border-rose-500/40 text-rose-300"
              >
                +1 Wrong
              </button>
            </div>
          </div>
        )}

        {completedSummary ? (
          <div className="rounded-lg bg-emerald-950/20 border border-emerald-500/40 p-4 space-y-2 text-xs font-['JetBrains_Mono']">
            <div className="flex items-center gap-2 text-emerald-300 font-semibold uppercase">
              <CheckCircle2 className="w-4 h-4" />
              <span>Focus Session Complete</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
              <div>Solved: <span className="text-white">{completedSummary.solved}</span></div>
              <div>Accuracy: <span className="text-cyan-300">{completedSummary.accuracyPct}%</span></div>
              <div>Time: <span className="text-white">{Math.round(completedSummary.elapsedSeconds / 60)}m</span></div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCompletedSummary(null);
                setSecondsLeft(plannedMinutes * 60);
                setSolvedCount(0);
                setCorrectCount(0);
              }}
              className="mt-2 h-8 px-3 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200"
            >
              Reset Timer
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="h-10 px-5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono'] uppercase inline-flex items-center gap-2"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{running ? 'Pause' : 'Start Focus'}</span>
            </button>
            {(running || secondsLeft < plannedMinutes * 60) && (
              <button
                type="button"
                onClick={() => finishSession()}
                className="h-10 px-4 rounded-lg border border-slate-700 hover:border-emerald-500/60 text-xs font-['JetBrains_Mono'] text-slate-300 inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                <span>End & Save</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

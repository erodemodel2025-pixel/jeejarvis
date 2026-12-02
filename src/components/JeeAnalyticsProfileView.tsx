import React, { useEffect, useState } from 'react';
import { X, Compass, ArrowRight, CheckCircle2 } from 'lucide-react';
import type {
  JeeAnalyticsSummary,
  JeeProfile,
  JeeStudentClass,
  JeeTargetExam,
  RevisionQueueItem,
  RevisionStage,
  VoiceMode,
} from '../types';
import type { DailyMissionPlan } from '../jee/jeeIntelligenceEngine';

interface JeeAnalyticsProfileViewProps {
  isOpen: boolean;
  initialView: 'analytics' | 'revision';
  onClose: () => void;
  profile: JeeProfile | null;
  analytics: JeeAnalyticsSummary | null;
  revisionQueue: RevisionQueueItem[];
  mission: DailyMissionPlan | null;
  onSaveProfile: (patch: Partial<JeeProfile>) => Promise<void>;
  onUpdateRevisionStage: (topicKey: string, stage: RevisionStage) => Promise<void>;
  onNavigateSection: (section: 'practice' | 'pyq' | 'mock' | 'revision' | 'formulas' | 'focus', opts?: { subject?: any; chapter?: string }) => void;
}

const STAGES: RevisionStage[] = ['LEARN', 'PRACTICE', 'REVISE', 'MASTER'];

export const JeeAnalyticsProfileView: React.FC<JeeAnalyticsProfileViewProps> = ({
  isOpen,
  initialView,
  onClose,
  profile,
  analytics,
  revisionQueue,
  mission,
  onSaveProfile,
  onUpdateRevisionStage,
  onNavigateSection,
}) => {
  const [tab, setTab] = useState<'profile' | 'analytics' | 'revision'>(
    initialView === 'revision' ? 'revision' : 'analytics'
  );
  const [studentName, setStudentName] = useState(profile?.studentName || 'Aspirant');
  const [studentClass, setStudentClass] = useState<JeeStudentClass>(profile?.studentClass || '12');
  const [targetExam, setTargetExam] = useState<JeeTargetExam>(profile?.targetExam || 'JEE Main');
  const [preferredMode, setPreferredMode] = useState<VoiceMode>(profile?.preferredMode || 'jee');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(initialView === 'revision' ? 'revision' : 'analytics');
  }, [initialView, isOpen]);

  useEffect(() => {
    if (profile) {
      setStudentName(profile.studentName);
      setStudentClass(profile.studentClass);
      setTargetExam(profile.targetExam);
      setPreferredMode(profile.preferredMode);
    }
  }, [profile]);

  if (!isOpen) return null;

  const dueItems = revisionQueue.filter(
    (r) => Date.parse(r.dueAt) <= Date.now() && r.stage !== 'MASTER'
  );

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await onSaveProfile({ studentName, studentClass, targetExam, preferredMode });
    setSaving(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#070b16] border border-slate-800 p-5 text-slate-100 shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-['Chakra_Petch'] text-base font-bold tracking-[0.16em] uppercase text-white">
              JEE Profile, Analytics & Spaced Revision
            </h2>
            <p className="font-['JetBrains_Mono'] text-xs text-slate-400">
              All numbers reflect actual recorded practice, PYQ, and mock activity only
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(['analytics', 'revision', 'profile'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`h-8 px-3 rounded-lg border text-xs font-['JetBrains_Mono'] uppercase ${
                  tab === t ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-[#03050c] border-slate-800 text-slate-400'
                }`}
              >
                {t === 'revision' ? `Revision (${dueItems.length} Due)` : t}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Analytics"
              className="h-8 w-8 rounded-lg border border-slate-800 hover:border-slate-600 flex items-center justify-center text-slate-400 hover:text-white ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Analytics & Daily Mission View */}
        {tab === 'analytics' && (
          <div className="space-y-5">
            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-['JetBrains_Mono'] tabular-nums">
              <div className="p-3 rounded-lg bg-[#040710] border border-slate-800">
                <div className="text-[10px] text-slate-400">ATTEMPTED</div>
                <div className="text-lg font-bold text-white mt-0.5">{analytics?.totalAttempted ?? 0}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#040710] border border-slate-800">
                <div className="text-[10px] text-slate-400">ACCURACY</div>
                <div className="text-lg font-bold text-cyan-300 mt-0.5">
                  {analytics && analytics.totalAttempted > 0 ? `${analytics.accuracyPct}%` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#040710] border border-slate-800">
                <div className="text-[10px] text-slate-400">AVG SOLVE TIME</div>
                <div className="text-lg font-bold text-white mt-0.5">
                  {analytics && analytics.totalAttempted > 0 ? `${analytics.avgSolvingTimeSec}s` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#040710] border border-slate-800">
                <div className="text-[10px] text-slate-400">DUE REVISION</div>
                <div className="text-lg font-bold text-amber-300 mt-0.5">{analytics?.dueRevisionsCount ?? 0}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#040710] border border-slate-800">
                <div className="text-[10px] text-slate-400">FOCUS TIME</div>
                <div className="text-lg font-bold text-emerald-300 mt-0.5">{analytics?.focusMinutesTotal ?? 0}m</div>
              </div>
            </div>

            {/* Subject Mastery Bars (Physics / Chemistry / Mathematics) */}
            <div className="rounded-lg bg-[#040710] border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between font-['JetBrains_Mono'] text-xs">
                <span className="text-cyan-300 uppercase">Subject Accuracy Profile</span>
                <span className="text-slate-500">
                  Adaptive Levels: P-{profile?.adaptiveDifficulty.Physics ?? 2} · C-{profile?.adaptiveDifficulty.Chemistry ?? 2} · M-{profile?.adaptiveDifficulty.Mathematics ?? 2}
                </span>
              </div>

              {(analytics?.subjectStats || []).map((s) => (
                <div key={s.subject} className="space-y-1">
                  <div className="flex items-center justify-between font-['JetBrains_Mono'] text-xs tabular-nums">
                    <span className="text-slate-200">{s.subject}</span>
                    <span className="text-slate-400">
                      {s.attempted > 0 ? `${s.accuracyPct}% (${s.correct}/${s.attempted} · avg ${s.avgTimeSec}s)` : 'No attempts yet'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        s.accuracyPct >= 75 ? 'bg-emerald-500' : s.accuracyPct >= 50 ? 'bg-cyan-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${s.attempted > 0 ? Math.max(4, s.accuracyPct) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* TODAY'S JEE MISSION */}
            {mission && (
              <div className="rounded-lg bg-[#040710] border border-cyan-500/30 p-4 space-y-3">
                <div className="flex items-center gap-2 font-['JetBrains_Mono'] text-xs text-cyan-300 uppercase">
                  <Compass className="w-4 h-4" />
                  <span>{mission.headline}</span>
                </div>
                <div className="space-y-2">
                  {mission.steps.map((st) => (
                    <div
                      key={st.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded bg-[#070b16] border border-slate-800/80"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white">{st.label}</div>
                        <div className="text-[11px] text-slate-400">{st.detail}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateSection(st.actionSection, { subject: st.subject, chapter: st.chapter });
                        }}
                        className="h-7 px-2.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-[11px] font-['JetBrains_Mono'] whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                      >
                        <span>Start</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Weak Topics & Mistake DNA Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg bg-[#040710] border border-slate-800 p-4 space-y-2">
                <h3 className="font-['JetBrains_Mono'] text-xs text-amber-300 uppercase">Weak Topics</h3>
                {!analytics || analytics.weakTopics.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    {analytics?.totalAttempted ? 'No topics below 70% accuracy yet.' : 'Attempt questions to detect weak topics.'}
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {analytics.weakTopics.map((w, i) => (
                      <li key={i} className="flex items-center justify-between gap-2 text-slate-300">
                        <span className="truncate">{w.subject} · {w.chapter} ({w.topic})</span>
                        <span className="font-['JetBrains_Mono'] tabular-nums text-rose-300 shrink-0">{w.accuracyPct}%</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg bg-[#040710] border border-slate-800 p-4 space-y-2">
                <h3 className="font-['JetBrains_Mono'] text-xs text-rose-300 uppercase">Mistake DNA Breakdown</h3>
                {!analytics || Object.values(analytics.mistakeDnaCounts).every((v) => v === 0) ? (
                  <p className="text-xs text-slate-400">No mistake patterns logged yet.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 font-['JetBrains_Mono'] text-[11px] tabular-nums">
                    {Object.entries(analytics.mistakeDnaCounts)
                      .filter(([, count]) => count > 0)
                      .map(([k, count]) => (
                        <div key={k} className="flex items-center justify-between px-2 py-1 rounded bg-[#070b16] border border-slate-800">
                          <span className="text-slate-300 truncate">{k.replace(/_/g, ' ')}</span>
                          <span className="text-amber-300 font-bold">{count}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Spaced Revision Engine */}
        {tab === 'revision' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-300">
                Pipeline: <span className="font-['JetBrains_Mono'] text-cyan-300">LEARN → PRACTICE → REVISE → MASTER</span>. Repeated mistakes automatically re-queue into REVISE.
              </p>
            </div>

            {revisionQueue.length === 0 ? (
              <div className="p-8 rounded-lg bg-[#040710] border border-slate-800 text-center space-y-3">
                <p className="text-sm text-slate-300">Your Spaced Revision queue is empty until you practice questions.</p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateSection('practice');
                  }}
                  className="h-9 px-4 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-['JetBrains_Mono']"
                >
                  Solve First Question
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg overflow-hidden">
                {revisionQueue.map((item) => {
                  const isDue = Date.parse(item.dueAt) <= Date.now() && item.stage !== 'MASTER';
                  return (
                    <div key={item.topicKey} className="p-3.5 bg-[#040710] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-['JetBrains_Mono'] text-[11px] flex items-center gap-2">
                          <span className={isDue ? 'text-amber-300 font-semibold' : 'text-emerald-400'}>
                            {isDue ? '● DUE FOR REVISION' : '● SCHEDULED'}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="text-cyan-300">{item.subject}</span>
                          <span className="text-slate-500">·</span>
                          <span className="text-slate-400">{item.attemptsCount} attempts</span>
                        </div>
                        <div className="text-sm text-white font-medium truncate">
                          {item.chapter} — {item.topic}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {STAGES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => onUpdateRevisionStage(item.topicKey, st)}
                            className={`h-7 px-2 rounded border font-['JetBrains_Mono'] text-[10px] ${
                              item.stage === st
                                ? 'bg-cyan-500/25 border-cyan-400 text-white'
                                : 'bg-[#070b16] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateSection('practice', { subject: item.subject, chapter: item.chapter });
                          }}
                          className="h-7 px-2.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 font-['JetBrains_Mono'] text-[10px]"
                        >
                          Drill
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Personal Profile Settings */}
        {tab === 'profile' && (
          <form onSubmit={handleProfileSubmit} className="max-w-lg space-y-4">
            <div className="space-y-1.5">
              <label className="block font-['JetBrains_Mono'] text-xs text-slate-400 uppercase">Student Name</label>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#040710] border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block font-['JetBrains_Mono'] text-xs text-slate-400 uppercase">Class</label>
                <select
                  value={studentClass}
                  onChange={(e) => setStudentClass(e.target.value as JeeStudentClass)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#040710] border border-slate-700 text-sm text-white"
                >
                  <option value="11">Class 11</option>
                  <option value="12">Class 12</option>
                  <option value="Dropper">Dropper</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block font-['JetBrains_Mono'] text-xs text-slate-400 uppercase">Target Exam</label>
                <select
                  value={targetExam}
                  onChange={(e) => setTargetExam(e.target.value as JeeTargetExam)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#040710] border border-slate-700 text-sm text-white"
                >
                  <option value="JEE Main">JEE Main</option>
                  <option value="JEE Advanced">JEE Advanced</option>
                  <option value="Both">Both Main & Advanced</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-['JetBrains_Mono'] text-xs text-slate-400 uppercase">Default Mentor Mode</label>
              <select
                value={preferredMode}
                onChange={(e) => setPreferredMode(e.target.value as VoiceMode)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#040710] border border-slate-700 text-sm text-white"
              >
                <option value="study">Study Mode</option>
                <option value="jee">JEE Mode</option>
                <option value="rapid_fire">Rapid Fire Mode</option>
                <option value="doubt">Doubt Mode</option>
                <option value="revision">Revision Mode</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="h-9 px-5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 font-['JetBrains_Mono'] text-xs uppercase inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

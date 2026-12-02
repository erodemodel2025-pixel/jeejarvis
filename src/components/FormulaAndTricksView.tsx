import React, { useMemo, useState } from 'react';
import { X, Search, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { JeeSubject } from '../types';
import { JEE_FORMULA_CATEGORIES, JEE_TRICKS, searchFormulas } from '../jee/formulaAndTricksLibrary';

interface FormulaAndTricksViewProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FormulaAndTricksView: React.FC<FormulaAndTricksViewProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'formulas' | 'tricks'>('formulas');
  const [subject, setSubject] = useState<JeeSubject | 'ALL'>('ALL');
  const [category, setCategory] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  const availableCategories = useMemo(() => {
    if (subject !== 'ALL') return JEE_FORMULA_CATEGORIES[subject];
    return [...JEE_FORMULA_CATEGORIES.Physics, ...JEE_FORMULA_CATEGORIES.Chemistry, ...JEE_FORMULA_CATEGORIES.Mathematics];
  }, [subject]);

  const formulas = useMemo(() => {
    return searchFormulas({
      subject: subject === 'ALL' ? undefined : subject,
      category: category === 'ALL' ? undefined : category,
      query: search || undefined,
    });
  }, [subject, category, search]);

  const filteredTricks = useMemo(() => {
    if (!search.trim()) return JEE_TRICKS;
    const q = search.toLowerCase();
    return JEE_TRICKS.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.rule.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q)
    );
  }, [search]);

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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-['Chakra_Petch'] text-base font-bold tracking-[0.16em] uppercase text-white">
              JEE Formula Library & Shortcuts
            </h2>
            <p className="font-['JetBrains_Mono'] text-xs text-slate-400">
              Complete Physics (18), Chemistry (5), Maths (8) sheets + Verified Exam Tricks
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('formulas')}
              className={`h-8 px-3 rounded-lg border text-xs font-['JetBrains_Mono'] ${
                activeTab === 'formulas' ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-[#03050c] border-slate-800 text-slate-400'
              }`}
            >
              Formulas ({formulas.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tricks')}
              className={`h-8 px-3 rounded-lg border text-xs font-['JetBrains_Mono'] ${
                activeTab === 'tricks' ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-[#03050c] border-slate-800 text-slate-400'
              }`}
            >
              Exam Tricks ({filteredTricks.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Formulas"
              className="h-8 w-8 rounded-lg border border-slate-800 hover:border-slate-600 flex items-center justify-center text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <div className="sm:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={activeTab === 'formulas' ? 'Search formula, symbol, trap, chapter...' : 'Search shortcut, elimination rule...'}
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          {activeTab === 'formulas' && (
            <>
              <select
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value as any);
                  setCategory('ALL');
                }}
                aria-label="Formula subject"
                className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
              >
                <option value="ALL">All Subjects</option>
                <option value="Physics">Physics (18)</option>
                <option value="Chemistry">Chemistry (5)</option>
                <option value="Mathematics">Mathematics (8)</option>
              </select>

              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                aria-label="Formula category"
                className="h-8 px-2 rounded-lg bg-[#03050c] border border-slate-700 text-xs text-slate-200"
              >
                <option value="ALL">All Chapters</option>
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {activeTab === 'formulas' ? (
          <div className="space-y-2.5">
            {formulas.length === 0 ? (
              <p className="text-xs text-slate-400 p-6 text-center">No matching formulas found.</p>
            ) : (
              formulas.map((f) => (
                <div key={f.id} className="rounded-lg bg-[#040710] border border-slate-800 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                    <span className="font-['JetBrains_Mono'] text-[11px] text-cyan-300">
                      {f.subject} · {f.category}
                    </span>
                  </div>
                  <div className="font-['JetBrains_Mono'] text-xs sm:text-sm text-cyan-200 bg-[#070b16] border border-slate-800/80 rounded px-3 py-2 overflow-x-auto">
                    {f.formula}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300 pt-1">
                    <p><span className="text-slate-400 font-medium">Symbols:</span> {f.symbolMeanings}</p>
                    <p><span className="text-slate-400 font-medium">When to use:</span> {f.whenToUse}</p>
                    <p className="text-amber-300/90"><span className="font-medium">Common Trap:</span> {f.commonTrap}</p>
                    <p className="text-emerald-300/90"><span className="font-medium">Example:</span> {f.example}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTricks.map((t) => {
              const isValid = t.strategyType === 'VALID EXAM STRATEGY';
              return (
                <div
                  key={t.id}
                  className={`rounded-lg border p-4 space-y-2 ${
                    isValid ? 'bg-[#040710] border-emerald-500/30' : 'bg-rose-950/15 border-rose-500/35'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isValid ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <h3 className="text-sm font-semibold text-white">{t.title}</h3>
                    </div>
                    <span
                      className={`font-['JetBrains_Mono'] text-[11px] ${
                        isValid ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {t.strategyType} · {t.subject}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">{t.rule}</p>
                  <p className="text-xs font-['JetBrains_Mono'] text-cyan-300/90">Example: {t.example}</p>
                  {t.warning && <p className="text-xs text-rose-300">Caution: {t.warning}</p>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

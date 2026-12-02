import React from 'react';
import { ArrowUpRight, Sparkles, Compass } from 'lucide-react';
import type { AnswerCardData } from '../types';

interface AnswerCardProps {
  card: AnswerCardData;
  onSelectTopic: (topicQuestion: string) => void;
  onRequestDepth: (depthCmd: 'Short ah sollu' | 'Explain in detail') => void;
  smartBoardMode?: boolean;
}

export const AnswerCard: React.FC<AnswerCardProps> = ({
  card,
  onSelectTopic,
  onRequestDepth,
  smartBoardMode = false,
}) => {
  return (
    <section
      aria-label="Structured Answer Card"
      className={`w-full rounded-2xl border border-slate-200/90 dark:border-white/[0.09] bg-white/95 dark:bg-[#08101e]/94 text-left shadow-lg transition-colors ${
        smartBoardMode ? 'p-5 space-y-3.5' : 'p-3.5 sm:p-4 space-y-2.5'
      } animate-fade-in`}
    >
      {/* Header & Clean Provenance */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200/80 dark:border-white/10 pb-2">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider font-medium text-sky-700 dark:text-cyan-400">
            {card.category}
            {card.lastUpdated ? ` · Updated ${card.lastUpdated}` : ''}
          </div>
          <h3
            className={`font-semibold text-slate-900 dark:text-white leading-snug mt-0.5 ${
              smartBoardMode ? 'text-lg' : 'text-sm sm:text-base'
            }`}
          >
            {card.title}
          </h3>
        </div>

        {/* Quick Response Length Refinements */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onRequestDepth('Short ah sollu')}
            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 hover:border-sky-500/40 dark:hover:border-cyan-400/40 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            Short
          </button>
          <button
            type="button"
            onClick={() => onRequestDepth('Explain in detail')}
            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 hover:border-sky-500/40 dark:hover:border-cyan-400/40 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            In detail
          </button>
        </div>
      </div>

      {/* Key Focus Points */}
      {card.focusPoints && card.focusPoints.length > 0 && (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {card.focusPoints.map((pt, idx) => (
            <li
              key={idx}
              className={`flex items-start gap-2 text-slate-700 dark:text-slate-200 ${
                smartBoardMode ? 'text-sm' : 'text-xs'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400 shrink-0 mt-0.5" />
              <span>{pt}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Careers Line */}
      {card.careers && card.careers.length > 0 && (
        <div
          className={`flex flex-wrap items-center gap-1.5 pt-1 text-slate-600 dark:text-slate-300 ${
            smartBoardMode ? 'text-sm' : 'text-xs'
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium text-slate-800 dark:text-slate-100">Paths:</span>
          <span>{card.careers.join(' · ')}</span>
        </div>
      )}

      {/* Clickable Related Topic Follow-ups */}
      {card.relatedTopics && card.relatedTopics.length > 0 && (
        <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
          {card.relatedTopics.map((topic, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectTopic(`Tell me about ${topic}`)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-sky-50 dark:bg-white/[0.04] dark:hover:bg-cyan-500/15 border border-slate-200/80 dark:border-white/10 hover:border-sky-400/50 dark:hover:border-cyan-400/40 text-xs font-medium text-slate-700 dark:text-cyan-200 inline-flex items-center gap-1 transition-colors"
            >
              <span>{topic}</span>
              <ArrowUpRight className="w-3 h-3 opacity-70" />
            </button>
          ))}
        </div>
      )}

      {/* Source & Conceptual/Verification Note */}
      {(card.sourceName || card.dataNote) && (
        <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 dark:border-white/5">
          <span className="truncate">
            Source: {card.sourceName || 'Structured Engineering Guide'}
          </span>
          {card.dataNote && <span className="italic">{card.dataNote}</span>}
        </div>
      )}
    </section>
  );
};

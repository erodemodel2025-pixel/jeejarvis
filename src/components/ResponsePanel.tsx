import React, { useState } from 'react';
import katex from 'katex';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Mail,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  ShieldAlert,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ApiRoutingMetadata,
  CodeArtifactPayload,
  EmailComposePreview,
  PendingConfirmationRecord,
  ResearchReport,
  VerifiedSourceRef,
  VisionAnalysisResult,
} from '../types';

export interface TranscriptCorrectionMeta {
  originalText: string;
  correctedText: string;
  correctionApplied: boolean;
  reason?: string;
}

interface ResponsePanelProps {
  lastUserPrompt: string;
  lastAssistantReply: string;
  isProcessing: boolean;
  isResponseCollapsed: boolean;
  onToggleCollapse: () => void;
  onSpeakReply: () => void;
  requestError: string | null;
  onRetryConnection: () => void;
  lastReplySources: VerifiedSourceRef[];
  lastRouting: ApiRoutingMetadata | null;
  lastLatencyMs: number | null;
  smartBoardMode: boolean;
  isSpeaking?: boolean;
  isVoicePaused?: boolean;
  onTogglePauseVoice?: () => void;
  onOpenCodePreview?: (artifact: CodeArtifactPayload) => void;
  suggestedFollowUps?: string[];
  onSelectFollowUp?: (question: string) => void;
  pendingConfirmation?: PendingConfirmationRecord | null;
  onResolveConfirmation?: (token: string, decision: 'approve' | 'reject') => void;
  emailPreview?: EmailComposePreview | null;
  needsGmailAuth?: boolean;
  isSigningInGmail?: boolean;
  onConnectGmail?: (includeSend?: boolean) => void;
  onOpenEmailWorkspace?: () => void;
  researchReport?: ResearchReport | null;
  visionAnalysis?: VisionAnalysisResult | null;
  transcriptCorrection?: TranscriptCorrectionMeta | null;
  onRegenerate?: () => void;
  onEditPrompt?: () => void;
  activeCapability?: { id: string; name: string; group: string } | null;
  lastTtftMs?: number | null;
  isIncomplete?: boolean;
  incompleteReason?: string | null;
}

export function renderKatexMarkup(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return '';
  }
}

export function splitResponseMathBlocks(text: string): string[] {
  return String(text || '')
    .split(
      /(```[\s\S]*?```|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{(?:aligned\*?|align\*?|cases|pmatrix|bmatrix|vmatrix|Bmatrix|matrix|gather\*?|split)\}[\s\S]*?\\end\{(?:aligned\*?|align\*?|cases|pmatrix|bmatrix|vmatrix|Bmatrix|matrix|gather\*?|split)\})/g
    )
    .filter(Boolean);
}

function isSafeHref(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInlineMarkdownAndMath(line: string, depth = 0): React.ReactNode {
  const tokenRegex =
    /(\\\([\s\S]+?\\\)|\$(?:\\.|[^$\n])+?\$|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
  const parts = line.split(tokenRegex).filter((p) => p !== '');
  return parts.map((part, idx) => {
    if (
      (part.startsWith('$') && part.endsWith('$') && part.length > 2 && !part.startsWith('$$')) ||
      (part.startsWith('\\(') && part.endsWith('\\)') && part.length > 4)
    ) {
      const inner = part.startsWith('\\(') ? part.slice(2, -2) : part.slice(1, -1);
      const html = renderKatexMarkup(inner, false);
      if (html) {
        return (
          <span
            key={idx}
            className="inline-block align-middle max-w-full overflow-x-auto text-slate-950 dark:text-cyan-50 px-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
      return <code key={idx}>{inner}</code>;
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const innerBold = part.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
          {depth < 2 ? renderInlineMarkdownAndMath(innerBold, depth + 1) : innerBold}
        </strong>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      const innerEm = part.slice(1, -1);
      return (
        <em key={idx} className="italic text-slate-700 dark:text-slate-300">
          {depth < 2 ? renderInlineMarkdownAndMath(innerEm, depth + 1) : innerEm}
        </em>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 font-mono text-[0.9em] text-sky-800 dark:text-cyan-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    const linkMatch = part.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch && isSafeHref(linkMatch[2])) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-700 dark:text-cyan-300 underline decoration-sky-500/40 hover:decoration-cyan-300 inline-flex items-center gap-0.5"
        >
          <span>{linkMatch[1]}</span>
          <ExternalLink className="w-3 h-3 shrink-0" />
        </a>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const CodeBlockCard: React.FC<{
  language: string;
  code: string;
  index: number;
  onOpenCodePreview?: (artifact: CodeArtifactPayload) => void;
}> = ({ language, code, index, onOpenCodePreview }) => {
  const [blockCopied, setBlockCopied] = useState(false);
  const langLower = (language || 'text').toLowerCase();
  const previewable = langLower === 'html' || langLower === 'htm' || langLower === 'svg';

  const handleCopyBlock = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setBlockCopied(true);
      window.setTimeout(() => setBlockCopied(false), 1500);
    } catch {
      setBlockCopied(false);
    }
  };

  const handleDownloadBlock = () => {
    const extMap: Record<string, string> = {
      typescript: 'ts',
      ts: 'ts',
      tsx: 'tsx',
      javascript: 'js',
      js: 'js',
      python: 'py',
      py: 'py',
      html: 'html',
      css: 'css',
      svg: 'svg',
      json: 'json',
      sql: 'sql',
    };
    const ext = extMap[langLower] || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-snippet-${index + 1}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="text-left rounded-xl bg-slate-950 border border-slate-700/70 dark:border-white/12 overflow-hidden">
      <div className="px-3 py-1.5 bg-slate-900/90 border-b border-white/10 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
        <span className="uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          <Code2 className="w-3.5 h-3.5" />
          {langLower}
        </span>
        <div className="flex items-center gap-1.5">
          {onOpenCodePreview && (
            <button
              type="button"
              onClick={() =>
                onOpenCodePreview({
                  id: `inline-code-${index}`,
                  title: `Snippet (${langLower.toUpperCase()})`,
                  language: langLower,
                  code,
                  previewable,
                })
              }
              className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 transition-colors"
            >
              {previewable ? 'Live Preview' : 'Open IDE'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyBlock()}
            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/15 text-slate-200 inline-flex items-center gap-1 transition-colors"
          >
            {blockCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{blockCopied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBlock}
            title="Download file"
            aria-label="Download code block"
            className="p-1 rounded bg-white/5 hover:bg-white/15 text-slate-200 transition-colors"
          >
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3 text-xs font-mono text-cyan-100 select-text">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const FormattedReplyText: React.FC<{
  text: string;
  smartBoardMode: boolean;
  onOpenCodePreview?: (artifact: CodeArtifactPayload) => void;
}> = React.memo(({ text, smartBoardMode, onOpenCodePreview }) => {
  const isStructured =
    text.includes('\n') || text.includes('```') || text.includes('$$') || text.includes('\\begin{') || text.length > 220;
  const blocks = splitResponseMathBlocks(text);

  return (
    <div
      className={`space-y-2 leading-relaxed ${
        isStructured ? 'text-left' : 'text-center'
      } ${
        smartBoardMode
          ? 'text-[clamp(1.0625rem,1.4vw,1.35rem)] font-medium'
          : 'text-[clamp(0.9rem,1.05vw,1rem)]'
      }`}
    >
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const rawInner = block.slice(3, -3);
          const langMatch = rawInner.match(/^([a-zA-Z0-9_-]+)\n/);
          const lang = langMatch?.[1] || 'text';
          const code = (langMatch ? rawInner.slice(langMatch[0].length) : rawInner).trim();
          return (
            <CodeBlockCard
              key={bIdx}
              language={lang}
              code={code}
              index={bIdx}
              onOpenCodePreview={onOpenCodePreview}
            />
          );
        }

          const isDisplayDelims =
            (block.startsWith('$$') && block.endsWith('$$') && block.length > 4) ||
            (block.startsWith('\\[') && block.endsWith('\\]') && block.length > 4);
          const isStandaloneEnv =
            block.startsWith('\\begin{') && /\\end\{[a-zA-Z*]+\}$/.test(block);
          if (isDisplayDelims || isStandaloneEnv) {
            const innerLatex = isDisplayDelims ? block.slice(2, -2) : block;
            const html = renderKatexMarkup(innerLatex, true);
            if (html) {
              return (
                <div
                  key={bIdx}
                  className="w-full max-w-full overflow-x-auto py-1.5 px-2.5 rounded-xl bg-slate-100/70 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] text-slate-950 dark:text-cyan-50"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              );
            }
          }

          const lines = block.split('\n').map((l) => l.trimEnd());
          return (
            <div key={bIdx} className="space-y-1.5">
              {lines.map((line, lIdx) => {
                if (!line.trim()) return null;
                const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
                if (headingMatch) {
                  return (
                    <h4
                      key={lIdx}
                      className="font-display font-semibold text-slate-950 dark:text-cyan-200 pt-1 text-[0.98em]"
                    >
                      {renderInlineMarkdownAndMath(headingMatch[1])}
                    </h4>
                  );
                }
                const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
                const numMatch = line.match(/^(\d+[.)])\s+(.*)$/);
                if (bulletMatch) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="text-sky-600 dark:text-cyan-400 shrink-0">•</span>
                      <span className="min-w-0 flex-1">{renderInlineMarkdownAndMath(bulletMatch[1])}</span>
                    </div>
                  );
                }
                if (numMatch) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="text-sky-700 dark:text-cyan-300 font-medium shrink-0">
                        {numMatch[1]}
                      </span>
                      <span className="min-w-0 flex-1">{renderInlineMarkdownAndMath(numMatch[2])}</span>
                    </div>
                  );
                }
                return <p key={lIdx}>{renderInlineMarkdownAndMath(line)}</p>;
              })}
            </div>
          );
        })}
      </div>
    );
  }
);

FormattedReplyText.displayName = 'FormattedReplyText';

export const ResponsePanel: React.FC<ResponsePanelProps> = React.memo(
  ({
    lastUserPrompt,
    lastAssistantReply,
    isProcessing,
    isResponseCollapsed,
    onToggleCollapse,
    onSpeakReply,
    requestError,
    onRetryConnection,
    lastReplySources,
    lastRouting,
    smartBoardMode,
    isSpeaking = false,
    isVoicePaused = false,
    onTogglePauseVoice,
    onOpenCodePreview,
    suggestedFollowUps = [],
    onSelectFollowUp,
    pendingConfirmation,
    onResolveConfirmation,
    emailPreview,
    needsGmailAuth = false,
    isSigningInGmail = false,
    onConnectGmail,
    onOpenEmailWorkspace,
    researchReport,
    visionAnalysis,
    transcriptCorrection,
    onRegenerate,
    onEditPrompt,
    isIncomplete = false,
    incompleteReason = null,
  }) => {
    const [showResearchDetails, setShowResearchDetails] = useState(false);
    const [showOcrText, setShowOcrText] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopyReply = async () => {
      if (!lastAssistantReply) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(lastAssistantReply);
        } else {
          const ta = document.createElement('textarea');
          ta.value = lastAssistantReply;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch {
        setCopied(false);
      }
    };

    const hasSources = lastReplySources.length > 0;

    return (
      <section
        aria-label="Assistant Response"
        className="w-full max-w-[min(46rem,100%)] rounded-2xl border border-slate-200/90 dark:border-white/[0.09] bg-white/95 dark:bg-[#08101e]/94 shadow-xl transition-colors animate-fade-in overflow-hidden"
      >
        {/* Minimal Prompt Header */}
        <div className="px-4 py-2 border-b border-slate-200/75 dark:border-white/[0.07] flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {lastUserPrompt ? (
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {lastUserPrompt}
              </span>
            ) : (
              <span>Response</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {lastUserPrompt && !isProcessing && onEditPrompt && (
              <button
                type="button"
                onClick={onEditPrompt}
                aria-label="Edit prompt"
                title="Edit prompt"
                className="h-9 px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-[11px]">Edit</span>
              </button>
            )}
            {lastUserPrompt && !isProcessing && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                aria-label="Regenerate response"
                title="Regenerate response"
                className="h-9 px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-[11px]">Retry</span>
              </button>
            )}
            {lastAssistantReply && !isProcessing && (
              <button
                type="button"
                onClick={() => void handleCopyReply()}
                aria-label={copied ? 'Copied response' : 'Copy response'}
                title={copied ? 'Copied' : 'Copy response'}
                className="h-9 px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied && <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Copied</span>}
              </button>
            )}
            {isSpeaking && onTogglePauseVoice && (
              <button
                type="button"
                onClick={onTogglePauseVoice}
                aria-label={isVoicePaused ? 'Resume voice' : 'Pause voice'}
                title={isVoicePaused ? 'Resume voice' : 'Pause voice'}
                className="h-9 px-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-cyan-300 flex items-center justify-center gap-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                {isVoicePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
            )}
            {lastAssistantReply && !isProcessing && (
              <button
                type="button"
                onClick={onSpeakReply}
                aria-label="Speak response"
                title="Speak response"
                className="h-9 w-9 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={isResponseCollapsed ? 'Expand response' : 'Collapse response'}
              className="h-9 w-9 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            >
              {isResponseCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {!isResponseCollapsed && (
          <div className="p-4 sm:p-5 space-y-3">
            {transcriptCorrection?.correctionApplied &&
              transcriptCorrection.originalText !== transcriptCorrection.correctedText && (
                <div
                  title={transcriptCorrection.reason || 'Context-aware Tamil correction applied'}
                  className="rounded-xl border border-sky-200/80 dark:border-cyan-500/20 bg-sky-50/70 dark:bg-cyan-950/25 px-3 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5"
                >
                  <span className="text-slate-500 dark:text-slate-400">
                    Recognized:{' '}
                    <span className="text-slate-700 dark:text-slate-200">
                      {transcriptCorrection.originalText}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-sky-600 dark:text-cyan-400">
                    →
                  </span>
                  <span className="text-slate-700 dark:text-cyan-100 font-medium">
                    Corrected: {transcriptCorrection.correctedText}
                  </span>
                </div>
              )}

            {/* Inline Google Gmail Connect Prompt */}
            {(needsGmailAuth || lastRouting?.intent === 'email_send_scope_required') && !isProcessing && onConnectGmail && (
              <div className="rounded-xl border border-sky-500/35 bg-sky-50/80 dark:bg-cyan-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex items-center gap-2 text-sky-900 dark:text-cyan-100">
                  <Mail className="w-4 h-4 text-sky-600 dark:text-cyan-300 shrink-0" />
                  <span>
                    {lastRouting?.intent === 'email_send_scope_required'
                      ? 'Your Gmail account is connected read-only. Grant send permission to send this draft (with confirmation).'
                      : 'Connect your Gmail account in this session to search, read, draft, or send emails (confirmation required before sending).'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onConnectGmail(true)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 shadow-sm text-xs font-medium inline-flex items-center gap-2 transition-colors shrink-0"
                >
                  <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>
                    {isSigningInGmail
                      ? 'Retry Google Sign-In'
                      : lastRouting?.intent === 'email_send_scope_required'
                      ? 'Enable Send Access'
                      : 'Connect Gmail'}
                  </span>
                </button>
              </div>
            )}

            {/* Email Compose / Reply Preview Card */}
            {emailPreview && !isProcessing && (
              <div className="rounded-xl border border-sky-500/35 bg-sky-50/75 dark:bg-cyan-950/25 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/20 pb-2">
                  <div className="font-semibold text-sky-900 dark:text-cyan-200 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" />
                    Email Preview ({emailPreview.mode.replace('_', ' ').toUpperCase()})
                  </div>
                  <div className="flex items-center gap-2">
                    {emailPreview.style && (
                      <span className="text-[10px] uppercase tracking-wider text-sky-700/80 dark:text-cyan-300/80">
                        {emailPreview.style}
                      </span>
                    )}
                    {onOpenEmailWorkspace && (
                      <button
                        type="button"
                        onClick={onOpenEmailWorkspace}
                        className="px-2 py-0.5 rounded-md bg-sky-600/15 hover:bg-sky-600/25 dark:bg-cyan-400/15 dark:hover:bg-cyan-400/25 text-sky-800 dark:text-cyan-200 text-[11px] font-medium transition-colors"
                      >
                        Edit in Workspace
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-200">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">To: </span>
                    <span className="font-mono">{emailPreview.to || '(missing recipient)'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">CC: </span>
                    <span className="font-mono">{emailPreview.cc || '(none)'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">BCC: </span>
                    <span className="font-mono">{emailPreview.bcc || '(none)'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Subject: </span>
                    <span className="font-medium">{emailPreview.subject}</span>
                  </div>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 dark:text-slate-100 bg-white/80 dark:bg-black/35 rounded-lg p-2.5 border border-slate-200/80 dark:border-white/10 max-h-40 overflow-y-auto">
                  {emailPreview.body}
                </pre>
              </div>
            )}

            {/* Interactive Permission / Confirmation Gate */}
            {pendingConfirmation && pendingConfirmation.status === 'pending' && onResolveConfirmation && !isProcessing && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex items-start gap-2 text-xs">
                  <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-amber-950 dark:text-amber-100">
                      {pendingConfirmation.title}
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-200/90 mt-0.5 whitespace-pre-line">
                      {pendingConfirmation.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onResolveConfirmation(pendingConfirmation.token, 'approve')}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {pendingConfirmation.module === 'email' ? 'Confirm Send Email' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveConfirmation(pendingConfirmation.token, 'reject')}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-200 hover:bg-rose-500/20 dark:bg-white/10 dark:hover:bg-rose-500/25 text-slate-800 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="text-slate-900 dark:text-slate-100 max-h-[38dvh] sm:max-h-[44dvh] overflow-y-auto pr-1 select-text">
              {lastAssistantReply ? (
                <>
                  <FormattedReplyText
                    text={lastAssistantReply}
                    smartBoardMode={smartBoardMode}
                    onOpenCodePreview={onOpenCodePreview}
                  />
                  {isProcessing && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-4 align-text-bottom ml-1 bg-sky-600 dark:bg-cyan-400 animate-pulse"
                    />
                  )}
                </>
              ) : isProcessing ? (
                <p className="text-sm text-center text-slate-500 dark:text-slate-400 py-2">
                  Waiting for first response tokens...
                </p>
              ) : null}
            </div>

            {/* Compact Vision / OCR Metadata & Extracted Text Preview */}
            {visionAnalysis && !isProcessing && (
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/90 dark:bg-white/[0.025] px-3 py-2 text-[11px] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
                    <Eye className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400 shrink-0" />
                    <span>
                      Vision · {visionAnalysis.taskMode.toUpperCase()} ({visionAnalysis.captureSource.replace('_', ' ')})
                    </span>
                    {visionAnalysis.ocrEngineUsed !== 'none' && (
                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                        · OCR: {visionAnalysis.ocrEngineUsed.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                  {visionAnalysis.ocrText && (
                    <button
                      type="button"
                      onClick={() => setShowOcrText((prev) => !prev)}
                      className="text-sky-700 dark:text-cyan-300 hover:underline font-medium"
                    >
                      {showOcrText ? 'Hide OCR Text' : 'View Extracted Text'}
                    </button>
                  )}
                </div>
                {showOcrText && visionAnalysis.ocrText && (
                  <pre className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white dark:bg-black/40 border border-slate-200/80 dark:border-white/10 p-2 font-mono text-[10.5px] text-slate-700 dark:text-slate-200">
                    {visionAnalysis.ocrText}
                  </pre>
                )}
              </div>
            )}

            {/* Compact Expandable Live Research Verification Strip */}
            {researchReport && !isProcessing && (
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/90 dark:bg-white/[0.025] px-3 py-2 text-[11px] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400 shrink-0" />
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {researchReport.mode.replace('_', ' ')}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      · {researchReport.sourcesCount} source(s) · {researchReport.verificationStatus}
                    </span>
                    {researchReport.conflictDetected && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300 font-medium">
                        <AlertTriangle className="w-3 h-3" />
                        Conflict noted
                      </span>
                    )}
                  </div>
                  {(researchReport.claims.length > 0 || researchReport.conflictNotes) && (
                    <button
                      type="button"
                      onClick={() => setShowResearchDetails((prev) => !prev)}
                      className="text-sky-700 dark:text-cyan-300 hover:underline font-medium shrink-0"
                    >
                      {showResearchDetails ? 'Hide Verification' : 'Verify Claims & Dates'}
                    </button>
                  )}
                </div>

                {showResearchDetails && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
                    {researchReport.conflictNotes && (
                      <div className="text-[10.5px] text-amber-700 dark:text-amber-300">
                        {researchReport.conflictNotes}
                      </div>
                    )}
                    {researchReport.claims.map((claim, i) => (
                      <div
                        key={i}
                        className="p-2 rounded-lg bg-white/80 dark:bg-black/30 border border-slate-200/70 dark:border-white/[0.06] space-y-0.5"
                      >
                        <div className="text-slate-800 dark:text-slate-200">{claim.claim}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                          <span className="uppercase tracking-wide font-mono">{claim.consensusStatus}</span>
                          <span>Sources: {claim.supportingSourceIds.join(', ')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {isIncomplete && !isProcessing && (
              <div
                role="status"
                className="rounded-xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0 text-amber-950 dark:text-amber-100">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold">
                      This answer may be incomplete or was interrupted before finishing.
                    </div>
                    {incompleteReason && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-200/90 mt-0.5">
                        {incompleteReason}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Complete Answer
                </button>
              </div>
            )}

            {requestError && !isProcessing && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-800 dark:text-cyan-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            )}

            {!isProcessing &&
              !requestError &&
              lastAssistantReply &&
              suggestedFollowUps.length > 0 &&
              onSelectFollowUp && (
                <div className="pt-1 flex flex-wrap items-center justify-center gap-1.5" aria-label="Suggested follow-up questions">
                  {suggestedFollowUps.slice(0, 3).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSelectFollowUp(q)}
                      className="min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100/90 hover:bg-sky-50 dark:bg-white/[0.04] dark:hover:bg-cyan-500/15 border border-slate-200/90 dark:border-white/10 hover:border-sky-400/50 dark:hover:border-cyan-400/45 text-xs text-slate-700 dark:text-slate-200 transition-colors text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}

            {hasSources && !isProcessing && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-600 dark:text-slate-300">Sources:</span>
                {lastReplySources.map((src, idx) => (
                  <React.Fragment key={src.id || idx}>
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <a
                      href={src.sourceUrl || '#'}
                      target={src.sourceUrl ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      className="text-sky-700 dark:text-cyan-300/90 hover:underline inline-flex items-center gap-1 max-w-[200px]"
                    >
                      <span className="truncate">{src.sourceName}</span>
                      {src.sourceUrl && <ExternalLink className="w-2.5 h-2.5 shrink-0" />}
                    </a>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

ResponsePanel.displayName = 'ResponsePanel';


import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Download,
  FileText,
  Forward,
  Inbox,
  Mail,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { gmailApiFetch, type GmailAuthState } from '../../services/gmailAuthService';
import { computeIsolatedDraftHash, createIsolatedDraftId, isValidEmailAddressListStrict } from '../../services/emailDraftEngine';
import type { EmailAttachmentInput, EmailComposePreview, GmailMessageDetail, GmailMessageSummary } from '../../types';
import { FloatingWidgetWindow } from './FloatingWidgetWindow';
import type { WidgetBounds, WidgetWindowState } from './widgetTypes';

export type EmailWorkspaceTab = 'compose' | 'inbox' | 'sent' | 'drafts';

interface FloatingEmailWidgetProps {
  windowState: WidgetWindowState;
  activeTab: EmailWorkspaceTab;
  onChangeTab: (tab: EmailWorkspaceTab) => void;
  sessionId: string;
  gmailState: GmailAuthState;
  onConnectGmail: (includeSend?: boolean) => void;
  emailPreview?: EmailComposePreview | null;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onResetLayout: () => void;
  onUpdateBounds: (bounds: WidgetBounds) => void;
  onEmailSent?: (detail: { to: string; subject: string; messageId?: string | null }) => void;
}

interface DraftSummaryItem {
  id: string;
  messageId?: string;
  subject: string;
  to: string;
  snippet: string;
  bodyText?: string;
}

const MAX_TOTAL_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const FloatingEmailWidget: React.FC<FloatingEmailWidgetProps> = ({
  windowState,
  activeTab,
  onChangeTab,
  sessionId,
  gmailState,
  onConnectGmail,
  emailPreview,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onResetLayout,
  onUpdateBounds,
  onEmailSent,
}) => {
  // Folder state
  const [searchInput, setSearchInput] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [drafts, setDrafts] = useState<DraftSummaryItem[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail & { attachments?: any[] } | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);

  // Composer state (completely isolated by draftId)
  const [draftId, setDraftId] = useState<string>(() => createIsolatedDraftId());
  const [composeMode, setComposeMode] = useState<'compose' | 'reply' | 'reply_all' | 'forward'>('compose');
  const [toField, setToField] = useState('');
  const [ccField, setCcField] = useState('');
  const [bccField, setBccField] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subjectField, setSubjectField] = useState('');
  const [bodyField, setBodyField] = useState('');
  const [attachments, setAttachments] = useState<EmailAttachmentInput[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [inReplyTo, setInReplyTo] = useState<string | null>(null);
  const [confirmationState, setConfirmationState] = useState<'draft' | 'awaiting_confirmation' | 'sending' | 'sent'>('draft');
  const [approvedDraftHash, setApprovedDraftHash] = useState<string | null>(null);
  const [composerStatus, setComposerStatus] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const lastSyncedPreviewSigRef = useRef<string>('');
  const userEditedSinceSyncRef = useRef<boolean>(false);

  // Bidirectional sync from chat emailPreview into composer
  useEffect(() => {
    if (!emailPreview) return;
    const sig = `${emailPreview.draftId || ''}|${emailPreview.draftHash || ''}|${emailPreview.to}|${emailPreview.subject}|${emailPreview.body}`;
    if (sig === lastSyncedPreviewSigRef.current) return;

    // Preserve manual edits if the user is editing a different draft unless the incoming preview is for the same draftId or fresh
    if (userEditedSinceSyncRef.current && emailPreview.draftId && emailPreview.draftId !== draftId && toField.trim()) {
      return;
    }

    lastSyncedPreviewSigRef.current = sig;
    userEditedSinceSyncRef.current = false;
    setDraftId(emailPreview.draftId || createIsolatedDraftId());
    setComposeMode(emailPreview.mode || 'compose');
    setToField(emailPreview.to || '');
    setCcField(emailPreview.cc || '');
    setBccField(emailPreview.bcc || '');
    setShowCcBcc(Boolean(emailPreview.cc || emailPreview.bcc));
    setSubjectField(emailPreview.subject || '');
    setBodyField(emailPreview.body || '');
    setAttachments(Array.isArray(emailPreview.attachments) ? emailPreview.attachments : []);
    setThreadId(emailPreview.threadId || null);
    setInReplyTo(emailPreview.inReplyTo || null);
    setApprovedDraftHash(null);
    setConfirmationState(emailPreview.status === 'sent' ? 'sent' : 'draft');
    if (emailPreview.status === 'sent') {
      setComposerStatus({
        type: 'success',
        text: `Sent${emailPreview.gmailMessageId ? ` (ID: ${emailPreview.gmailMessageId})` : ''}.`,
      });
    } else {
      setComposerStatus(null);
    }
  }, [draftId, emailPreview, toField]);

  const invalidateConfirmationOnEdit = () => {
    userEditedSinceSyncRef.current = true;
    setApprovedDraftHash(null);
    if (confirmationState === 'awaiting_confirmation' || confirmationState === 'sent') {
      setConfirmationState('draft');
    }
    setComposerStatus(null);
  };

  const resetComposer = () => {
    userEditedSinceSyncRef.current = false;
    setDraftId(createIsolatedDraftId());
    setComposeMode('compose');
    setToField('');
    setCcField('');
    setBccField('');
    setShowCcBcc(false);
    setSubjectField('');
    setBodyField('');
    setAttachments([]);
    setThreadId(null);
    setInReplyTo(null);
    setApprovedDraftHash(null);
    setConfirmationState('draft');
    setComposerStatus(null);
  };

  const loadFolder = useCallback(
    async (tab: EmailWorkspaceTab, queryOverride?: string) => {
      if (!gmailState.connected || tab === 'compose') return;
      setLoadingFolder(true);
      setFolderError(null);
      setSelectedMessage(null);
      setConfirmTrashId(null);
      const q = (queryOverride !== undefined ? queryOverride : searchInput).trim();

      try {
        if (tab === 'drafts') {
          const res = await gmailApiFetch('/api/gmail/drafts?maxResults=15');
          const data: any = await res.json().catch(() => ({}));
          if (!res.ok || data?.ok === false) {
            setFolderError(data?.error || 'Could not load Gmail drafts.');
            setDrafts([]);
            return;
          }
          const rawList = Array.isArray(data.drafts) ? data.drafts : [];
          setDrafts(
            rawList.map((d: any) => ({
              id: String(d.id || d.draftId || ''),
              messageId: d.messageId,
              subject: String(d.subject || '(No subject)'),
              to: String(d.to || ''),
              snippet: String(d.snippet || ''),
              bodyText: d.bodyText,
            }))
          );
          return;
        }

        const params = new URLSearchParams({ maxResults: '15' });
        if (tab === 'sent') {
          params.set('label', 'SENT');
        } else if (!q) {
          params.set('label', 'INBOX');
        }
        if (q) {
          params.set('q', tab === 'sent' ? `in:sent ${q}` : q);
        }

        const res = await gmailApiFetch(`/api/gmail/messages?${params.toString()}`);
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || data?.ok === false) {
          setFolderError(data?.error || 'Could not load emails.');
          setMessages([]);
          return;
        }
        setMessages(Array.isArray(data.messages) ? data.messages : []);
      } catch {
        setFolderError('Network error while loading Gmail.');
      } finally {
        setLoadingFolder(false);
      }
    },
    [gmailState.connected, searchInput]
  );

  useEffect(() => {
    if (!windowState.open || windowState.minimized) return;
    if (gmailState.connected && activeTab !== 'compose') {
      void loadFolder(activeTab);
    }
  }, [activeTab, gmailState.connected, loadFolder, windowState.minimized, windowState.open]);

  const openMessageDetail = async (id: string) => {
    setLoadingDetail(true);
    setFolderError(null);
    setConfirmTrashId(null);
    try {
      const res = await gmailApiFetch(`/api/gmail/messages/${encodeURIComponent(id)}`);
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.message) {
        setFolderError(data?.error || 'Failed to read full email.');
        return;
      }
      setSelectedMessage(data.message);
    } catch {
      setFolderError('Network error while reading message.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleMessageLabelAction = async (
    msg: GmailMessageSummary,
    addLabelIds: string[],
    removeLabelIds: string[]
  ) => {
    try {
      const res = await gmailApiFetch(`/api/gmail/messages/${encodeURIComponent(msg.id)}/modify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addLabelIds, removeLabelIds }),
      });
      if (res.ok) {
        void loadFolder(activeTab);
      }
    } catch {
      setFolderError('Could not update message labels.');
    }
  };

  const handleTrashMessage = async (msgId: string) => {
    try {
      const res = await gmailApiFetch(`/api/gmail/messages/${encodeURIComponent(msgId)}/trash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        setFolderError(data?.error || 'Failed to move message to Trash.');
        return;
      }
      setConfirmTrashId(null);
      setSelectedMessage(null);
      void loadFolder(activeTab);
    } catch {
      setFolderError('Network error while moving message to Trash.');
    }
  };

  const handleDownloadAttachment = async (messageId: string, att: { attachmentId: string; filename: string; mimeType: string }) => {
    try {
      const res = await gmailApiFetch(
        `/api/gmail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(att.attachmentId)}`
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.dataBase64) {
        setFolderError(data?.error || 'Could not download attachment.');
        return;
      }
      const b64 = String(data.dataBase64).replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: att.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.filename || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setFolderError('Failed to download attachment.');
    }
  };

  const startReplyOrForward = (
    msg: GmailMessageDetail,
    mode: 'reply' | 'reply_all' | 'forward'
  ) => {
    userEditedSinceSyncRef.current = true;
    setDraftId(createIsolatedDraftId());
    setComposeMode(mode);
    const senderMatch = msg.from.match(/<([^>]+)>/);
    const senderEmail = (senderMatch?.[1] || msg.from || '').trim();
    if (mode === 'reply') {
      setToField(senderEmail);
      setCcField('');
    } else if (mode === 'reply_all') {
      setToField(senderEmail);
      setCcField(msg.cc || '');
      if (msg.cc) setShowCcBcc(true);
    } else {
      setToField('');
      setCcField('');
    }
    const baseSubj = msg.subject || '(No Subject)';
    if (mode === 'forward') {
      setSubjectField(/^fwd:/i.test(baseSubj) ? baseSubj : `Fwd: ${baseSubj}`);
      setBodyField(
        `\n\n---------- Forwarded message ----------\nFrom: ${msg.from}\nDate: ${msg.date}\nSubject: ${msg.subject}\nTo: ${msg.to}\n\n${msg.bodyText || msg.snippet || ''}`
      );
      setThreadId(null);
      setInReplyTo(null);
    } else {
      setSubjectField(/^re:/i.test(baseSubj) ? baseSubj : `Re: ${baseSubj}`);
      setBodyField(`\n\nOn ${msg.date || 'earlier'}, ${msg.from} wrote:\n> ${(msg.bodyText || msg.snippet || '').slice(0, 800)}`);
      setThreadId(msg.threadId || null);
      setInReplyTo(msg.messageIdHeader || null);
    }
    setAttachments([]);
    setApprovedDraftHash(null);
    setConfirmationState('draft');
    setComposerStatus(null);
    onChangeTab('compose');
  };

  const handleAttachFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const currentBytes = attachments.reduce((sum, a) => sum + a.sizeBytes, 0);
    let runningBytes = currentBytes;

    Array.from(files).forEach((file) => {
      if (runningBytes + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        setComposerStatus({
          type: 'error',
          text: `Attachment "${file.name}" exceeds the 5 MB total attachment limit.`,
        });
        return;
      }
      runningBytes += file.size;
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.split(',')[1] || '';
        if (!base64) return;
        invalidateConfirmationOnEdit();
        setAttachments((prev) => [
          ...prev.slice(0, 4),
          {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            dataBase64: base64,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSaveDraft = async () => {
    if (!gmailState.connected) {
      setComposerStatus({ type: 'error', text: 'Connect Gmail first to save drafts.' });
      return;
    }
    setSavingDraft(true);
    setComposerStatus(null);
    try {
      const res = await gmailApiFetch('/api/gmail/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          mode: composeMode,
          to: toField.trim(),
          cc: ccField.trim() || undefined,
          bcc: bccField.trim() || undefined,
          subject: subjectField.trim() || '(No Subject)',
          body: bodyField,
          threadId: threadId || undefined,
          inReplyTo: inReplyTo || undefined,
          attachments,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        setComposerStatus({ type: 'error', text: data?.error || 'Could not save Gmail draft.' });
        return;
      }
      setComposerStatus({ type: 'success', text: 'Saved to your Gmail Drafts.' });
    } catch {
      setComposerStatus({ type: 'error', text: 'Network error while saving draft.' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRequestSendReview = async () => {
    if (!gmailState.connected) {
      setComposerStatus({ type: 'error', text: 'Please connect your Gmail account first.' });
      return;
    }
    if (!gmailState.canSend) {
      setComposerStatus({
        type: 'error',
        text: 'Send permission is required. Click "Enable Send Permission" above to authorize Gmail send access.',
      });
      return;
    }
    const toCheck = isValidEmailAddressListStrict(toField.trim());
    if (!toField.trim() || !toCheck.valid || toCheck.list.length === 0) {
      setComposerStatus({ type: 'error', text: 'Enter at least one valid recipient email address (To).' });
      return;
    }
    if (ccField.trim() && !isValidEmailAddressListStrict(ccField.trim()).valid) {
      setComposerStatus({ type: 'error', text: 'CC contains an invalid email address.' });
      return;
    }
    if (bccField.trim() && !isValidEmailAddressListStrict(bccField.trim()).valid) {
      setComposerStatus({ type: 'error', text: 'BCC contains an invalid email address.' });
      return;
    }

    const hash = await computeIsolatedDraftHash({
      to: toField.trim(),
      cc: ccField.trim() || undefined,
      bcc: bccField.trim() || undefined,
      subject: subjectField.trim() || '(No Subject)',
      body: bodyField,
      attachments,
    });
    setApprovedDraftHash(hash);
    setConfirmationState('awaiting_confirmation');
    setComposerStatus(null);
  };

  const handleConfirmSend = async () => {
    const currentHash = await computeIsolatedDraftHash({
      to: toField.trim(),
      cc: ccField.trim() || undefined,
      bcc: bccField.trim() || undefined,
      subject: subjectField.trim() || '(No Subject)',
      body: bodyField,
      attachments,
    });
    if (!approvedDraftHash || currentHash !== approvedDraftHash) {
      setConfirmationState('draft');
      setApprovedDraftHash(null);
      setComposerStatus({
        type: 'error',
        text: 'Draft changed after review. Please click Send Email to review again before confirming.',
      });
      return;
    }

    setConfirmationState('sending');
    setComposerStatus(null);
    try {
      const res = await gmailApiFetch('/api/gmail/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          sessionId,
          mode: composeMode,
          to: toField.trim(),
          cc: ccField.trim() || undefined,
          bcc: bccField.trim() || undefined,
          subject: subjectField.trim() || '(No Subject)',
          body: bodyField,
          threadId: threadId || undefined,
          inReplyTo: inReplyTo || undefined,
          attachments,
          explicitConfirmed: true,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        setConfirmationState('awaiting_confirmation');
        setComposerStatus({ type: 'error', text: data?.error || 'Gmail delivery failed.' });
        return;
      }
      setConfirmationState('sent');
      const sentMsgId = data?.messageId || null;
      setComposerStatus({
        type: 'success',
        text: `Email delivered to ${toField.trim()}${sentMsgId ? ` (Message ID: ${sentMsgId})` : ''}.`,
      });
      onEmailSent?.({
        to: toField.trim(),
        subject: subjectField.trim() || '(No Subject)',
        messageId: sentMsgId,
      });
    } catch {
      setConfirmationState('awaiting_confirmation');
      setComposerStatus({ type: 'error', text: 'Network failure while sending email.' });
    }
  };

  return (
    <FloatingWidgetWindow
      windowState={windowState}
      headerIcon={<Mail className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0" />}
      headerSubtitle={gmailState.connected ? gmailState.user?.email || 'Connected' : 'Not connected'}
      onFocus={onFocus}
      onClose={onClose}
      onMinimize={onMinimize}
      onToggleMaximize={onToggleMaximize}
      onResetLayout={onResetLayout}
      onUpdateBounds={onUpdateBounds}
    >
      {/* Navigation Tabs & Refresh */}
      <div className="px-3 py-2 border-b border-slate-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-white/[0.02] shrink-0">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'compose', label: 'Compose', icon: PenSquare },
              { id: 'inbox', label: 'Inbox', icon: Inbox },
              { id: 'sent', label: 'Sent', icon: Send },
              { id: 'drafts', label: 'Drafts', icon: FileText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'compose' && gmailState.connected && (
          <div className="flex items-center gap-1.5 flex-1 max-w-xs justify-end">
            <div className="relative flex-1 min-w-[120px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadFolder(activeTab);
                }}
                placeholder="Search mail..."
                className="w-full h-8 pl-7 pr-2 rounded-lg bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadFolder(activeTab)}
              disabled={loadingFolder}
              aria-label="Refresh emails"
              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-white/10 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFolder ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {/* Gmail OAuth Connect / Scope Status Banner */}
      {!gmailState.connected ? (
        <div className="mx-3 mt-3 p-3 rounded-xl border border-sky-500/35 bg-sky-50/80 dark:bg-cyan-950/30 text-xs space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sky-900 dark:text-cyan-100">
              Connect Google Gmail OAuth 2.0 to read, search, draft, and send emails safely.
            </span>
            <button
              type="button"
              onClick={() => onConnectGmail(true)}
              className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-medium transition-colors shrink-0"
            >
              {gmailState.isSigningIn ? 'Signing in...' : 'Connect Gmail'}
            </button>
          </div>
          {gmailState.pendingAuthUrl && (
            <a
              href={gmailState.pendingAuthUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-[11px] font-medium text-sky-700 dark:text-cyan-300 underline"
            >
              Continue Google Sign-In in New Tab
            </a>
          )}
          {gmailState.error && <p className="text-[11px] text-amber-700 dark:text-amber-300">{gmailState.error}</p>}
        </div>
      ) : !gmailState.canSend && activeTab === 'compose' ? (
        <div className="mx-3 mt-3 p-2.5 rounded-xl border border-amber-400/40 bg-amber-50/80 dark:bg-amber-950/30 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-amber-900 dark:text-amber-200">
            Gmail is connected read-only. Grant send permission to deliver emails.
          </span>
          <button
            type="button"
            onClick={() => onConnectGmail(true)}
            className="h-7 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-[11px]"
          >
            Enable Send Permission
          </button>
        </div>
      ) : null}

      {/* Main Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {activeTab === 'compose' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Mode: <strong className="text-slate-700 dark:text-cyan-300 uppercase">{composeMode.replace('_', ' ')}</strong> · Draft{' '}
                <code className="text-[10px]">{draftId.slice(0, 14)}</code>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCcBcc((v) => !v)}
                  className="text-sky-600 dark:text-cyan-300 hover:underline"
                >
                  {showCcBcc ? 'Hide CC/BCC' : 'CC / BCC'}
                </button>
                <button
                  type="button"
                  onClick={resetComposer}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  New Draft
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={toField}
                onChange={(e) => {
                  setToField(e.target.value);
                  invalidateConfirmationOnEdit();
                }}
                placeholder="To (e.g. recipient@gmail.com)"
                aria-label="Recipient email address"
                className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
              />

              {showCcBcc && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={ccField}
                    onChange={(e) => {
                      setCcField(e.target.value);
                      invalidateConfirmationOnEdit();
                    }}
                    placeholder="CC (optional)"
                    aria-label="CC recipients"
                    className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={bccField}
                    onChange={(e) => {
                      setBccField(e.target.value);
                      invalidateConfirmationOnEdit();
                    }}
                    placeholder="BCC (optional)"
                    aria-label="BCC recipients"
                    className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
                  />
                </div>
              )}

              <input
                type="text"
                value={subjectField}
                onChange={(e) => {
                  setSubjectField(e.target.value);
                  invalidateConfirmationOnEdit();
                }}
                placeholder="Subject"
                aria-label="Email subject"
                className="w-full h-9 px-3 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
              />

              <textarea
                value={bodyField}
                onChange={(e) => {
                  setBodyField(e.target.value);
                  invalidateConfirmationOnEdit();
                }}
                rows={7}
                placeholder="Write your email message..."
                aria-label="Email message body"
                className="w-full p-3 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs leading-relaxed resize-y min-h-[140px] focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
              />
            </div>

            {/* Attachments */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-[11px]"
                  >
                    <Paperclip className="w-3 h-3 text-sky-600 dark:text-cyan-400" />
                    <span className="max-w-[140px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        invalidateConfirmationOnEdit();
                        setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                      }}
                      aria-label={`Remove ${att.name}`}
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Confirmation Review Gate */}
            {confirmationState === 'awaiting_confirmation' && (
              <div className="p-3 rounded-xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/40 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-amber-950 dark:text-amber-100">
                      Confirm Sending This Email
                    </div>
                    <p className="text-[11px] text-amber-900 dark:text-amber-200 break-words">
                      <strong>To:</strong> {toField}
                      {ccField ? ` · CC: ${ccField}` : ''}
                      {bccField ? ` · BCC: ${bccField}` : ''}
                    </p>
                    <p className="text-[11px] text-amber-900 dark:text-amber-200 break-words">
                      <strong>Subject:</strong> {subjectField || '(No Subject)'}
                      {attachments.length > 0 ? ` · ${attachments.length} attachment(s)` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmSend()}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Confirm Send Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmationState('draft');
                      setApprovedDraftHash(null);
                    }}
                    className="h-8 px-3 rounded-lg bg-slate-200 dark:bg-white/10 hover:bg-rose-500/20 text-slate-800 dark:text-slate-200 font-medium"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {composerStatus && (
              <div
                className={`px-3 py-2 rounded-xl text-xs border ${
                  composerStatus.type === 'success'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : composerStatus.type === 'error'
                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-cyan-300'
                }`}
              >
                {composerStatus.text}
              </div>
            )}

            {/* Composer Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <input
                  ref={attachInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleAttachFiles(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => attachInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/[0.08] text-xs inline-flex items-center gap-1.5"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  Attach
                </button>
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={() => void handleSaveDraft()}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/[0.08] text-xs disabled:opacity-50"
                >
                  {savingDraft ? 'Saving...' : 'Save Draft'}
                </button>
              </div>

              <button
                type="button"
                disabled={confirmationState === 'sending'}
                onClick={() => void handleRequestSendReview()}
                className="h-8 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {confirmationState === 'sending' ? 'Sending...' : 'Send Email'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {folderError && (
              <div className="p-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                {folderError}
              </div>
            )}

            {activeTab === 'drafts' ? (
              drafts.length === 0 && !loadingFolder ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">No drafts found.</p>
              ) : (
                <div className="space-y-1.5">
                  {drafts.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setDraftId(createIsolatedDraftId());
                        setComposeMode('compose');
                        setToField(d.to);
                        setSubjectField(d.subject);
                        setBodyField(d.bodyText || d.snippet || '');
                        setConfirmationState('draft');
                        setApprovedDraftHash(null);
                        onChangeTab('compose');
                      }}
                      className="w-full text-left p-2.5 rounded-xl border border-slate-200/80 dark:border-white/[0.08] hover:border-sky-400/50 dark:hover:border-cyan-400/40 bg-slate-50/70 dark:bg-white/[0.02] transition-colors space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-medium">
                        <span className="truncate">{d.subject}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">Draft</span>
                      </div>
                      {d.to && <div className="text-[11px] text-slate-500 truncate">To: {d.to}</div>}
                      {d.snippet && <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{d.snippet}</p>}
                    </button>
                  ))}
                </div>
              )
            ) : selectedMessage ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMessage(null)}
                    className="text-xs font-medium text-sky-600 dark:text-cyan-300 hover:underline"
                  >
                    ← Back to {activeTab === 'sent' ? 'Sent' : 'Inbox'}
                  </button>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startReplyOrForward(selectedMessage, 'reply')}
                      className="h-7 px-2 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <Reply className="w-3 h-3" /> Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => startReplyOrForward(selectedMessage, 'reply_all')}
                      className="h-7 px-2 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <ReplyAll className="w-3 h-3" /> All
                    </button>
                    <button
                      type="button"
                      onClick={() => startReplyOrForward(selectedMessage, 'forward')}
                      className="h-7 px-2 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <Forward className="w-3 h-3" /> Forward
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleMessageLabelAction(
                          selectedMessage,
                          [],
                          ['INBOX']
                        ).then(() => setSelectedMessage(null))
                      }
                      title="Archive"
                      aria-label="Archive email"
                      className="h-7 w-7 rounded-lg border border-slate-200 dark:border-white/10 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <Archive className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTrashId(selectedMessage.id)}
                      title="Move to Trash"
                      aria-label="Move email to Trash"
                      className="h-7 w-7 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-300 inline-flex items-center justify-center hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {confirmTrashId === selectedMessage.id && (
                  <div className="p-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs flex items-center justify-between gap-2">
                    <span>Move this email to Trash?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleTrashMessage(selectedMessage.id)}
                        className="h-7 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-medium"
                      >
                        Confirm Trash
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmTrashId(null)}
                        className="h-7 px-2.5 rounded-lg bg-slate-200 dark:bg-white/10 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] space-y-1.5 text-xs">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {selectedMessage.subject || '(No Subject)'}
                  </h3>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                    <div><strong>From:</strong> {selectedMessage.from}</div>
                    <div><strong>To:</strong> {selectedMessage.to}</div>
                    {selectedMessage.date && <div><strong>Date:</strong> {selectedMessage.date}</div>}
                  </div>
                  {Array.isArray(selectedMessage.attachments) && selectedMessage.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedMessage.attachments.map((att: any) => (
                        <button
                          key={att.attachmentId}
                          type="button"
                          onClick={() => void handleDownloadAttachment(selectedMessage.id, att)}
                          className="h-7 px-2.5 rounded-lg border border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-cyan-200 text-[11px] inline-flex items-center gap-1 hover:bg-sky-500/20"
                        >
                          <Download className="w-3 h-3" />
                          <span className="truncate max-w-[140px]">{att.filename}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Strictly plain-text XSS-safe email body rendering (never dangerouslySetInnerHTML) */}
                  <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-800 dark:text-slate-100 pt-2 border-t border-slate-200/70 dark:border-white/[0.06] max-h-[260px] overflow-y-auto">
                    {selectedMessage.bodyText || selectedMessage.snippet || '(Empty message body)'}
                  </pre>
                </div>
              </div>
            ) : loadingFolder || loadingDetail ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">Loading messages...</p>
            ) : messages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                {gmailState.connected ? 'No emails matched this view.' : 'Connect Gmail to browse your inbox and sent mail.'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {messages.map((m) => {
                  const isUnread = m.unread ?? m.isUnread ?? m.labelIds?.includes('UNREAD');
                  const isStarred = m.starred ?? m.isStarred ?? m.labelIds?.includes('STARRED');
                  return (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-xl border border-slate-200/80 dark:border-white/[0.08] hover:border-sky-400/50 dark:hover:border-cyan-400/40 bg-slate-50/70 dark:bg-white/[0.02] transition-colors flex items-start gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void handleMessageLabelAction(
                            m,
                            isStarred ? [] : ['STARRED'],
                            isStarred ? ['STARRED'] : []
                          )
                        }
                        aria-label={isStarred ? 'Unstar email' : 'Star email'}
                        className={`mt-0.5 shrink-0 ${isStarred ? 'text-amber-500' : 'text-slate-400 hover:text-amber-400'}`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-current' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => void openMessageDetail(m.id)}
                        className="flex-1 min-w-0 text-left space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className={`truncate ${isUnread ? 'font-bold text-slate-950 dark:text-white' : 'font-medium'}`}>
                            {activeTab === 'sent' ? `To: ${m.to || '(recipient)'}` : m.from || '(unknown sender)'}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0">{m.date ? m.date.slice(0, 16) : ''}</span>
                        </div>
                        <div className={`text-xs truncate ${isUnread ? 'font-semibold text-sky-800 dark:text-cyan-200' : 'text-slate-700 dark:text-slate-200'}`}>
                          {m.subject || '(No Subject)'}
                        </div>
                        {m.snippet && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{m.snippet}</p>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </FloatingWidgetWindow>
  );
};

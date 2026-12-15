import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Laptop,
  Mail,
  Mic,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { PermissionId, PermissionItemState, PermissionStatusKind } from '../types';
import {
  getDirectoryAccessSnapshot,
  inspectAllPermissions,
  requestAndVerifyMicrophone,
  requestNotificationPermissionFromUser,
  requestPersistentBrowserStorage,
  requestWorkspaceDirectoryAccess,
  reverifySavedDirectoryPermission,
  revokePermissionById,
  saveWebkitDirectoryFallback,
  type DirectoryAccessSnapshot,
} from '../services/permissionManager';

interface PermissionCentrePanelProps {
  onConnectGmail?: (includeSend?: boolean, includeCalendar?: boolean) => void;
  onNotice?: (message: string) => void;
}

function renderStatusBadge(status: PermissionStatusKind, label: string) {
  const styles =
    status === 'granted' || status === 'connected'
      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      : status === 'denied'
      ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
      : 'border-slate-300 dark:border-white/15 bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300';

  return (
    <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium whitespace-nowrap ${styles}`}>
      {label}
    </span>
  );
}

function getPermissionIcon(id: PermissionId) {
  switch (id) {
    case 'notifications':
      return <Bell className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
    case 'microphone':
      return <Mic className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
    case 'directory':
      return <FolderOpen className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
    case 'storage':
      return <HardDrive className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
    case 'gmail':
      return <Mail className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
    case 'companion':
      return <Laptop className="w-4 h-4 text-sky-600 dark:text-cyan-400" />;
  }
}

export const PermissionCentrePanel: React.FC<PermissionCentrePanelProps> = ({
  onConnectGmail,
  onNotice,
}) => {
  const [items, setItems] = useState<PermissionItemState[]>([]);
  const [dirSnapshot, setDirSnapshot] = useState<DirectoryAccessSnapshot | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const [list, snap] = await Promise.all([
      inspectAllPermissions(),
      getDirectoryAccessSnapshot(),
    ]);
    setItems(list);
    setDirSnapshot(snap);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const report = (msg: string) => {
    setFeedback(msg);
    onNotice?.(msg);
  };

  const handleAction = async (id: PermissionId) => {
    setBusyId(id);
    setFeedback(null);
    try {
      if (id === 'notifications') {
        const res = await requestNotificationPermissionFromUser();
        report(res.message);
      } else if (id === 'microphone') {
        const res = await requestAndVerifyMicrophone();
        report(res.message);
      } else if (id === 'directory') {
        if (dirSnapshot?.mode === 'file_system_access' && !dirSnapshot.granted && dirSnapshot.folderName) {
          const rev = await reverifySavedDirectoryPermission();
          report(rev.message);
        } else {
          const res = await requestWorkspaceDirectoryAccess();
          if (res.needsFallbackInput && folderInputRef.current) {
            folderInputRef.current.click();
          } else {
            report(res.message);
          }
        }
      } else if (id === 'storage') {
        const res = await requestPersistentBrowserStorage();
        report(res.message);
      } else if (id === 'gmail') {
        onConnectGmail?.(false, false);
        report('Opening least-privilege Google sign-in...');
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (id: PermissionId) => {
    setBusyId(id);
    try {
      const msg = await revokePermissionById(id);
      report(msg);
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label="Permissions and Access Centre" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
          Permissions & Access Centre
        </h3>
        <button
          type="button"
          onClick={() => void refresh()}
          className="text-[11px] text-sky-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
      </div>

      {feedback && (
        <div className="p-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs text-sky-800 dark:text-cyan-200 flex items-start justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] opacity-75 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Hidden webkitdirectory fallback input (only opened on explicit button click) */}
      <input
        ref={folderInputRef}
        type="file"
        // @ts-expect-error webkitdirectory is supported by Chromium/Firefox/Safari read-only folder picker
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          void saveWebkitDirectoryFallback(files).then((res) => {
            report(res.message);
            void refresh();
          });
          e.target.value = '';
        }}
      />

      <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] divide-y divide-slate-200/80 dark:divide-white/[0.06]">
        {items.map((item) => {
          const isBusy = busyId === item.id;
          return (
            <div key={item.id} className="p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 shrink-0">{getPermissionIcon(item.id)}</div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.purpose}
                    </p>
                  </div>
                </div>
                {renderStatusBadge(item.status, item.statusLabel)}
              </div>

              {item.detail && (
                <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 pl-6 break-all">
                  {item.detail}
                </p>
              )}

              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 pl-6 leading-relaxed">
                {item.limitationNote}
              </p>

              {/* Workspace folder top-level entries preview */}
              {item.id === 'directory' && dirSnapshot?.granted && dirSnapshot.entries.length > 0 && (
                <div className="ml-6 p-2 rounded-lg bg-white dark:bg-black/30 border border-slate-200 dark:border-white/10 max-h-28 overflow-y-auto">
                  <div className="text-[10px] font-mono uppercase text-slate-400 mb-1">
                    {dirSnapshot.folderName} ({dirSnapshot.entries.length} entries)
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    {dirSnapshot.entries.slice(0, 12).map((ent, idx) => (
                      <span key={`${ent.name}-${idx}`} className="truncate">
                        {ent.kind === 'directory' ? '[DIR]' : '[FILE]'} {ent.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="pl-6 flex flex-wrap items-center gap-2 pt-0.5">
                {item.id === 'notifications' && item.status !== 'granted' && item.status !== 'unavailable' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAction('notifications')}
                    className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Enable Notifications
                  </button>
                )}

                {item.id === 'microphone' && item.status !== 'unavailable' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAction('microphone')}
                    className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Mic className="w-3 h-3" />
                    {item.status === 'granted' ? 'Test Microphone' : 'Grant Microphone'}
                  </button>
                )}

                {item.id === 'directory' && (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction('directory')}
                      className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <FolderOpen className="w-3 h-3" />
                      {dirSnapshot?.mode === 'file_system_access' && !dirSnapshot.granted && dirSnapshot.folderName
                        ? 'Re-verify Folder'
                        : dirSnapshot?.granted
                        ? 'Change Folder'
                        : 'Grant Folder Access'}
                    </button>
                    {dirSnapshot?.folderName && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevoke('directory')}
                        className="h-7 px-2.5 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-medium inline-flex items-center gap-1 hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        <XCircle className="w-3 h-3" />
                        Revoke
                      </button>
                    )}
                  </>
                )}

                {item.id === 'storage' && (
                  <>
                    {item.status === 'prompt' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAction('storage')}
                        className="h-7 px-2.5 rounded-lg border border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-cyan-200 text-[11px] font-medium hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        Request Persistent Storage
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRevoke('storage')}
                      className="h-7 px-2.5 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-medium inline-flex items-center gap-1 hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear Local Cache
                    </button>
                  </>
                )}

                {item.id === 'gmail' && (
                  <>
                    {item.status !== 'connected' ? (
                      <button
                        type="button"
                        disabled={isBusy || item.status === 'not_configured'}
                        onClick={() => void handleAction('gmail')}
                        className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-[11px] font-medium disabled:opacity-50"
                      >
                        Connect Read-Only Gmail
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevoke('gmail')}
                        className="h-7 px-2.5 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-medium hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        Disconnect Gmail
                      </button>
                    )}
                  </>
                )}

                {item.id === 'companion' && item.status === 'connected' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRevoke('companion')}
                    className="h-7 px-2.5 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-medium hover:bg-rose-500/10 disabled:opacity-50"
                  >
                    Unpair Companion
                  </button>
                )}

                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                  Revoke guide: {item.revokeInstructions}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

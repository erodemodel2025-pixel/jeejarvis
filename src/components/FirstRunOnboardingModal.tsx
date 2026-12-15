import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, FolderOpen, Mail, Mic, ShieldCheck, X } from 'lucide-react';
import type { PermissionId, PermissionItemState } from '../types';
import {
  inspectAllPermissions,
  requestAndVerifyMicrophone,
  requestNotificationPermissionFromUser,
  requestWorkspaceDirectoryAccess,
  saveWebkitDirectoryFallback,
} from '../services/permissionManager';
import { markFirstRunOnboardingCompleted } from '../intro/displayIntroPreference';

interface FirstRunOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnectGmail: (includeSend?: boolean, includeCalendar?: boolean) => void;
  onNotice?: (message: string) => void;
}

export const FirstRunOnboardingModal: React.FC<FirstRunOnboardingModalProps> = ({
  isOpen,
  onClose,
  onConnectGmail,
  onNotice,
}) => {
  const [items, setItems] = useState<PermissionItemState[]>([]);
  const [busyId, setBusyId] = useState<PermissionId | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const list = await inspectAllPermissions();
    setItems(list);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refresh();
  }, [isOpen, refresh]);

  if (!isOpen) return null;

  const findItem = (id: PermissionId) => items.find((i) => i.id === id);

  const finishSetup = () => {
    markFirstRunOnboardingCompleted();
    onClose();
  };

  const handleGrant = async (id: PermissionId) => {
    setBusyId(id);
    setStatusMessage(null);
    try {
      if (id === 'microphone') {
        const res = await requestAndVerifyMicrophone();
        setStatusMessage(res.message);
        onNotice?.(res.message);
      } else if (id === 'notifications') {
        const res = await requestNotificationPermissionFromUser();
        setStatusMessage(res.message);
        onNotice?.(res.message);
      } else if (id === 'directory') {
        const res = await requestWorkspaceDirectoryAccess();
        if (res.needsFallbackInput && folderInputRef.current) {
          folderInputRef.current.click();
        } else {
          setStatusMessage(res.message);
          onNotice?.(res.message);
        }
      } else if (id === 'gmail') {
        onConnectGmail(false, false);
        setStatusMessage('Opening least-privilege Gmail authorization (read-only by default)...');
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const cards: Array<{
    id: PermissionId;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    buttonLabel: string;
  }> = [
    {
      id: 'microphone',
      title: 'Voice Microphone',
      subtitle: 'Speak questions aloud & trigger hands-free responses when you tap Mic.',
      icon: <Mic className="w-4 h-4 text-cyan-400" />,
      buttonLabel: 'Allow Microphone',
    },
    {
      id: 'notifications',
      title: 'Reminders & Gmail Alerts',
      subtitle: 'Receive study reminders and opt-in unread email notifications.',
      icon: <Bell className="w-4 h-4 text-cyan-400" />,
      buttonLabel: 'Enable Alerts',
    },
    {
      id: 'directory',
      title: 'Selected Folder Access',
      subtitle: 'Explicitly pick a local study/project folder (browser never scans disks silently).',
      icon: <FolderOpen className="w-4 h-4 text-cyan-400" />,
      buttonLabel: 'Choose Folder',
    },
    {
      id: 'gmail',
      title: 'Google Gmail (Read-Only Start)',
      subtitle: 'Connect Google OAuth read-only first; send/calendar permissions are opt-in later.',
      icon: <Mail className="w-4 h-4 text-cyan-400" />,
      buttonLabel: 'Connect Read-Only Gmail',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="JEE JARVIS First-Run Access Setup"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#080d18] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-sky-600 dark:text-cyan-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Welcome to JEE JARVIS
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Optional permissions — nothing is requested unless you click Allow below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={finishSetup}
            aria-label="Skip setup"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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
              setStatusMessage(res.message);
              onNotice?.(res.message);
              void refresh();
            });
            e.target.value = '';
          }}
        />

        <div className="p-4 sm:p-5 space-y-2.5 max-h-[65vh] overflow-y-auto">
          {statusMessage && (
            <div className="p-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs text-sky-800 dark:text-cyan-200">
              {statusMessage}
            </div>
          )}

          {cards.map((card) => {
            const st = findItem(card.id);
            const isGranted = st?.status === 'granted' || st?.status === 'connected';
            const isUnavailable = st?.status === 'unavailable' || st?.status === 'not_configured';
            return (
              <div
                key={card.id}
                className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.02] flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 shrink-0">{card.icon}</div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {card.title}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {card.subtitle}
                    </p>
                  </div>
                </div>

                {isGranted ? (
                  <span className="h-8 px-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1 shrink-0">
                    <Check className="w-3.5 h-3.5" />
                    Ready
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === card.id || isUnavailable}
                    onClick={() => void handleGrant(card.id)}
                    className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs font-medium shrink-0 disabled:opacity-45 whitespace-nowrap"
                  >
                    {busyId === card.id
                      ? 'Checking...'
                      : st?.status === 'not_configured'
                      ? 'Not Configured'
                      : card.buttonLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Manage or revoke anytime in Settings → Permissions Centre.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={finishSetup}
              className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Skip for Now
            </button>
            <button
              type="button"
              onClick={finishSetup}
              className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs font-semibold"
            >
              Finish
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

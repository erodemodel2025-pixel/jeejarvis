import React, { useState } from 'react';
import { RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isTauriRuntime } from '../services/platformBridge';
import { JarvisBrandLogo } from './JarvisBrandLogo';

export const PWAInstallBanner: React.FC<{ isOffline?: boolean }> = ({ isOffline = false }) => {
  const { canInstall: canPromptInstall, isInstalled, promptInstall } = usePWAInstall();
  const isIOSDevice =
    typeof navigator !== 'undefined' &&
    (/iphone|ipad|ipod/i.test(navigator.userAgent || '') ||
      (/macintosh/i.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1));
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      // non-fatal SW registration issue in dev or restricted iframe
    },
  });

  if (isTauriRuntime()) {
    return isOffline ? (
      <div className="fixed bottom-3 right-3 z-50 px-3 py-2 rounded-xl bg-amber-950/90 border border-amber-500/40 text-amber-100 text-xs flex items-center gap-2 shadow-lg">
        <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span>Offline mode active — local queue will sync when reconnected</span>
      </div>
    ) : null;
  }

  return (
    <>
      {needRefresh && (
        <div
          role="status"
          className="fixed bottom-16 sm:bottom-4 right-3 z-50 max-w-xs rounded-xl bg-white/95 dark:bg-[#0b1325]/95 border border-slate-200 dark:border-cyan-500/40 text-slate-900 dark:text-slate-100 p-3 shadow-2xl flex items-center gap-3 backdrop-blur-md"
        >
          <RefreshCw className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0" />
          <div className="flex-1 min-w-0 text-xs">
            <div className="font-medium text-slate-900 dark:text-white">Update ready</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Reload to activate the latest JEE JARVIS build.</div>
          </div>
          <button
            type="button"
            onClick={() => void updateServiceWorker(true)}
            className="px-2.5 py-1.5 rounded-lg bg-sky-600 dark:bg-cyan-500 hover:bg-sky-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 font-semibold text-[11px] shrink-0"
          >
            Update
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Dismiss update notification"
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!needRefresh && !isInstalled && !dismissedInstall && (canPromptInstall || isIOSDevice) && (
        <div className="fixed bottom-16 sm:bottom-4 left-3 z-40 max-w-xs rounded-xl bg-white/95 dark:bg-[#0b1325]/95 border border-slate-200 dark:border-sky-500/35 text-slate-900 dark:text-slate-100 px-3 py-2.5 shadow-xl flex items-center gap-2.5 backdrop-blur-md">
          <JarvisBrandLogo
            alt="JEE JARVIS App Icon"
            className="w-10 h-10 rounded-xl object-contain p-0.5 border border-sky-400/45 dark:border-cyan-400/45 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-white">Install JEE JARVIS App</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isIOSDevice ? 'Add to iPhone/iPad Home Screen' : 'Fast standalone launch & offline shell'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (isIOSDevice) {
                setShowIosGuide(true);
              } else {
                void promptInstall();
              }
            }}
            className="px-2.5 py-1.5 rounded-lg bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-semibold text-[11px] shrink-0 min-h-[34px]"
          >
            Install
          </button>
          <button
            type="button"
            onClick={() => setDismissedInstall(true)}
            aria-label="Dismiss install banner"
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showIosGuide && (
        <div
          onClick={() => setShowIosGuide(false)}
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0b1325] border border-white/15 p-4 text-slate-100 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Install on iOS Safari</h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close iOS install instructions"
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="text-xs text-slate-300 space-y-2 list-decimal pl-4">
              <li className="flex items-center gap-1.5">
                Tap the Safari <Share className="w-3.5 h-3.5 text-sky-400 inline" /> Share button.
              </li>
              <li>Scroll and tap &ldquo;Add to Home Screen&rdquo;.</li>
              <li>Tap &ldquo;Add&rdquo; to launch JEE JARVIS full-screen with synced memory.</li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};

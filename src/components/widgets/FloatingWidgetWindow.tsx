import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, RotateCcw, X } from 'lucide-react';
import { clampWidgetBounds } from './useWidgetManager';
import type { WidgetBounds, WidgetResizeDirection, WidgetWindowState } from './widgetTypes';

interface FloatingWidgetWindowProps {
  windowState: WidgetWindowState;
  headerIcon?: React.ReactNode;
  headerSubtitle?: string;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onResetLayout: () => void;
  onUpdateBounds: (bounds: WidgetBounds) => void;
  children: React.ReactNode;
}

const RESIZE_HANDLES: Array<{ dir: WidgetResizeDirection; className: string }> = [
  { dir: 'n', className: 'top-0 left-3 right-3 h-1.5 cursor-ns-resize' },
  { dir: 's', className: 'bottom-0 left-3 right-3 h-1.5 cursor-ns-resize' },
  { dir: 'w', className: 'top-3 bottom-3 left-0 w-1.5 cursor-ew-resize' },
  { dir: 'e', className: 'top-3 bottom-3 right-0 w-1.5 cursor-ew-resize' },
  { dir: 'nw', className: 'top-0 left-0 w-3 h-3 cursor-nwse-resize' },
  { dir: 'ne', className: 'top-0 right-0 w-3 h-3 cursor-nesw-resize' },
  { dir: 'sw', className: 'bottom-0 left-0 w-3 h-3 cursor-nesw-resize' },
  { dir: 'se', className: 'bottom-0 right-0 w-3 h-3 cursor-nwse-resize' },
];

export const FloatingWidgetWindow: React.FC<FloatingWidgetWindowProps> = ({
  windowState,
  headerIcon,
  headerSubtitle,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onResetLayout,
  onUpdateBounds,
  children,
}) => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const windowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!windowState.open || windowState.minimized) return null;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || windowState.maximized) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, a')) return;
    e.preventDefault();
    onFocus();

    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...windowState.bounds };

    const onMove = (ev: PointerEvent) => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      onUpdateBounds(
        clampWidgetBounds(
          {
            ...origin,
            x: origin.x + (ev.clientX - startX),
            y: origin.y + (ev.clientY - startY),
          },
          vw,
          vh
        )
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (dir: WidgetResizeDirection) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || windowState.maximized) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();

    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...windowState.bounds };
    const minSize = 340;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;

      let { x, y, width, height } = origin;
      if (dir.includes('e')) {
        width = Math.max(minSize, origin.width + dx);
      }
      if (dir.includes('s')) {
        height = Math.max(minSize, origin.height + dy);
      }
      if (dir.includes('w')) {
        const nextW = Math.max(minSize, origin.width - dx);
        x = origin.x + (origin.width - nextW);
        width = nextW;
      }
      if (dir.includes('n')) {
        const nextH = Math.max(minSize, origin.height - dy);
        y = origin.y + (origin.height - nextH);
        height = nextH;
      }

      onUpdateBounds(clampWidgetBounds({ x, y, width, height }, vw, vh));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const containerStyle: React.CSSProperties | undefined = isMobile
    ? { zIndex: windowState.zIndex }
    : windowState.maximized
    ? {
        position: 'fixed',
        top: 16,
        left: 16,
        right: 16,
        bottom: 16,
        zIndex: windowState.zIndex,
      }
    : {
        position: 'fixed',
        left: windowState.bounds.x,
        top: windowState.bounds.y,
        width: windowState.bounds.width,
        height: windowState.bounds.height,
        zIndex: windowState.zIndex,
      };

  return (
    <section
      ref={windowRef}
      role="dialog"
      aria-label={windowState.title}
      tabIndex={-1}
      onPointerDown={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      style={containerStyle}
      className={`${
        isMobile
          ? 'fixed inset-x-2 bottom-2 top-16'
          : ''
      } flex flex-col rounded-2xl border border-slate-200/90 dark:border-cyan-400/25 bg-white/96 dark:bg-[#080e1c]/95 backdrop-blur-xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100`}
    >
      {/* Draggable Title Bar */}
      <div
        onPointerDown={startDrag}
        onDoubleClick={() => {
          if (!isMobile) onToggleMaximize();
        }}
        className={`px-3.5 py-2.5 border-b border-slate-200/80 dark:border-white/[0.08] bg-slate-50/90 dark:bg-white/[0.03] flex items-center justify-between gap-2 select-none shrink-0 ${
          !isMobile && !windowState.maximized ? 'cursor-move' : ''
        }`}
      >
        <div className="min-w-0 flex items-center gap-2">
          {headerIcon}
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold tracking-wide truncate text-slate-900 dark:text-white">
              {windowState.title}
            </h2>
            {headerSubtitle && (
              <p className="text-[10.5px] font-mono text-slate-500 dark:text-cyan-300/80 truncate">
                {headerSubtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onMinimize}
            title="Minimize"
            aria-label="Minimize widget"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          {!isMobile && (
            <>
              <button
                type="button"
                onClick={onToggleMaximize}
                title={windowState.maximized ? 'Restore size' : 'Maximize'}
                aria-label={windowState.maximized ? 'Restore widget size' : 'Maximize widget'}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors"
              >
                {windowState.maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onResetLayout}
                title="Reset window layout"
                aria-label="Reset widget layout"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close widget"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-300 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Widget Content */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>

      {/* 8-Direction Edge & Corner Resize Handles (Desktop, unmaximized) */}
      {!isMobile &&
        !windowState.maximized &&
        RESIZE_HANDLES.map((h) => (
          <div
            key={h.dir}
            onPointerDown={startResize(h.dir)}
            className={`absolute ${h.className} z-20`}
            aria-hidden="true"
          />
        ))}
    </section>
  );
};

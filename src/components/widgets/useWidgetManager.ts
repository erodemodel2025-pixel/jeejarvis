import { useCallback, useEffect, useState } from 'react';
import type { EmailWorkspaceWindowAction } from '../../services/gmailNlu';
import type { WidgetBounds, WidgetDefinition, WidgetWindowState } from './widgetTypes';

const STORAGE_KEY = 'jeejarvis_widget_layouts_v1';
const MIN_WIDTH = 340;
const MIN_HEIGHT = 340;

function getViewportSize(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1280, h: 800 };
  return { w: window.innerWidth || 1280, h: window.innerHeight || 800 };
}

export function clampWidgetBounds(bounds: WidgetBounds, vw: number, vh: number): WidgetBounds {
  const maxW = Math.max(280, vw - 24);
  const maxH = Math.max(280, vh - 24);
  const minW = Math.min(MIN_WIDTH, maxW);
  const minH = Math.min(MIN_HEIGHT, maxH);
  const width = Math.max(minW, Math.min(maxW, Math.round(bounds.width)));
  const height = Math.max(minH, Math.min(maxH, Math.round(bounds.height)));
  const x = Math.max(12, Math.min(Math.max(12, vw - width - 12), Math.round(bounds.x)));
  const y = Math.max(12, Math.min(Math.max(12, vh - height - 12), Math.round(bounds.y)));
  return { x, y, width, height };
}

function loadSavedLayouts(): Record<string, Partial<WidgetWindowState>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function useWidgetManager(definitions: WidgetDefinition[]) {
  const [widgets, setWidgets] = useState<Record<string, WidgetWindowState>>(() => {
    const { w, h } = getViewportSize();
    const saved = loadSavedLayouts();
    const initial: Record<string, WidgetWindowState> = {};
    definitions.forEach((def, idx) => {
      const defBounds = clampWidgetBounds(def.defaultBounds(w, h), w, h);
      const savedEntry = saved[def.id];
      const restoredBounds = savedEntry?.bounds
        ? clampWidgetBounds(savedEntry.bounds, w, h)
        : defBounds;
      initial[def.id] = {
        id: def.id,
        title: def.title,
        open: false,
        minimized: false,
        maximized: Boolean(savedEntry?.maximized),
        zIndex: 50 + idx,
        bounds: restoredBounds,
      };
    });
    return initial;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const serializable: Record<string, { bounds: WidgetBounds; maximized: boolean }> = {};
      for (const [id, st] of Object.entries(widgets)) {
        serializable[id] = { bounds: st.bounds, maximized: st.maximized };
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // ignore storage quota errors
    }
  }, [widgets]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const { w, h } = getViewportSize();
      setWidgets((prev) => {
        const next: Record<string, WidgetWindowState> = {};
        for (const [id, st] of Object.entries(prev)) {
          next[id] = { ...st, bounds: clampWidgetBounds(st.bounds, w, h) };
        }
        return next;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const nextTopZ = (state: Record<string, WidgetWindowState>): number => {
    let maxZ = 50;
    for (const w of Object.values(state)) {
      if (w.zIndex > maxZ) maxZ = w.zIndex;
    }
    return maxZ + 1;
  };

  const focusWidget = useCallback((id: string) => {
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: { ...cur, zIndex: nextTopZ(prev) },
      };
    });
  }, []);

  const openWidget = useCallback((id: string) => {
    const { w, h } = getViewportSize();
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: {
          ...cur,
          open: true,
          minimized: false,
          zIndex: nextTopZ(prev),
          bounds: clampWidgetBounds(cur.bounds, w, h),
        },
      };
    });
  }, []);

  const closeWidget = useCallback((id: string) => {
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: { ...cur, open: false, minimized: false },
      };
    });
  }, []);

  const minimizeWidget = useCallback((id: string) => {
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: { ...cur, open: true, minimized: true },
      };
    });
  }, []);

  const restoreWidget = useCallback((id: string) => {
    const { w, h } = getViewportSize();
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: {
          ...cur,
          open: true,
          minimized: false,
          maximized: false,
          bounds: clampWidgetBounds(cur.prevBounds || cur.bounds, w, h),
          zIndex: nextTopZ(prev),
        },
      };
    });
  }, []);

  const toggleMaximizeWidget = useCallback((id: string) => {
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      const enteringMax = !cur.maximized;
      return {
        ...prev,
        [id]: {
          ...cur,
          open: true,
          minimized: false,
          maximized: enteringMax,
          prevBounds: enteringMax ? cur.bounds : cur.prevBounds,
          zIndex: nextTopZ(prev),
        },
      };
    });
  }, []);

  const resetWidget = useCallback(
    (id: string) => {
      const def = definitions.find((d) => d.id === id);
      if (!def) return;
      const { w, h } = getViewportSize();
      const bounds = clampWidgetBounds(def.defaultBounds(w, h), w, h);
      setWidgets((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        return {
          ...prev,
          [id]: {
            ...cur,
            maximized: false,
            minimized: false,
            bounds,
            zIndex: nextTopZ(prev),
          },
        };
      });
    },
    [definitions]
  );

  const updateWidgetBounds = useCallback((id: string, nextBounds: WidgetBounds) => {
    const { w, h } = getViewportSize();
    setWidgets((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return {
        ...prev,
        [id]: {
          ...cur,
          maximized: false,
          bounds: clampWidgetBounds(nextBounds, w, h),
        },
      };
    });
  }, []);

  const applyWorkspaceCommand = useCallback(
    (id: string, action: EmailWorkspaceWindowAction): string => {
      const { w, h } = getViewportSize();
      if (action.type === 'open') {
        openWidget(id);
        return 'Opened email workspace.';
      }
      if (action.type === 'close') {
        closeWidget(id);
        return 'Closed email workspace.';
      }
      if (action.type === 'minimize') {
        minimizeWidget(id);
        return 'Minimized email workspace to dock.';
      }
      if (action.type === 'maximize') {
        setWidgets((prev) => {
          const cur = prev[id];
          if (!cur) return prev;
          return {
            ...prev,
            [id]: {
              ...cur,
              open: true,
              minimized: false,
              maximized: true,
              prevBounds: cur.bounds,
              zIndex: nextTopZ(prev),
            },
          };
        });
        return 'Maximized email workspace.';
      }
      if (action.type === 'restore') {
        restoreWidget(id);
        return 'Restored email workspace.';
      }
      if (action.type === 'reset_layout') {
        resetWidget(id);
        return 'Reset email workspace layout.';
      }
      setWidgets((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        let nextBounds = { ...cur.bounds };
        if (action.type === 'dock_left') {
          nextBounds = { x: 16, y: 64, width: Math.min(540, Math.round(w * 0.48)), height: h - 96 };
        } else if (action.type === 'dock_right') {
          const targetW = Math.min(540, Math.round(w * 0.48));
          nextBounds = { x: Math.max(16, w - targetW - 16), y: 64, width: targetW, height: h - 96 };
        } else if (action.type === 'smaller') {
          nextBounds = {
            ...nextBounds,
            width: Math.round(nextBounds.width * 0.85),
            height: Math.round(nextBounds.height * 0.85),
          };
        } else if (action.type === 'larger') {
          nextBounds = {
            ...nextBounds,
            width: Math.round(nextBounds.width * 1.18),
            height: Math.round(nextBounds.height * 1.15),
          };
        }
        return {
          ...prev,
          [id]: {
            ...cur,
            open: true,
            minimized: false,
            maximized: false,
            bounds: clampWidgetBounds(nextBounds, w, h),
            zIndex: nextTopZ(prev),
          },
        };
      });
      return 'Updated email workspace layout.';
    },
    [closeWidget, minimizeWidget, openWidget, resetWidget, restoreWidget]
  );

  return {
    widgets,
    openWidget,
    closeWidget,
    minimizeWidget,
    restoreWidget,
    toggleMaximizeWidget,
    focusWidget,
    resetWidget,
    updateWidgetBounds,
    applyWorkspaceCommand,
  };
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  Clock,
  Download,
  ExternalLink,
  Hand,
  Image as ImageIcon,
  OctagonX,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getScopedAuthHeaders } from '../../services/gmailAuthService';
import type {
  HandCalibrationConfig,
  HandTrackingFrame,
} from '../../services/handTrackingService';
import type {
  CalendarEventRecord,
  GeneratedImageRecord,
  PendingConfirmationRecord,
} from '../../types';

// ============================================================
// 1. GOOGLE CALENDAR WIDGET BODY
// ============================================================

export const CalendarWidgetBody: React.FC<{
  gmailConnected: boolean;
  canReadCalendar: boolean;
  canWriteCalendar: boolean;
  onConnectCalendar: () => void;
}> = ({ gmailConnected, canReadCalendar, canWriteCalendar, onConnectCalendar }) => {
  const [events, setEvents] = useState<CalendarEventRecord[]>([]);
  const [todaySummary, setTodaySummary] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [needsScope, setNeedsScope] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmationRecord | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  // Create Event Form
  const [showCreate, setShowCreate] = useState<boolean>(false);
  const [newSummary, setNewSummary] = useState<string>('');
  const [newDate, setNewDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [newStartTime, setNewStartTime] = useState<string>('17:00');
  const [newEndTime, setNewEndTime] = useState<string>('18:00');
  const [newLocation, setNewLocation] = useState<string>('');

  // Availability Check
  const [availResult, setAvailResult] = useState<string | null>(null);
  const [checkingAvail, setCheckingAvail] = useState<boolean>(false);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNeedsScope(false);
    try {
      const tzOffset = -new Date().getTimezoneOffset();
      const [todayRes, eventsRes] = await Promise.all([
        fetch(`/api/calendar/today?tzOffset=${tzOffset}`, {
          credentials: 'include',
          headers: getScopedAuthHeaders(),
        }),
        fetch('/api/calendar/events?maxResults=12', {
          credentials: 'include',
          headers: getScopedAuthHeaders(),
        }),
      ]);

      const todayJson: any = await todayRes.json().catch(() => ({}));
      const eventsJson: any = await eventsRes.json().catch(() => ({}));

      if (todayRes.status === 401 || eventsRes.status === 401 || todayJson?.needsCalendarScope || eventsJson?.needsCalendarScope) {
        setNeedsScope(true);
        setError(todayJson?.error || eventsJson?.error || 'Google Calendar permission is required.');
        setEvents([]);
        return;
      }

      if (!eventsRes.ok && eventsJson?.error) {
        setError(eventsJson.error);
      } else {
        setEvents(Array.isArray(eventsJson?.events) ? eventsJson.events : []);
      }
      if (todayRes.ok && todayJson?.summaryText) {
        setTodaySummary(todayJson.summaryText);
      }
    } catch {
      setError('Unable to reach Google Calendar service right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (gmailConnected && canReadCalendar) {
      void loadCalendar();
    }
  }, [gmailConnected, canReadCalendar, loadCalendar]);

  const handleCheckAvailability = async () => {
    setCheckingAvail(true);
    setAvailResult(null);
    try {
      const startIso = new Date(`${newDate}T${newStartTime}:00`).toISOString();
      const endIso = new Date(`${newDate}T${newEndTime}:00`).toISOString();
      const res = await fetch('/api/calendar/availability', {
        method: 'POST',
        credentials: 'include',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ timeMin: startIso, timeMax: endIso }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAvailResult(data?.error || 'Could not check availability.');
      } else if (data.free) {
        setAvailResult(`Free between ${newStartTime} and ${newEndTime} on ${newDate}.`);
      } else {
        const count = Array.isArray(data.busy) ? data.busy.length : 1;
        setAvailResult(`Busy (${count} conflict${count === 1 ? '' : 's'} found in that window).`);
      }
    } catch {
      setAvailResult('Availability check failed.');
    } finally {
      setCheckingAvail(false);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSummary.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const startIso = new Date(`${newDate}T${newStartTime}:00`).toISOString();
      const endIso = new Date(`${newDate}T${newEndTime}:00`).toISOString();
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const res = await fetch('/api/calendar/events', {
        method: 'POST',
        credentials: 'include',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          summary: newSummary.trim(),
          location: newLocation.trim() || undefined,
          startIso,
          endIso,
          timeZone,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (data?.pendingConfirmation) {
        setPendingConfirm(data.pendingConfirmation);
        return;
      }
      if (!res.ok || !data.ok) {
        setError(data?.error || 'Could not create calendar event.');
        return;
      }
      setNewSummary('');
      setNewLocation('');
      setShowCreate(false);
      setNotice('Event created.');
      await loadCalendar();
    } catch {
      setError('Failed to submit calendar event.');
    }
  };

  const handleResolveConfirm = async (decision: 'approve' | 'reject') => {
    if (!pendingConfirm) return;
    try {
      const res = await fetch(`/api/confirmations/${encodeURIComponent(pendingConfirm.token)}/resolve`, {
        method: 'POST',
        credentials: 'include',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ decision, sessionId: pendingConfirm.sessionId || 'default' }),
      });
      const data: any = await res.json().catch(() => ({}));
      setPendingConfirm(null);
      if (decision === 'approve') {
        setNewSummary('');
        setNewLocation('');
        setShowCreate(false);
        setNotice(data?.reply || 'Calendar updated.');
        await loadCalendar();
      } else {
        setNotice('Calendar change cancelled.');
      }
    } catch {
      setPendingConfirm(null);
      setError('Failed to resolve confirmation.');
    }
  };

  const handleCancelEvent = async (eventId: string) => {
    try {
      const res = await fetch(`/api/calendar/events/${encodeURIComponent(eventId)}?confirmed=true`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ explicitConfirmed: true }),
      });
      const data: any = await res.json().catch(() => ({}));
      setConfirmCancelId(null);
      if (!res.ok || data?.ok === false) {
        setError(data?.error || 'Could not cancel event.');
        return;
      }
      setNotice('Event removed from Google Calendar.');
      await loadCalendar();
    } catch {
      setConfirmCancelId(null);
      setError('Failed to cancel event.');
    }
  };

  if (!gmailConnected || !canReadCalendar || needsScope) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-5 text-center text-xs space-y-3">
        <Calendar className="w-8 h-8 text-sky-500/80" />
        <div className="space-y-1 max-w-xs">
          <div className="font-semibold text-slate-900 dark:text-white">Google Calendar Not Connected</div>
          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
            {error || 'Connect your Google account with Calendar permission to view today’s agenda, check availability, and manage events.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onConnectCalendar}
          className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
        >
          Connect Google Calendar
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadCalendar()}
            disabled={loading}
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 text-[11px]"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canWriteCalendar && (
            <button
              type="button"
              onClick={() => setShowCreate((p) => !p)}
              className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center gap-1 text-[11px] font-medium"
            >
              <Plus className="w-3 h-3" />
              New Event
            </button>
          )}
        </div>
        {!canWriteCalendar && (
          <button
            type="button"
            onClick={onConnectCalendar}
            className="text-[11px] text-sky-600 dark:text-cyan-300 hover:underline"
          >
            Enable Write Scope
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {pendingConfirm && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-amber-900 dark:text-amber-100">{pendingConfirm.title}</div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200">{pendingConfirm.description}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleResolveConfirm('approve')}
              className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            >
              Confirm & Create
            </button>
            <button
              type="button"
              onClick={() => void handleResolveConfirm('reject')}
              className="px-3 py-1 rounded-md bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={(e) => void handleCreateEvent(e)} className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] p-3 space-y-2">
          <input
            type="text"
            value={newSummary}
            onChange={(e) => setNewSummary(e.target.value)}
            placeholder="Event title (e.g. Physics Doubt Session)"
            required
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
          />
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-[11px]"
            />
            <input
              type="time"
              value={newStartTime}
              onChange={(e) => setNewStartTime(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-[11px]"
            />
            <input
              type="time"
              value={newEndTime}
              onChange={(e) => setNewEndTime(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-[11px]"
            />
          </div>
          <input
            type="text"
            value={newLocation}
            onChange={(e) => setNewLocation(e.target.value)}
            placeholder="Location or Meet link (optional)"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={checkingAvail}
              onClick={() => void handleCheckAvailability()}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
            >
              {checkingAvail ? 'Checking...' : 'Check Free/Busy'}
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              Schedule
            </button>
          </div>
          {availResult && (
            <div className="text-[11px] text-sky-700 dark:text-cyan-300">{availResult}</div>
          )}
        </form>
      )}

      {todaySummary && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-2.5 whitespace-pre-wrap text-[11.5px] text-slate-700 dark:text-slate-200">
          {todaySummary}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
          Upcoming Events ({events.length})
        </div>
        {events.length === 0 ? (
          <p className="text-slate-400 text-center py-4">No upcoming events found.</p>
        ) : (
          events.map((ev) => {
            const isAllDay = Boolean(ev.allDay ?? ev.isAllDay);
            const startLabel = isAllDay
              ? 'All Day'
              : new Date(ev.start).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            return (
              <div
                key={ev.id}
                className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.025] p-2.5 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{ev.summary}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{startLabel}</span>
                      {ev.location ? <span className="truncate">· {ev.location}</span> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open in Google Calendar"
                        className="p-1 text-slate-400 hover:text-sky-500"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {canWriteCalendar && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(confirmCancelId === ev.id ? null : ev.id)}
                        aria-label="Cancel event"
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {confirmCancelId === ev.id && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-white/10 text-[11px]">
                    <span className="text-rose-600 dark:text-rose-300">Cancel this event?</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCancelEvent(ev.id)}
                        className="px-2 py-0.5 rounded bg-rose-600 text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-white/15"
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================
// 2. IMAGE GENERATION STUDIO WIDGET BODY
// ============================================================

export const ImageStudioWidgetBody: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const [prompt, setPrompt] = useState<string>('');
  const [quality, setQuality] = useState<'standard' | 'high' | '4k'>('standard');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:2'>('1:1');
  const [generating, setGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<{
    dataUrl: string;
    modelId: string;
    prompt: string;
  } | null>(null);
  const [history, setHistory] = useState<GeneratedImageRecord[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/image-generation/history?limit=12', {
        headers: getScopedAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.images)) setHistory(data.images);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runGenerate = async (targetPrompt: string) => {
    const clean = targetPrompt.trim();
    if (!clean) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/image-generation', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          prompt: clean,
          quality,
          aspectRatio,
          sessionId,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.imageDataUrl) {
        setError(data?.error || `Image generation failed (${res.status}).`);
        return;
      }
      setActiveImage({
        dataUrl: data.imageDataUrl,
        modelId: data.modelId || 'gemini-3.1-flash-lite-image',
        prompt: clean,
      });
      await loadHistory();
    } catch {
      setError('Image generation service unreachable right now.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await fetch(`/api/image-generation/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getScopedAuthHeaders(),
      });
      setHistory((prev) => prev.filter((item) => item.id !== id));
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runGenerate(prompt);
        }}
        className="space-y-2"
      >
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe an illustration, diagram, UI concept, or artwork..."
          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
        />
        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={quality}
            onChange={(e) => setQuality(e.target.value as 'standard' | 'high' | '4k')}
            aria-label="Image quality"
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324]"
          >
            <option value="standard">Standard (Flash Lite Image)</option>
            <option value="high">High 2K (Nano Banana 3)</option>
            <option value="4k">Ultra 4K (Nano Banana 3)</option>
          </select>
          <select
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as any)}
            aria-label="Aspect ratio"
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324]"
          >
            <option value="1:1">1:1 Square</option>
            <option value="16:9">16:9 Widescreen</option>
            <option value="9:16">9:16 Portrait</option>
            <option value="4:3">4:3 Classic</option>
            <option value="3:2">3:2 Photo</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={generating || !prompt.trim()}
          className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{generating ? 'Generating...' : 'Generate Image'}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200 leading-relaxed">
          {error}
        </div>
      )}

      {activeImage && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/30 p-2.5 space-y-2">
          <img
            src={activeImage.dataUrl}
            alt={activeImage.prompt}
            className="w-full rounded-lg border border-slate-200/70 dark:border-white/10 object-contain max-h-64 bg-black/20"
          />
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono text-slate-500 truncate">{activeImage.modelId}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={generating}
                onClick={() => void runGenerate(activeImage.prompt)}
                className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
              <a
                href={activeImage.dataUrl}
                download={`jarvis-image-${Date.now()}.png`}
                className="px-2 py-1 rounded bg-sky-600 text-white inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                PNG
              </a>
            </div>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
            Generated History ({history.length})
          </div>
          <div className="grid grid-cols-2 gap-2">
            {history.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.02] p-1.5 space-y-1"
              >
                {item.imageDataUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveImage({
                        dataUrl: item.imageDataUrl!,
                        modelId: item.modelId,
                        prompt: item.prompt,
                      })
                    }
                    className="w-full block"
                  >
                    <img
                      src={item.imageDataUrl}
                      alt={item.prompt}
                      className="w-full h-24 object-cover rounded"
                    />
                  </button>
                ) : (
                  <div className="w-full h-24 rounded bg-slate-200/50 dark:bg-white/5 flex items-center justify-center">
                    <ImageIcon className="w-5 h-5 text-slate-400" />
                  </div>
                )}
                <div className="flex items-center justify-between gap-1 text-[10.5px]">
                  <span className="truncate text-slate-600 dark:text-slate-300">{item.prompt}</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteHistory(item.id)}
                    aria-label="Delete image"
                    className="text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 3. WEBCAM HAND & GESTURE CONTROL WIDGET BODY
// ============================================================

export const HandControlWidgetBody: React.FC<{
  trackingState: HandTrackingFrame;
  calibration: HandCalibrationConfig;
  onUpdateCalibration: (patch: Partial<HandCalibrationConfig>) => void;
  onStart: () => Promise<void>;
  onStop: () => void;
  onBindPreviewCanvas: (canvas: HTMLCanvasElement | null) => void;
}> = ({ trackingState, calibration, onUpdateCalibration, onStart, onStop, onBindPreviewCanvas }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onBindPreviewCanvas(canvasRef.current);
    return () => onBindPreviewCanvas(null);
  }, [onBindPreviewCanvas]);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {!trackingState.active ? (
            <button
              type="button"
              disabled={trackingState.initializing}
              onClick={() => void onStart()}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{trackingState.initializing ? 'Starting...' : 'Start Camera'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStop}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium inline-flex items-center gap-1.5"
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span>Kill Camera (Esc)</span>
            </button>
          )}
        </div>
        <span className="font-mono text-[10.5px] text-slate-500 dark:text-cyan-300">
          {trackingState.active ? `${trackingState.fps} FPS · ${trackingState.handsDetected} hand(s)` : 'CAMERA OFF'}
        </span>
      </div>

      {trackingState.error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-700 dark:text-rose-200">
          {trackingState.error}
        </div>
      )}

      <div className="relative rounded-xl overflow-hidden border border-slate-200/80 dark:border-white/10 bg-slate-950 aspect-video flex items-center justify-center">
        <canvas ref={canvasRef} width={360} height={202} className="w-full h-full object-cover" />
        {!trackingState.active && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 space-y-1 pointer-events-none">
            <Hand className="w-7 h-7 text-cyan-400/60" />
            <span className="text-[11px]">Webcam stays off until you press Start Camera</span>
          </div>
        )}
        {trackingState.active && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-[10.5px] font-mono text-cyan-300">
            Gesture: {trackingState.gesture.replace('_', ' ').toUpperCase()}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3 space-y-2.5">
        <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Calibration</div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px]">
            <span>Pinch Sensitivity</span>
            <span className="font-mono">{calibration.pinchThreshold.toFixed(3)}</span>
          </div>
          <input
            type="range"
            min="0.03"
            max="0.11"
            step="0.005"
            value={calibration.pinchThreshold}
            onChange={(e) => onUpdateCalibration({ pinchThreshold: Number(e.target.value) })}
            className="w-full accent-sky-500"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px]">
            <span>Cursor Smoothing</span>
            <span className="font-mono">{calibration.smoothing.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min="0.15"
            max="0.85"
            step="0.05"
            value={calibration.smoothing}
            onChange={(e) => onUpdateCalibration({ smoothing: Number(e.target.value) })}
            className="w-full accent-sky-500"
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={calibration.mirrorX}
              onChange={(e) => onUpdateCalibration({ mirrorX: e.target.checked })}
            />
            <span>Mirror Camera</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={calibration.showSkeleton}
              onChange={(e) => onUpdateCalibration({ showSkeleton: e.target.checked })}
            />
            <span>Show Skeleton</span>
          </label>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200/70 dark:border-white/[0.07] p-2.5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
        <div className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-emerald-500" />
          Gesture Guide
        </div>
        <p>• Index finger: Move virtual HUD cursor</p>
        <p>• Thumb + Index pinch: Click hovered control</p>
        <p>• Open palm hold: Toggle speech mute / pause</p>
        <p>• Two-hand spread: Scroll active container</p>
        <p>• Press <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-white/10 font-mono text-[10px]">Esc</kbd>: Instant emergency camera kill</p>
      </div>
    </div>
  );
};

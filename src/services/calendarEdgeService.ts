/**
 * J.A.R.V.I.S. — Official Google Calendar v3 REST Client (Node + Cloudflare Worker Edge)
 *
 * Strictly zero simulated events: all reads/writes call the official
 * `https://www.googleapis.com/calendar/v3` endpoints using the user's OAuth 2.0 token.
 */

import type { CalendarEventRecord } from '../types';

export const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly' as const;
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events' as const;

export function hasCalendarReadScope(scopes?: string[]): boolean {
  if (!Array.isArray(scopes)) return false;
  return (
    scopes.includes(CALENDAR_READONLY_SCOPE) ||
    scopes.includes(CALENDAR_EVENTS_SCOPE) ||
    scopes.includes('https://www.googleapis.com/auth/calendar')
  );
}

export function hasCalendarWriteScope(scopes?: string[]): boolean {
  if (!Array.isArray(scopes)) return false;
  return (
    scopes.includes(CALENDAR_EVENTS_SCOPE) ||
    scopes.includes('https://www.googleapis.com/auth/calendar')
  );
}

function mapGoogleCalendarItem(item: any): CalendarEventRecord {
  const startRaw = item?.start?.dateTime || item?.start?.date || new Date().toISOString();
  const endRaw = item?.end?.dateTime || item?.end?.date || startRaw;
  const isAllDay = Boolean(item?.start?.date && !item?.start?.dateTime);
  const attendees = Array.isArray(item?.attendees)
    ? item.attendees.map((a: any) => String(a?.email || '')).filter(Boolean)
    : [];

  return {
    id: String(item?.id || ''),
    summary: String(item?.summary || '(Untitled event)'),
    description: typeof item?.description === 'string' ? item.description : null,
    location: typeof item?.location === 'string' ? item.location : null,
    start: String(startRaw),
    end: String(endRaw),
    allDay: isAllDay,
    isAllDay,
    htmlLink: typeof item?.htmlLink === 'string' ? item.htmlLink : null,
    status: typeof item?.status === 'string' ? item.status : undefined,
    attendees,
  };
}

async function parseGoogleCalError(res: Response): Promise<string> {
  try {
    const json: any = await res.json();
    const msg = json?.error?.message || json?.error_description;
    if (msg) return String(msg).slice(0, 220);
  } catch {
    // ignore parse failure
  }
  return `Google Calendar API returned HTTP ${res.status}`;
}

export async function listEdgeCalendarEvents(
  accessToken: string,
  opts: {
    timeMin?: string;
    timeMax?: string;
    maxResults?: number;
    q?: string;
    calendarId?: string;
  } = {}
): Promise<{ ok: boolean; status: number; events: CalendarEventRecord[]; error?: string }> {
  const calId = encodeURIComponent(opts.calendarId || 'primary');
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(Math.max(1, Math.min(40, opts.maxResults || 15))),
    timeMin: opts.timeMin || new Date().toISOString(),
  });
  if (opts.timeMax) params.set('timeMax', opts.timeMax);
  if (opts.q && opts.q.trim()) params.set('q', opts.q.trim());

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) {
      return { ok: false, status: res.status, events: [], error: await parseGoogleCalError(res) };
    }
    const json: any = await res.json();
    const items: any[] = Array.isArray(json?.items) ? json.items : [];
    return {
      ok: true,
      status: 200,
      events: items.map(mapGoogleCalendarItem),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      events: [],
      error: err?.message || 'Unable to reach Google Calendar API.',
    };
  }
}

export async function getEdgeTodayCalendarSummary(
  accessToken: string,
  timeZoneOffsetMinutes = 330
): Promise<{
  ok: boolean;
  status: number;
  events: CalendarEventRecord[];
  summaryText: string;
  error?: string;
}> {
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  startOfDay.setUTCMinutes(startOfDay.getUTCMinutes() - timeZoneOffsetMinutes);
  const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

  const list = await listEdgeCalendarEvents(accessToken, {
    timeMin: startOfDay.toISOString(),
    timeMax: endOfDay.toISOString(),
    maxResults: 20,
  });
  if (!list.ok) {
    return {
      ok: false,
      status: list.status,
      events: [],
      summaryText: list.error || 'Could not fetch today’s calendar events.',
      error: list.error,
    };
  }

  if (list.events.length === 0) {
    return {
      ok: true,
      status: 200,
      events: [],
      summaryText: 'Your Google Calendar is completely open for the rest of today.',
    };
  }

  const lines = list.events.map((ev, idx) => {
    const startLabel = ev.isAllDay
      ? 'All Day'
      : new Date(ev.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `${idx + 1}. ${startLabel} — ${ev.summary}${ev.location ? ` (${ev.location})` : ''}`;
  });
  return {
    ok: true,
    status: 200,
    events: list.events,
    summaryText: `Today's schedule (${list.events.length} event${list.events.length === 1 ? '' : 's'}):\n${lines.join('\n')}`,
  };
}

export async function checkEdgeCalendarAvailability(
  accessToken: string,
  params: { timeMin: string; timeMax: string; calendarId?: string }
): Promise<{
  ok: boolean;
  status: number;
  free: boolean;
  busy: Array<{ start: string; end: string }>;
  error?: string;
}> {
  const calId = params.calendarId || 'primary';
  try {
    const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        timeMin: params.timeMin,
        timeMax: params.timeMax,
        items: [{ id: calId }],
      }),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, free: false, busy: [], error: await parseGoogleCalError(res) };
    }
    const json: any = await res.json();
    const busyRaw: any[] = Array.isArray(json?.calendars?.[calId]?.busy) ? json.calendars[calId].busy : [];
    const busy = busyRaw.map((b) => ({ start: String(b.start || ''), end: String(b.end || '') }));
    return {
      ok: true,
      status: 200,
      free: busy.length === 0,
      busy,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      free: false,
      busy: [],
      error: err?.message || 'Unable to check Google Calendar availability.',
    };
  }
}

export async function createEdgeCalendarEvent(
  accessToken: string,
  input: {
    summary: string;
    description?: string;
    location?: string;
    startIso: string;
    endIso: string;
    timeZone?: string;
    attendees?: string[];
  }
): Promise<{ ok: boolean; status: number; event?: CalendarEventRecord; error?: string }> {
  const payload: Record<string, any> = {
    summary: input.summary.trim().slice(0, 240),
    start: {
      dateTime: input.startIso,
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    },
    end: {
      dateTime: input.endIso,
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    },
  };
  if (input.description) payload.description = input.description.slice(0, 4000);
  if (input.location) payload.location = input.location.slice(0, 300);
  if (Array.isArray(input.attendees) && input.attendees.length > 0) {
    payload.attendees = input.attendees
      .map((e) => e.trim())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      .slice(0, 15)
      .map((email) => ({ email }));
  }

  try {
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: await parseGoogleCalError(res) };
    }
    const created: any = await res.json();
    return { ok: true, status: 200, event: mapGoogleCalendarItem(created) };
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Could not create Google Calendar event.' };
  }
}

export async function rescheduleEdgeCalendarEvent(
  accessToken: string,
  eventId: string,
  input: { startIso: string; endIso: string; timeZone?: string; summary?: string }
): Promise<{ ok: boolean; status: number; event?: CalendarEventRecord; error?: string }> {
  try {
    const patchBody: Record<string, any> = {
      start: {
        dateTime: input.startIso,
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      },
      end: {
        dateTime: input.endIso,
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      },
    };
    if (input.summary && input.summary.trim()) {
      patchBody.summary = input.summary.trim().slice(0, 240);
    }

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify(patchBody),
      }
    );
    if (!res.ok) {
      return { ok: false, status: res.status, error: await parseGoogleCalError(res) };
    }
    const updated: any = await res.json();
    return { ok: true, status: 200, event: mapGoogleCalendarItem(updated) };
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Could not reschedule Google Calendar event.' };
  }
}

export async function cancelEdgeCalendarEvent(
  accessToken: string,
  eventId: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok && res.status !== 204) {
      return { ok: false, status: res.status, error: await parseGoogleCalError(res) };
    }
    return { ok: true, status: 200 };
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Could not cancel Google Calendar event.' };
  }
}

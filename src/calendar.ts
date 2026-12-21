// Read-only calendar subscriptions (ICS / iCal feeds).
// Google, iCloud, Outlook and most others can publish a calendar as an ICS link.

import ICAL from "ical.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as db from "./db";
import { fetchText } from "./platform";

export type CalendarSource = { id: string; name: string; url: string; color: string };

export type CalEvent = {
  id: string;
  sourceId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location?: string;
  description?: string;
  url?: string;
};

/** A parsed feed: master events (with their exceptions attached) and one-offs. */
export type ParsedFeed = { events: ICAL.Event[] };

const MAX_ITER = 20000; // guard for very old daily repeats

export function parseIcs(text: string): ParsedFeed {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    ICAL.TimezoneService.register(tz);
  }
  const all = root.getAllSubcomponents("vevent").map((c) => new ICAL.Event(c));
  const masters = new Map<string, ICAL.Event>();
  for (const e of all) if (!e.isRecurrenceException()) masters.set(e.uid, e);
  const events: ICAL.Event[] = [];
  for (const e of all) {
    if (e.isRecurrenceException()) {
      const m = masters.get(e.uid);
      if (m) m.relateException(e);
      else events.push(e); // orphan exception: show it as a one-off
    } else {
      events.push(e);
    }
  }
  return { events };
}

const cancelled = (e: ICAL.Event) =>
  String(e.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

function toCal(e: ICAL.Event, start: ICAL.Time, end: ICAL.Time, sourceId: string, key: string): CalEvent {
  const allDay = start.isDate;
  const s = allDay ? new Date(start.year, start.month - 1, start.day) : start.toJSDate();
  let en = allDay ? new Date(end.year, end.month - 1, end.day) : end.toJSDate();
  if (en <= s) en = allDay ? new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1) : new Date(s.getTime() + 30 * 60000);
  const url = e.component.getFirstPropertyValue("url");
  return {
    id: `${sourceId}:${e.uid}:${key}`,
    sourceId,
    title: e.summary || "(No title)",
    start: s,
    end: en,
    allDay,
    location: e.location || undefined,
    description: e.description || undefined,
    url: url ? String(url) : undefined,
  };
}

/** Every event (including repeats) that overlaps [from, to). */
export function eventsBetween(feed: ParsedFeed, sourceId: string, from: Date, to: Date): CalEvent[] {
  const out: CalEvent[] = [];
  const overlaps = (s: Date, e: Date) => s < to && e > from;
  for (const ev of feed.events) {
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) {
      if (cancelled(ev)) continue;
      const end = ev.endDate ?? ev.startDate;
      const c = toCal(ev, ev.startDate, end, sourceId, "0");
      if (overlaps(c.start, c.end)) out.push(c);
      continue;
    }
    const it = ev.iterator();
    for (let i = 0, t = it.next(); t && i < MAX_ITER; t = it.next(), i++) {
      const d = ev.getOccurrenceDetails(t);
      const c = toCal(d.item, d.startDate, d.endDate, sourceId, t.toString());
      if (c.start >= to) break;
      if (cancelled(d.item)) continue;
      if (overlaps(c.start, c.end)) out.push(c);
    }
  }
  return out;
}

// ---------- persistence + fetching ----------

const SOURCES_KEY = "calendars"; // stored as planner:calendars (see db.ts)
const cacheKey = (id: string) => `planner:ics:${id}`;
const REFRESH_MS = 15 * 60 * 1000;

export const normalizeFeedUrl = (u: string) => u.trim().replace(/^webcal:\/\//i, "https://");

type FeedState = { feed?: ParsedFeed; error?: string; loading: boolean; updated?: number };

export function useCalendars() {
  const loadSources = () => {
    const v = db.read<CalendarSource[]>(SOURCES_KEY, []);
    return Array.isArray(v) ? v : [];
  };
  const [sources, setSourcesState] = useState<CalendarSource[]>(loadSources);
  // The calendar list syncs; another device may add or remove one.
  useEffect(() => db.subscribe((keys, remote) => remote && keys.includes(SOURCES_KEY) && setSourcesState(loadSources())), []);
  const [feeds, setFeeds] = useState<Record<string, FeedState>>(() => {
    // Start from the last download so events show up instantly (and offline).
    const init: Record<string, FeedState> = {};
    for (const s of sources) {
      const text = localStorage.getItem(cacheKey(s.id));
      if (!text) continue;
      try {
        init[s.id] = { feed: parseIcs(text), loading: false };
      } catch {
        /* ignore a bad cache */
      }
    }
    return init;
  });

  const setSources = (next: CalendarSource[]) => {
    setSourcesState(next);
    db.write(SOURCES_KEY, next);
    for (const s of sources) if (!next.some((n) => n.id === s.id)) localStorage.removeItem(cacheKey(s.id));
  };

  const refreshOne = useCallback(async (s: CalendarSource) => {
    setFeeds((f) => ({ ...f, [s.id]: { ...f[s.id], loading: true, error: undefined } }));
    try {
      const text = await fetchText(normalizeFeedUrl(s.url));
      const feed = parseIcs(text);
      try {
        localStorage.setItem(cacheKey(s.id), text);
      } catch {
        /* storage full: keep it in memory only */
      }
      setFeeds((f) => ({ ...f, [s.id]: { feed, loading: false, updated: Date.now() } }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeeds((f) => ({ ...f, [s.id]: { ...f[s.id], loading: false, error: msg } }));
    }
  }, []);

  const refreshAll = useCallback(() => sources.forEach(refreshOne), [sources, refreshOne]);

  const sourceIds = sources.map((s) => `${s.id}|${s.url}`).join(",");
  useEffect(() => {
    refreshAll();
    const t = setInterval(refreshAll, REFRESH_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceIds]);

  return { sources, setSources, feeds, refreshOne, refreshAll };
}

export type DayEvent = CalEvent & { color: string; calendar: string };

/** Events from every calendar for `count` local days from `first`, one list per day. */
export function useRangeEvents(
  sources: CalendarSource[],
  feeds: Record<string, FeedState>,
  first: Date,
  count: number,
): DayEvent[][] {
  const y = first.getFullYear(), m = first.getMonth(), d = first.getDate();
  return useMemo(() => {
    const days = Array.from({ length: count }, (_, i) => [new Date(y, m, d + i), new Date(y, m, d + i + 1)] as const);
    const out: DayEvent[][] = days.map(() => []);
    for (const s of sources) {
      const f = feeds[s.id]?.feed;
      if (!f) continue;
      try {
        for (const e of eventsBetween(f, s.id, days[0][0], days[count - 1][1])) {
          const de = { ...e, color: s.color, calendar: s.name };
          days.forEach(([from, to], i) => {
            if (e.start < to && e.end > from) out[i].push(de); // multi-day events show on each day
          });
        }
      } catch {
        /* skip a feed that fails to expand */
      }
    }
    for (const list of out) list.sort((a, b) => a.start.getTime() - b.start.getTime());
    return out;
  }, [sources, feeds, y, m, d, count]);
}

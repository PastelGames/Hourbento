// Keeps repeating blocks filled in, and the edits that change a series.

import { useCallback, useEffect, useRef, useState } from "react";
import * as db from "./db";
import type { Block } from "./engine";
import { emptyState, plan, plusDays, unlinked, type Regen, type RepeatRule, type Series, type SeriesState } from "./series";
import { addDays, dateKey, newId, startOfWeek, type DayUpdates } from "./store";
import { tplKey } from "./template";

const KEY = "series";
const AHEAD_DAYS = 42;
const read = () => db.read<SeriesState | null>(KEY, null);
const tplNow = () => [0, 1, 2, 3, 4, 5, 6].map((d) => db.read<Block[]>(tplKey(d), []));
const day = (k: string) => db.read<Block[]>(k, []);

/**
 * `enabled`: only fill days once this device is up to date (signed out, or
 * synced at least once since opening), so a stale device can't write over
 * newer plans. `viewUntil`: the last day on screen, so browsing ahead fills too.
 */
export function useSeries(setDays: (u: DayUpdates) => void, enabled: boolean, viewUntil: string) {
  const [state, setState] = useState<SeriesState | null>(read);
  const opts = useRef({ enabled, viewUntil });
  opts.current = { enabled, viewUntil };

  const run = useCallback((regen: Regen[] = [], base?: SeriesState) => {
    if (!opts.current.enabled) return;
    const now = new Date();
    const today = dateKey(now);
    // first run here: the default week starts repeating next week (this week keeps what's planned)
    const cur = base ?? read() ?? emptyState(dateKey(addDays(startOfWeek(now), 7)));
    const ahead = dateKey(addDays(now, AHEAD_DAYS));
    const cap = dateKey(addDays(now, 366));
    const want = opts.current.viewUntil > cap ? cap : opts.current.viewUntil;
    const r = plan(cur, day, tplNow(), today, want > ahead ? want : ahead, regen);
    if (Object.keys(r.updates).length) setDays(r.updates);
    if (JSON.stringify(r.state) !== JSON.stringify(read())) db.write(KEY, r.state);
    setState(r.state);
  }, [setDays]);

  useEffect(() => { run(); }, [run, enabled, viewUntil]);

  useEffect(() => {
    let t = 0;
    const later = () => { window.clearTimeout(t); t = window.setTimeout(() => run(), 50); };
    const unsub = db.subscribe((keys) => {
      if (keys.some((k) => k === KEY || k.startsWith("tpl-"))) later();
    });
    const wake = () => document.visibilityState === "visible" && later();
    document.addEventListener("visibilitychange", wake);
    const hourly = window.setInterval(later, 3_600_000); // a new day comes into range
    return () => { unsub(); document.removeEventListener("visibilitychange", wake); window.clearInterval(hourly); window.clearTimeout(t); };
  }, [run]);

  const current = () => read() ?? emptyState(dateKey(addDays(startOfWeek(new Date()), 7)));
  const putBlock = (key: string, b: Block) => setDays({ [key]: day(key).map((x) => (x.id === b.id ? b : x)) });

  /** Make a plain block repeat, starting on its day. */
  const repeat = useCallback((b: Block, key: string, rule: RepeatRule) => {
    const st = current();
    const s: Series = {
      id: newId(), title: b.title, color: b.color, start: b.start, end: b.end, from: key, rule,
      ...(b.notes ? { notes: b.notes } : {}), ...(b.url ? { url: b.url } : {}),
    };
    putBlock(key, { ...unlinked(b), series: s.id });
    run([], { ...st, list: [...st.list, s], filled: { ...st.filled, [s.id]: key } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  /**
   * "This and later": from this occurrence on, the series looks like `b` and
   * follows `rule` (null: stop repeating here; this block stays as a one-off).
   */
  const changeFrom = useCallback((seriesId: string, key: string, b: Block, rule: RepeatRule | null) => {
    const st = current();
    const old = st.list.find((x) => x.id === seriesId);
    if (!old) { putBlock(key, b); return; }
    const list = st.list.map((x) => (x.id === seriesId ? { ...x, until: plusDays(key, -1) } : x));
    const filled = { ...st.filled };
    if (rule) {
      const s: Series = {
        id: newId(), title: b.title, color: b.color, start: b.start, end: b.end, from: key, rule,
        ...(b.notes ? { notes: b.notes } : {}), ...(b.url ? { url: b.url } : {}),
      };
      list.push(s);
      filled[s.id] = key;
      putBlock(key, { ...unlinked(b), series: s.id });
    } else {
      putBlock(key, unlinked(b));
    }
    run([{ id: seriesId, from: key }], { ...st, list, filled });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  /** Delete this occurrence and every later one. */
  const deleteFrom = useCallback((seriesId: string, key: string, blockId: string) => {
    const st = current();
    setDays({ [key]: day(key).filter((x) => x.id !== blockId) });
    const list = st.list.map((x) => (x.id === seriesId ? { ...x, until: plusDays(key, -1) } : x));
    run([{ id: seriesId, from: key }], { ...st, list });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setDays, run]);

  /** The default week repeats from today on, not just next week. */
  const startWeekNow = useCallback(() => {
    const st = current();
    const today = dateKey(new Date());
    if (!st.weekFrom || st.weekFrom <= today) return;
    // blocks already seen start from today too
    const week = Object.fromEntries(Object.entries(st.week).map(([id, w]) => [id, { ...w, from: w.from > today ? today : w.from }]));
    const filled = { ...st.filled };
    // refill from today (days that already have their block are skipped)
    for (const id of Object.keys(week)) delete filled[id];
    run([], { ...st, weekFrom: today, week, filled });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  return { state, repeat, changeFrom, deleteFrom, startWeekNow };
}
export type SeriesApi = ReturnType<typeof useSeries>;

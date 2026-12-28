// Tasks. Each task is its own stored (and synced) key, "task-<id>", so ticking
// off different tasks on two devices never clashes. Tags are the only way to
// organise them. A block lists the tasks attached to it in `block.taskIds`;
// a task can live in no block, one, or several (carried over to another day).

import { createContext, useCallback, useEffect, useState } from "react";
import * as db from "./db";
import type { Block } from "./engine";
import type { TaskPlace } from "./places";
import { addDays, dateKey, fmtTime, newId } from "./store";

export type Task = {
  id: string;
  title: string;
  done: boolean;
  tags: string[];
  created: number;
  doneAt?: number;
  /** Due date as a day key, "2026-12-28". */
  due?: string;
  /** Due time, minutes from midnight; only with a due date. */
  dueTime?: number;
  /** 1 = high, 2 = medium, 3 = low; none when unset. */
  priority?: Priority;
  /** Description. */
  notes?: string;
  url?: string;
  /** Remind when arriving at or leaving a place. */
  place?: TaskPlace;
  /** Repeating task: ticking it off makes the next one (see nextDue). */
  repeat?: Repeat;
  /** A checklist inside the task. */
  subtasks?: Subtask[];
  /** The next task this one made when it was ticked off (so un-ticking can undo it). */
  spawned?: string;
  /** For the next ones of a repeating task: the id of the first. A repeating block finds each day's by it. */
  origin?: string;
  /** Where it was imported from, e.g. "apple:<reminder id>", so importing again skips it. */
  source?: string;
  /** Deleted tasks stay as a marker so the deletion syncs. */
  deleted?: true;
};

export type Priority = 1 | 2 | 3;
export type Subtask = {
  id: string; title: string; done: boolean;
  priority?: Priority;
  /** When it was ticked, so a daily task can start the next day unticked. */
  doneAt?: number;
  /** Name of the section it's listed under ("Bathroom"); none when unset. */
  section?: string;
};

/** Subtasks by section: ones without a section first, then sections in the order they first appear. */
export function groupSubs(subs: Subtask[]): { section?: string; items: Subtask[] }[] {
  const out = new Map<string | undefined, Subtask[]>();
  const loose = subs.filter((x) => !x.section);
  if (loose.length) out.set(undefined, loose);
  for (const x of subs) if (x.section) out.set(x.section, [...(out.get(x.section) ?? []), x]);
  return [...out].map(([section, items]) => (section ? { section, items } : { items }));
}

/** Sections while editing: they have ids, so they can be renamed or empty. */
export type SubDraft = { sections: { id: string; name: string }[]; subs: Subtask[] };

/** Subtasks to edit; each one's `section` is now a section id. */
export function draftSubs(subs: Subtask[]): SubDraft {
  const sections = groupSubs(subs).flatMap((g) => (g.section ? [{ id: newId(), name: g.section }] : []));
  const idOf = new Map(sections.map((s) => [s.name, s.id]));
  return { sections, subs: subs.map((x) => (x.section ? { ...x, section: idOf.get(x.section) } : x)) };
}

/** Back to stored subtasks, in the order shown. Empty sections and blank subtasks go; a section without a name lets go of its subtasks. */
export function undraftSubs({ sections, subs }: SubDraft): Subtask[] {
  const nameOf = new Map(sections.map((s) => [s.id, s.name.trim()]));
  const order = new Map(sections.map((s, i) => [s.id, i]));
  const at = (x: Subtask) => (x.section ? order.get(x.section) ?? -1 : -1);
  const named = [...subs].sort((a, b) => at(a) - at(b)).flatMap(({ section, ...x }) => {
    const title = x.title.trim();
    const name = section && nameOf.get(section);
    return title ? [name ? { ...x, title, section: name } : { ...x, title }] : [];
  });
  return groupSubs(named).flatMap((g) => g.items);
}
/** Same subtasks, all unticked (for the next repeat or a copy). */
const freshSubs = (s?: Subtask[]) => s?.map(({ doneAt: _, ...x }) => ({ ...x, id: newId(), done: false }));

/** Tick or untick a subtask. */
export function tickSub({ doneAt: _, ...x }: Subtask, now = Date.now()): Subtask {
  return x.done ? { ...x, done: false } : { ...x, done: true, doneAt: now };
}

/**
 * A task as it is now: an open one that repeats every day starts each day with
 * its subtasks unticked, even if it was never finished. Worked out when reading
 * rather than saved, so a device that was off for days can't write over ticks
 * made on another. `changed`: when the task was last saved, for ticks without
 * a time (from older versions).
 */
export function forToday(t: Task, changed: number, now: Date | number = Date.now()): Task {
  const daily = t.repeat?.every === 1 && (t.repeat.unit === "day" || t.repeat.unit === "weekday");
  if (t.done || !daily || !t.subtasks?.some((x) => x.done)) return t;
  const today = dayOf(now);
  return {
    ...t,
    subtasks: t.subtasks.map((x) => {
      if (!x.done) return x;
      const at = x.doneAt ?? changed;
      return dayOf(at) < today ? tickSub(x) : { ...x, doneAt: at };
    }),
  };
}
const readTask = (id: string): Task | null => {
  const t = db.read<Task | null>(taskKey(id), null);
  return t && !t.deleted ? forToday(t, db.getMeta(taskKey(id))?.ts ?? 0) : t;
};
export type RepeatUnit = "day" | "weekday" | "week" | "month" | "year";
/**
 * `from`: "due" (default) repeats on a schedule, counted from the due date;
 * "done" counts from the day you tick it off ("3 days after I water the plants").
 */
export type Repeat = {
  every: number; unit: RepeatUnit; from?: "due" | "done";
  /** Last day one can be due. */
  until?: string;
  /** How many are left, counting this one. */
  count?: number;
};

export const taskKey = (id: string) => `task-${id}`;
const isTaskKey = (k: string) => k.startsWith("task-");

const TAG = /(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_/-]*)/gu;

// ---------- subtags: "work/email" is a tag inside "work" ----------

/** "Work//Email/" -> "work/email". */
export const cleanTag = (tag: string) => tag.toLowerCase().split("/").map((x) => x.trim()).filter(Boolean).join("/");
/** Is `tag` this tag, or one inside it? */
export const inTag = (tag: string, parent: string) => tag === parent || tag.startsWith(parent + "/");
/** Tagged with it, or with one of its subtags. */
export const hasTag = (t: Pick<Task, "tags">, tag: string) => t.tags.some((g) => inTag(g, tag));
/** "work/email" -> "work"; undefined for a top-level tag. */
export const parentTag = (tag: string) => (tag.includes("/") ? tag.slice(0, tag.lastIndexOf("/")) : undefined);

/** Tags in the order given, with subtags right after the tag they're in. */
export function tagTree(tags: string[]): { tag: string; depth: number }[] {
  const out: { tag: string; depth: number }[] = [];
  const add = (tag: string, depth: number) => {
    out.push({ tag, depth });
    for (const g of tags) if (parentTag(g) === tag) add(g, depth + 1);
  };
  for (const g of tags) {
    const p = parentTag(g);
    if (!p || !tags.includes(p)) add(g, 0);
  }
  return out;
}

const PRIO = /(^|\s)!([123])(?=\s|$)/g;

/** A subtask from typed text: "Make bed !2" has medium priority. Null when it's blank. */
export function newSub(text: string, section?: string): Subtask | null {
  const typed = text.trim();
  if (!typed) return null;
  let priority: Priority | undefined;
  for (const m of typed.matchAll(PRIO)) priority = Number(m[2]) as Priority;
  const title = typed.replace(PRIO, " ").replace(/\s+/g, " ").trim();
  // nothing but "!1": keep it as the title
  const x: Subtask = title ? { id: newId(), title, done: false } : { id: newId(), title: typed, done: false };
  if (title && priority) x.priority = priority;
  if (section) x.section = section;
  return x;
}

/** "Email Sam #work !1" -> title "Email Sam", tags ["work"], priority 1. */
export function parseTask(text: string): { title: string; tags: string[]; priority?: Priority } {
  const tags: string[] = [];
  for (const m of text.matchAll(TAG)) {
    const t = cleanTag(m[2]);
    if (!tags.includes(t)) tags.push(t);
  }
  let priority: Priority | undefined;
  for (const m of text.matchAll(PRIO)) priority = Number(m[2]) as Priority;
  const title = text.replace(TAG, " ").replace(PRIO, " ").replace(/\s+/g, " ").trim();
  return priority ? { title, tags, priority } : { title, tags };
}

// A list marker at the start of a pasted line: "•", "-", "1.", "2)", "a.", "Step 3:", "[ ]", "☐"…
const MARKER = /^(?:[-–—•◦▪▫●○■□*+>·✓✔☐☑☒]|\[[ xX]?\]|(?:step|schritt|étape|paso)\s*\d+[.:)\-–]?|\(?\d{1,3}[.):\]]|\(?[a-zA-Z][.)](?=\s))\s*/iu;

/**
 * Pasted text as one task per line: list markers and numbering dropped, blank
 * lines and lines with no letters or digits skipped. Fewer than two means
 * "just paste it into the field as usual".
 */
export function splitPasted(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n|\u2028|\u2029/)) {
    let line = raw.trim();
    // "1. • Do it" or "- [ ] Do it": strip markers one after another
    for (let i = 0; i < 3 && MARKER.test(line); i++) line = line.replace(MARKER, "").trim();
    line = line.replace(/\s+/g, " ");
    if (/[\p{L}\p{N}]/u.test(line)) out.push(line);
  }
  return out;
}

/** Back to editable text: "Email Sam #work #quick" (priority has its own buttons). */
export const taskText = (t: Pick<Task, "title" | "tags">) => [t.title, ...t.tags.map((g) => `#${g}`)].join(" ").trim();

function loadAll(): Record<string, Task> {
  const out: Record<string, Task> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith("planner:task-")) continue;
    const t = db.read<Task | null>(k.slice("planner:".length), null);
    if (t && t.id && !t.deleted) out[t.id] = forToday(t, db.getMeta(taskKey(t.id))?.ts ?? 0);
  }
  return out;
}

export function useTasks() {
  const [tasks, setTasks] = useState<Record<string, Task>>(loadAll);

  // Another device (or another part of the app) changed tasks: re-read them.
  useEffect(
    () =>
      db.subscribe((keys) => {
        if (keys.some(isTaskKey)) setTasks(loadAll());
      }),
    [],
  );

  // a new day: daily tasks start over
  useEffect(() => {
    let day = dayOf(Date.now());
    const check = () => {
      const d = dayOf(Date.now());
      if (d !== day) { day = d; setTasks(loadAll()); }
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);

  const put = useCallback((t: Task) => db.write(taskKey(t.id), t), []);

  const add = useCallback(
    (text: string, extraTags: string[] = [], due?: string, prio?: Priority, created = Date.now()): Task | null => {
      const { title, tags, priority } = parseTask(text);
      if (!title) return null;
      const t: Task = { id: newId(), title, done: false, created,
        // "#work/email" added while looking at #work doesn't need #work as well
        tags: [...new Set([...tags, ...extraTags.filter((g) => !hasTag({ tags }, g))])] };
      if (due) t.due = due;
      if (priority ?? prio) t.priority = priority ?? prio;
      put(t);
      return t;
    },
    [put],
  );

  const update = useCallback((t: Task) => put(t), [put]);

  const toggle = useCallback(
    (id: string) => {
      const t = readTask(id);
      if (!t || t.deleted) return;
      const following = !t.done && t.repeat ? nextRepeat(t.due, t.repeat, dateKey(new Date())) : null;
      if (following) {
        // This one stays done (blocks keep it ticked); the next one takes its place.
        const next: Task = { ...t, id: newId(), done: false, created: Date.now(), ...following, origin: rootId(t) };
        if (t.subtasks) next.subtasks = freshSubs(t.subtasks);
        delete next.doneAt;
        delete next.spawned;
        put(next);
        put({ ...t, done: true, doneAt: Date.now(), spawned: next.id });
        return;
      }
      if (t.done && t.spawned) {
        // Un-ticking: take back the next one, unless it was already done too.
        const n = readTask(t.spawned);
        if (n && !n.deleted && !n.done) db.write(taskKey(n.id), { id: n.id, deleted: true });
        const back: Task = { ...t, done: false };
        delete back.doneAt;
        delete back.spawned;
        put(back);
        return;
      }
      put({ ...t, done: !t.done, doneAt: t.done ? undefined : Date.now() });
    },
    [put],
  );

  const remove = useCallback((id: string) => db.write(taskKey(id), { id, deleted: true }), []);

  /** A fresh, open copy of a task (same text, tags, dates, priority, repeat). */
  const duplicate = useCallback(
    (id: string): Task | null => {
      const t = readTask(id);
      if (!t || t.deleted) return null;
      const copy: Task = { ...t, id: newId(), done: false, created: Date.now() };
      if (t.subtasks) copy.subtasks = freshSubs(t.subtasks);
      delete copy.doneAt;
      delete copy.spawned;
      delete copy.origin; // a repeat of its own
      put(copy);
      return copy;
    },
    [put],
  );

  /** Tick or untick one subtask. */
  const toggleSub = useCallback(
    (id: string, subId: string) => {
      const t = readTask(id);
      if (!t?.subtasks) return;
      put({ ...t, subtasks: t.subtasks.map((x) => (x.id === subId ? tickSub(x) : x)) });
    },
    [put],
  );

  const addSub = useCallback(
    (id: string, title: string, section?: string) => {
      const t = readTask(id);
      const x = newSub(title, section);
      if (!t || t.deleted || !x) return;
      put({ ...t, subtasks: [...(t.subtasks ?? []), x] });
    },
    [put],
  );

  /** Change several tasks at once. Return null from `fn` to leave one alone. */
  const updateMany = useCallback(
    (ids: string[], fn: (t: Task) => Task | null) => {
      for (const id of ids) {
        const t = readTask(id);
        if (!t || t.deleted) continue;
        const n = fn(t);
        if (n) put(n);
      }
    },
    [put],
  );

  return { tasks, add, update, toggle, remove, duplicate, toggleSub, addSub, updateMany };
}

export type TaskApi = ReturnType<typeof useTasks>;

/** Every tag in use and the tags they're in, most used first. */
export function allTags(tasks: Record<string, Task>): string[] {
  const n = new Map<string, number>();
  for (const t of Object.values(tasks)) {
    const all = new Set<string>();
    for (const tag of t.tags) for (let g: string | undefined = tag; g; g = parentTag(g)) all.add(g);
    for (const g of all) n.set(g, (n.get(g) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
}

/** What stays the same as a repeating task moves on: the id of its first one. */
export const rootId = (t: Pick<Task, "id" | "origin">) => t.origin ?? t.id;

/** The day something counts for: up to 4am it's still the evening before (a bedtime routine ticked off at 12:30am). */
export const dayOf = (at: Date | number) => dateKey(new Date(new Date(at).getTime() - 4 * 3_600_000));

type OnDay = Pick<Block, "taskIds" | "series">;

/**
 * Tasks of a block, in the block's order, each with the id the block has for it.
 * On a repeating block a repeating task shows up as that day's: the one ticked
 * off that day, or from today on the open one. So ticking today's off leaves
 * tomorrow's block with the next.
 */
export function blockEntries(b: OnDay, tasks: Record<string, Task>, day: string, now: Date | number = Date.now()): { id: string; task: Task }[] {
  const today = dayOf(now);
  const pick = (id: string): Task | undefined => {
    const t = tasks[id];
    if (!b.series) return t;
    const root = t ? rootId(t) : id;
    const run = Object.values(tasks).filter((x) => rootId(x) === root);
    const then = run.find((x) => x.done && x.doneAt !== undefined && dayOf(x.doneAt) === day);
    if (then) return then;
    if (day >= today) return run.find((x) => !x.done) ?? (t && !t.repeat ? t : undefined);
    return run.length === 1 ? run[0] : undefined; // missed that day, and it has moved on since
  };
  const seen = new Set<string>();
  return (b.taskIds ?? []).flatMap((id) => {
    const task = pick(id);
    if (!task || seen.has(task.id)) return [];
    seen.add(task.id);
    return [{ id, task }];
  });
}

export const blockTasks = (b: OnDay, tasks: Record<string, Task>, day: string, now?: Date | number) =>
  blockEntries(b, tasks, day, now).map((x) => x.task);

/** Where each task is scheduled: date key + block, from every saved day. */
export function scheduleIndex(tasks: Record<string, Task>, now = Date.now()) {
  const out = new Map<string, { day: string; title: string; start: number; series?: string }[]>();
  for (let i = 0; i < localStorage.length; i++) {
    const day = localStorage.key(i)?.match(/^planner:(\d{4}-\d{2}-\d{2})$/)?.[1];
    if (!day) continue;
    for (const b of db.read<Block[]>(day, [])) {
      if (!b.taskIds?.length) continue;
      for (const { id } of blockTasks(b, tasks, day, now)) {
        const list = out.get(id) ?? [];
        list.push({ day, title: b.title || "Untitled", start: b.start, series: b.series });
        out.set(id, list);
      }
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
  return out;
}

// ---------- due dates ----------

export type DueTone = "overdue" | "today" | "soon" | "later";

/** "Today", "Tomorrow 9:00am", "Wed", "Jan 4", "Overdue · Dec 18". */
export function dueLabel(due: string, now = new Date(), time?: number): { text: string; tone: DueTone } {
  const r = dayLabel(due, now);
  if (time === undefined) return r;
  const late = r.tone === "today" && time < now.getHours() * 60 + now.getMinutes();
  return { text: `${r.text} ${fmtTime(time)}`, tone: late ? "overdue" : r.tone };
}

/** Lower case, without accents: "Café" and "cafe" match. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Tasks matching a search: every word must appear somewhere in the title,
 * description, tags, subtasks, place or link ("milk #shop" finds "Buy oat milk" tagged
 * #shop). Empty search: none.
 */
export function searchTasks(tasks: Task[], query: string): Task[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return tasks.filter((t) => {
    const hay = fold([t.title, t.notes ?? "", t.url ?? "", t.place?.name ?? "", ...t.tags.map((g) => "#" + g), ...(t.subtasks ?? []).map((x) => x.title)].join("\n"));
    return words.every((w) => hay.includes(w));
  });
}

/** Which earlier day a task was due, briefly: "Yesterday", "Sat" (this past week), "Dec 3". */
export function pastDayLabel(due: string, now = new Date()): string {
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (due === dateKey(addDays(now, -1))) return "Yesterday";
  if (due >= dateKey(addDays(now, -6))) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(y === now.getFullYear() ? {} : { year: "numeric" }) });
}

function dayLabel(due: string, now: Date): { text: string; tone: DueTone } {
  const today = dateKey(now);
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const short = date.toLocaleDateString(undefined, {
    month: "short", day: "numeric", ...(y === now.getFullYear() ? {} : { year: "numeric" }),
  });
  if (due < today) return { text: `Overdue · ${short}`, tone: "overdue" };
  if (due === today) return { text: "Today", tone: "today" };
  if (due === dateKey(addDays(now, 1))) return { text: "Tomorrow", tone: "soon" };
  if (due <= dateKey(addDays(now, 6))) return { text: date.toLocaleDateString(undefined, { weekday: "short" }), tone: "soon" };
  return { text: short, tone: "later" };
}

/** By due date (undated last), then priority (unset last), then newest first. */
export function byDue(a: Task, b: Task) {
  if (a.due !== b.due) return !a.due ? 1 : !b.due ? -1 : a.due < b.due ? -1 : 1;
  const ta = a.dueTime ?? 9999, tb = b.dueTime ?? 9999; // timed first, by time
  if (ta !== tb) return ta - tb;
  const pa = a.priority ?? 4, pb = b.priority ?? 4;
  if (pa !== pb) return pa - pb;
  return b.created - a.created;
}

export const PRIORITY_LABEL: Record<Priority, string> = { 1: "High", 2: "Medium", 3: "Low" };

// ---------- pinned tags and tag colours ----------

/** `colors`: picked by hand, a palette slot or a custom hex like a block's. */
type TagPrefs = { pinned: string[]; colors?: Record<string, string> };
const readPrefs = () => db.read<TagPrefs>("tags", { pinned: [] });

/** A tag's colour: its own if picked, else its parent's, else one from its name (always the same). */
export function tagColor(tag: string, colors: Record<string, string>, slots: number): string {
  for (let g: string | undefined = tag; g; g = parentTag(g)) if (Object.hasOwn(colors, g)) return colors[g];
  let h = 0;
  for (const c of tag.split("/")[0]) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String(h % slots);
}

/** Pinned tags, in the order they were pinned, and tag colours. Synced ("tags" key). */
export function useTagPrefs() {
  const [prefs, setPrefs] = useState<TagPrefs>(readPrefs);
  useEffect(() => db.subscribe((keys) => { if (keys.includes("tags")) setPrefs(readPrefs()); }), []);
  const save = useCallback((change: Partial<TagPrefs>) => {
    const next = { ...readPrefs(), ...change };
    setPrefs(next);
    db.write("tags", next);
  }, []);
  const toggle = useCallback((tag: string) => {
    const cur = readPrefs().pinned;
    save({ pinned: cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag] });
  }, [save]);
  const move = useCallback((tag: string, by: -1 | 1) => {
    const cur = [...readPrefs().pinned];
    const i = cur.indexOf(tag);
    const j = i + by;
    if (i < 0 || j < 0 || j >= cur.length) return;
    [cur[i], cur[j]] = [cur[j], cur[i]];
    save({ pinned: cur });
  }, [save]);
  /** Pick a tag's colour; undefined goes back to automatic. */
  const setColor = useCallback((tag: string, color?: string) => {
    const { [tag]: _, ...colors } = readPrefs().colors ?? {};
    save({ colors: color ? { ...colors, [tag]: color } : colors });
  }, [save]);
  return { pinned: prefs.pinned, colors: prefs.colors ?? NO_COLORS, toggle, move, setColor };
}
const NO_COLORS: Record<string, string> = {};
export const TagColorContext = createContext<Record<string, string>>(NO_COLORS);

export type TagPrefsApi = ReturnType<typeof useTagPrefs>;
// ---------- repeating ----------

const fromKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** One step of a repeat from a date. Months keep the day, clamped to short months. */
function step(d: Date, r: Repeat, anchorDay: number): Date {
  const n = Math.max(1, Math.floor(r.every));
  switch (r.unit) {
    case "day": return addDays(d, n);
    case "week": return addDays(d, 7 * n);
    case "weekday": {
      let x = d;
      for (let i = 0; i < n; i++) do x = addDays(x, 1); while (x.getDay() === 0 || x.getDay() === 6);
      return x;
    }
    case "month":
    case "year": {
      const months = r.unit === "month" ? n : 12 * n;
      const y = d.getFullYear(), m = d.getMonth() + months;
      const last = new Date(y, m + 1, 0).getDate();
      return new Date(y, m, Math.min(anchorDay, last));
    }
  }
}

/**
 * The next due date after ticking off a repeating task due on `due`:
 * at least one step on, and after today (an overdue daily task doesn't
 * leave a trail of overdue copies).
 */
export function nextDue(due: string, r: Repeat, today: string): string {
  const anchorDay = fromKey(due).getDate();
  let d = step(fromKey(due), r, anchorDay);
  for (let i = 0; i < 5000 && dateKey(d) <= today; i++) d = step(d, r, anchorDay);
  return dateKey(d);
}

/** The due date and repeat of the one after this, or null if this was the last. */
export function nextRepeat(due: string | undefined, r: Repeat, today: string): { due: string; repeat: Repeat } | null {
  if (r.count !== undefined && r.count <= 1) return null;
  const next = nextDue(r.from === "done" ? today : due ?? today, r, today);
  if (r.until && next > r.until) return null;
  return { due: next, repeat: r.count === undefined ? r : { ...r, count: r.count - 1 } };
}

export const UNIT_WORD: Record<RepeatUnit, [string, string]> = {
  day: ["day", "days"], weekday: ["weekday", "weekdays"], week: ["week", "weeks"], month: ["month", "months"], year: ["year", "years"],
};

/** "until Jan 5", "3 left", or "" when it never ends. */
export function repeatEndLabel(r: Repeat, now = new Date()): string {
  if (r.until) {
    const d = fromKey(r.until);
    const year = d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
    return `until ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...year })}`;
  }
  return r.count ? `${r.count} left` : "";
}

/** "Daily", "Weekdays", "Every 2 weeks", "1 week after done"... */
export function repeatLabel(r: Repeat): string {
  if (r.from === "done") return `${r.every} ${UNIT_WORD[r.unit][r.every === 1 ? 0 : 1]} after done`;
  if (r.every === 1) return { day: "Daily", weekday: "Weekdays", week: "Weekly", month: "Monthly", year: "Yearly" }[r.unit];
  return `Every ${r.every} ${UNIT_WORD[r.unit][1]}`;
}
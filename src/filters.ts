// Custom task filters: a list of conditions on any task property, matched all
// or any, saved by name. Matching is pure so it can be tested.

import { useCallback, useEffect, useState } from "react";
import * as db from "./db";
import { addDays, dateKey, newId } from "./store";
import { byDue, cleanTag, hasTag, PRIORITY_LABEL, UNIT_WORD, type Priority, type RepeatUnit, type Task } from "./tasks";

export type Field =
  | "tag" | "due" | "time" | "priority" | "status" | "text" | "repeat"
  | "planned" | "subtasks" | "notes" | "link" | "created" | "completed";

/** What a condition's value is, so the builder shows the right input. */
export type ValueKind = "tag" | "date" | "days" | "text" | "priority" | "unit" | "interval";

export const UNITS: RepeatUnit[] = ["day", "weekday", "week", "month", "year"];
/** Roughly how many days apart repeats are, to compare "how often". */
const UNIT_DAYS: Record<RepeatUnit, number> = { day: 1, weekday: 1.4, week: 7, month: 30.44, year: 365.25 };
/** An interval value: "2-week". */
export const parseInterval = (v?: string) => {
  const [n, u] = (v ?? "").split("-");
  return { every: Math.max(1, Number(n) || 1), unit: (UNITS.includes(u as RepeatUnit) ? u : "week") as RepeatUnit };
};

export type Rule = { id: string; field: Field; op: string; value?: string };
export type SortBy = "due" | "priority" | "created" | "title";
export type Order = { sort: SortBy; then?: SortBy };
export type Filter = {
  id: string; name: string; match: "all" | "any"; rules: Rule[]; sort: SortBy;
  /** How tasks that tie on `sort` are ordered (see thenOptions). */
  then?: SortBy;
  /** Shown with the pinned tags, and as its own section in All tasks. */
  pinned?: boolean;
};

/** Move a filter up or down among the ones in the same group (pinned or not). */
export function moveWithin(list: Filter[], id: string, by: -1 | 1): Filter[] {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return list;
  const group = !!list[i].pinned;
  let j = i + by;
  while (j >= 0 && j < list.length && !!list[j].pinned !== group) j += by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

type Op = { id: string; label: string; value?: ValueKind };

/** The fields and their conditions, in the order the builder lists them. */
export const FIELDS: { id: Field; label: string; ops: Op[] }[] = [
  { id: "tag", label: "Tag", ops: [
    { id: "has", label: "is", value: "tag" }, { id: "not", label: "is not", value: "tag" },
    { id: "none", label: "none at all" }, { id: "any", label: "any tag" },
  ] },
  { id: "due", label: "Due date", ops: [
    { id: "overdue", label: "is overdue" }, { id: "today", label: "is today" },
    { id: "by-today", label: "is today or overdue" }, { id: "tomorrow", label: "is tomorrow" },
    { id: "week", label: "is this week" }, { id: "next", label: "is in the next…", value: "days" },
    { id: "on", label: "is on", value: "date" }, { id: "before", label: "is before", value: "date" },
    { id: "after", label: "is after", value: "date" }, { id: "any", label: "is set" }, { id: "none", label: "isn't set" },
  ] },
  { id: "time", label: "Due time", ops: [{ id: "any", label: "is set" }, { id: "none", label: "isn't set" }] },
  { id: "priority", label: "Priority", ops: [
    { id: "is", label: "is", value: "priority" }, { id: "atleast", label: "is at least", value: "priority" },
    { id: "any", label: "is set" }, { id: "none", label: "isn't set" },
  ] },
  { id: "status", label: "Status", ops: [{ id: "open", label: "is open" }, { id: "done", label: "is done" }] },
  { id: "text", label: "Text", ops: [{ id: "has", label: "contains", value: "text" }, { id: "not", label: "doesn't contain", value: "text" }] },
  { id: "repeat", label: "Repeats", ops: [
    { id: "yes", label: "at all" }, { id: "no", label: "never" },
    { id: "unit", label: "by the…", value: "unit" }, { id: "exactly", label: "exactly every…", value: "interval" },
    { id: "often", label: "at least every…", value: "days" }, { id: "rarely", label: "less often than every…", value: "days" },
    { id: "due", label: "on a schedule" }, { id: "done", label: "after it's done" },
  ] },
  { id: "planned", label: "On a time block", ops: [{ id: "yes", label: "yes" }, { id: "no", label: "no" }] },
  { id: "subtasks", label: "Subtasks", ops: [
    { id: "open", label: "some left to do" }, { id: "any", label: "has some" }, { id: "none", label: "has none" },
  ] },
  { id: "notes", label: "Description", ops: [{ id: "any", label: "is set" }, { id: "none", label: "isn't set" }] },
  { id: "link", label: "Link", ops: [{ id: "any", label: "is set" }, { id: "none", label: "isn't set" }] },
  { id: "created", label: "Created", ops: [
    { id: "within", label: "in the last…", value: "days" }, { id: "older", label: "more than … ago", value: "days" },
  ] },
  { id: "completed", label: "Completed", ops: [{ id: "within", label: "in the last…", value: "days" }] },
];

export const SORTS: { id: SortBy; label: string }[] = [
  { id: "due", label: "Due date" }, { id: "priority", label: "Priority" },
  { id: "created", label: "Newest first" }, { id: "title", label: "A–Z" },
];

/** What "then by" can be. No id: what happens without one. Newest and A–Z hardly ever tie, so they have none. */
export function thenOptions(sort: SortBy): { id?: SortBy; label: string }[] {
  if (sort === "due") return [{ label: "Due time" }, ...SORTS.filter((x) => x.id !== "due")];
  if (sort === "priority") return [{ label: "Due date" }, ...SORTS.filter((x) => x.id !== "priority" && x.id !== "due")];
  return [];
}

/** "Due date", "Due date, priority" */
export function orderLabel({ sort, then }: Order): string {
  const name = (s: SortBy) => SORTS.find((x) => x.id === s)!.label;
  return then ? `${name(sort)}, ${name(then).toLowerCase().replace("a–z", "A–Z")}` : name(sort);
}

export const fieldOf = (f: Field) => FIELDS.find((x) => x.id === f)!;
export const opOf = (r: Pick<Rule, "field" | "op">) => fieldOf(r.field).ops.find((o) => o.id === r.op) ?? fieldOf(r.field).ops[0];

/** A new condition with sensible defaults for the field. */
export function newRule(field: Field = "tag", tags: string[] = []): Rule {
  const op = fieldOf(field).ops[0];
  return { id: newId(), field, op: op.id, value: defaultValue(op.value, tags) };
}
export function defaultValue(kind: ValueKind | undefined, tags: string[] = []): string | undefined {
  switch (kind) {
    case "tag": return tags[0] ?? "";
    case "date": return dateKey(new Date());
    case "days": return "7";
    case "priority": return "1";
    case "unit": return "week";
    case "interval": return "1-week";
    case "text": return "";
    default: return undefined;
  }
}

export type MatchContext = {
  /** Today's day key. */
  today: string;
  now: number;
  /** Last day of this week (see startOfWeek). */
  weekEnd: string;
  /** Is the task on a time block? */
  planned: (id: string) => boolean;
};

export function contextFor(now: Date, weekStart: Date, planned: (id: string) => boolean): MatchContext {
  return { today: dateKey(now), now: now.getTime(), weekEnd: dateKey(addDays(weekStart, 6)), planned };
}

const plusDays = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return dateKey(new Date(y, m - 1, d + n));
};
const num = (v?: string) => Math.max(0, Number(v) || 0);
const DAY = 86_400_000;

/** Does one condition hold? An incomplete one (no value yet) matches everything. */
export function test(t: Task, r: Rule, c: MatchContext): boolean {
  const v = r.value;
  switch (r.field) {
    case "tag":
      if (r.op === "none") return t.tags.length === 0;
      if (r.op === "any") return t.tags.length > 0;
      if (!v) return true;
      return hasTag(t, cleanTag(v)) === (r.op !== "not"); // subtags count too
    case "due": {
      const d = t.due;
      switch (r.op) {
        case "none": return !d;
        case "any": return !!d;
        case "overdue": return !!d && d < c.today;
        case "today": return d === c.today;
        case "by-today": return !!d && d <= c.today;
        case "tomorrow": return d === plusDays(c.today, 1);
        case "week": return !!d && d >= c.today && d <= c.weekEnd;
        case "next": return !!d && d >= c.today && d < plusDays(c.today, num(v));
        case "on": return !v || d === v;
        case "before": return !v || (!!d && d < v);
        case "after": return !v || (!!d && d > v);
      }
      return true;
    }
    case "time": return (t.dueTime !== undefined) === (r.op === "any");
    case "priority":
      if (r.op === "none") return !t.priority;
      if (r.op === "any") return !!t.priority;
      if (!v) return true;
      return r.op === "atleast" ? !!t.priority && t.priority <= Number(v) : t.priority === Number(v);
    case "status": return t.done === (r.op === "done");
    case "text": {
      if (!v?.trim()) return true;
      const hay = [t.title, t.notes ?? "", ...t.tags.map((g) => "#" + g), ...(t.subtasks ?? []).map((s) => s.title)].join("\n").toLowerCase();
      const has = hay.includes(v.trim().toLowerCase());
      return r.op === "not" ? !has : has;
    }
    case "repeat": {
      const rp = t.repeat;
      if (r.op === "no") return !rp;
      if (!rp) return false;
      const days = Math.max(1, rp.every) * UNIT_DAYS[rp.unit];
      switch (r.op) {
        case "unit": return !v || rp.unit === v;
        case "exactly": { const want = parseInterval(v); return rp.unit === want.unit && Math.max(1, rp.every) === want.every; }
        case "often": return !v || days <= num(v);
        case "rarely": return !v || days > num(v);
        case "due": return rp.from !== "done";
        case "done": return rp.from === "done";
      }
      return true;
    }
    case "planned": return c.planned(t.id) === (r.op === "yes");
    case "subtasks": {
      const s = t.subtasks ?? [];
      return r.op === "none" ? s.length === 0 : r.op === "any" ? s.length > 0 : s.some((x) => !x.done);
    }
    case "notes": return !!t.notes?.trim() === (r.op === "any");
    case "link": return !!t.url === (r.op === "any");
    case "created": {
      const age = c.now - t.created;
      return r.op === "older" ? age > num(v) * DAY : age <= num(v) * DAY;
    }
    case "completed": return t.done && !!t.doneAt && c.now - t.doneAt <= num(v) * DAY;
  }
}

export function matches(t: Task, f: Pick<Filter, "match" | "rules">, c: MatchContext): boolean {
  if (f.rules.length === 0) return true;
  return f.match === "any" ? f.rules.some((r) => test(t, r, c)) : f.rules.every((r) => test(t, r, c));
}

/** Does the filter ask for finished tasks? Then they show without opening "Done". */
export const wantsDone = (f: Pick<Filter, "rules">) =>
  f.rules.some((r) => (r.field === "status" && r.op === "done") || r.field === "completed");

export function sorter(by: SortBy, then?: SortBy): (a: Task, b: Task) => number {
  if (then && then !== by) {
    const next = sorter(then);
    // by day only: the time would otherwise come before `then`
    if (by === "due") return (a, b) => (a.due === b.due ? next(a, b) : !a.due ? 1 : !b.due ? -1 : a.due < b.due ? -1 : 1);
    if (by === "priority") return (a, b) => (a.priority ?? 4) - (b.priority ?? 4) || next(a, b);
  }
  switch (by) {
    case "priority": return (a, b) => (a.priority ?? 4) - (b.priority ?? 4) || byDue(a, b);
    case "created": return (a, b) => b.created - a.created;
    case "title": return (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
    default: return byDue;
  }
}

const ORDER_KEY = "planner:task-sort";
/** How the lists that aren't saved filters are sorted. Kept per device, as "due" or "due,priority". */
export function useTaskSort() {
  const [order, setState] = useState<Order>(() => {
    const [a, b] = (localStorage.getItem(ORDER_KEY) ?? "").split(",");
    const sort = SORTS.find((x) => x.id === a)?.id ?? "due";
    return { sort, then: thenOptions(sort).find((x) => x.id === b)?.id };
  });
  const set = (o: Order) => {
    setState(o);
    localStorage.setItem(ORDER_KEY, o.then ? `${o.sort},${o.then}` : o.sort);
  };
  return [order, set] as const;
}

/** "#work", "due in the next 7 days", "priority at least High"… */
export function describe(r: Rule): string {
  const op = opOf(r);
  const v = r.value ?? "";
  const val = op.value === "tag" ? `#${v}` : op.value === "priority" ? PRIORITY_LABEL[Number(v) as Priority] ?? v
    : op.value === "days" ? `${num(v)} ${num(v) === 1 ? "day" : "days"}`
    : op.value === "text" ? `“${v}”`
    : op.value === "unit" ? UNIT_WORD[v as RepeatUnit]?.[0] ?? v
    : op.value === "interval" ? (() => { const i = parseInterval(v); return `${i.every} ${UNIT_WORD[i.unit][i.every === 1 ? 0 : 1]}`; })()
    : op.value === "date" ? new Date(`${v}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  if (r.field === "repeat" && (r.op === "yes" || r.op === "no")) return r.op === "yes" ? "repeats" : "doesn't repeat";
  if (r.field === "tag") return r.op === "has" ? val : r.op === "not" ? `not ${val}` : r.op === "none" ? "no tags" : "any tag";
  const label = op.label.replace("…", "").replace(" ago", "");
  const tail = r.op === "older" ? `${val} ago` : val;
  return `${fieldOf(r.field).label.toLowerCase()} ${label}${tail ? " " + tail : ""}`.replace(/\s+/g, " ").trim();
}

// ---------- saved filters (synced as one value) ----------

type Saved = { list: Filter[] };

export function useSavedFilters() {
  const [list, setList] = useState<Filter[]>(() => db.read<Saved>("filters", { list: [] }).list);
  useEffect(() => db.subscribe((keys) => {
    if (keys.includes("filters")) setList(db.read<Saved>("filters", { list: [] }).list);
  }), []);
  const save = useCallback((next: Filter[]) => { setList(next); db.write("filters", { list: next }); }, []);
  const cur = () => db.read<Saved>("filters", { list: [] }).list;
  return {
    list,
    put: useCallback((f: Filter) => {
      const all = cur();
      save(all.some((x) => x.id === f.id) ? all.map((x) => (x.id === f.id ? f : x)) : [...all, f]);
    }, [save]),
    remove: useCallback((id: string) => save(cur().filter((x) => x.id !== id)), [save]),
    move: useCallback((id: string, by: -1 | 1) => save(moveWithin(cur(), id, by)), [save]),
    togglePin: useCallback((id: string) => save(cur().map((x) => {
      if (x.id !== id) return x;
      const { pinned, ...rest } = x;
      return pinned ? rest : { ...rest, pinned: true };
    })), [save]),
  };
}
export type FilterApi = ReturnType<typeof useSavedFilters>;

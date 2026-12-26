// Local storage for everything the app keeps, with the bookkeeping sync needs.
//
// Values live in localStorage as "planner:<key>". For keys that sync (days,
// the default week, palettes, the calendar list) we also remember when each
// was last changed here and whether that change still has to be uploaded.
// Saved task filters ("filters") sync too.
// Device-only keys (view, drag mode, calendar download caches) never sync.

const PREFIX = "planner:";
const META_KEY = "planner-sync:meta";

export const isSyncedKey = (k: string) =>
  /^(\d{4}-\d{2}-\d{2}|tpl-[0-6]|palettes|calendars|tags|filters|series|pomodoro|pomo-\d{4}-\d{2}-\d{2}|task-[a-z0-9]{1,32})$/.test(k);

export type Meta = { ts: number; dirty: boolean };
type MetaMap = Record<string, Meta>;

function loadMeta(): MetaMap {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) ?? "{}");
  } catch {
    return {};
  }
}
let meta: MetaMap = loadMeta();
const saveMeta = () => localStorage.setItem(META_KEY, JSON.stringify(meta));

type Listener = (keys: string[], fromRemote: boolean) => void;
const listeners = new Set<Listener>();
const emit = (keys: string[], fromRemote: boolean) => listeners.forEach((l) => l(keys, fromRemote));

/** Be told about changes; `fromRemote` is true when they came from another device. */
export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

type WriteHook = (key: string, before: unknown, after: unknown) => void;
let writeHook: WriteHook | null = null;
let clearHook: (() => void) | null = null;
/** For undo (see undo.ts): every change made here, with the value from before. */
export const onWrite = (fn: WriteHook) => { writeHook = fn; };
export const onClear = (fn: () => void) => { clearHook = fn; };

/** A change made on this device. */
export function write(key: string, value: unknown) {
  writeHook?.(key, read<unknown>(key, null), value);
  localStorage.setItem(PREFIX + key, JSON.stringify(value));
  if (isSyncedKey(key)) {
    // Strictly increasing per key, even if the clock goes backwards.
    const ts = Math.max(Date.now(), (meta[key]?.ts ?? 0) + 1);
    meta[key] = { ts, dirty: true };
    saveMeta();
  }
  emit([key], false);
}

// ---------- used by the sync engine ----------

export const getMeta = (key: string): Meta | undefined => meta[key];

/** Changes waiting to be uploaded. */
export function dirty(): { key: string; value: unknown; ts: number }[] {
  return Object.entries(meta)
    .filter(([, m]) => m.dirty)
    .map(([key, m]) => ({ key, value: read<unknown>(key, null), ts: m.ts }));
}

/** A newer value from another device. */
export function applyRemote(changes: { key: string; value: unknown; ts: number }[]) {
  if (changes.length === 0) return;
  for (const c of changes) {
    localStorage.setItem(PREFIX + c.key, JSON.stringify(c.value));
    meta[c.key] = { ts: c.ts, dirty: false };
  }
  saveMeta();
  emit(changes.map((c) => c.key), true);
}

/** Uploaded: clear the flag, unless the key changed again since. */
export function markClean(key: string, ts: number) {
  const m = meta[key];
  if (m && m.ts === ts) m.dirty = false;
  saveMeta();
}

/**
 * First sign-in on this device: queue everything here for upload, but as the
 * oldest possible version, so anything already in the account wins and only
 * what the account doesn't have yet gets uploaded.
 */
export function queueAllAsOldest() {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(PREFIX)) continue;
    const key = k.slice(PREFIX.length);
    if (isSyncedKey(key)) meta[key] = { ts: 1, dirty: true };
  }
  saveMeta();
}

/** Remove everything synced from this device (signing out with "remove my plans"). */
export function clearSynced() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX) && isSyncedKey(k.slice(PREFIX.length))) keys.push(k.slice(PREFIX.length));
  }
  keys.forEach((k) => localStorage.removeItem(PREFIX + k));
  meta = {};
  saveMeta();
  clearHook?.();
  emit(keys, true);
}

/** For tests. */
export function _reset() {
  meta = loadMeta();
}

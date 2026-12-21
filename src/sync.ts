// Sync between this device and the account.
//
// Each synced key (one day, one weekday of the default week, the palettes, the
// calendar list) is one row on the server. Rules:
//   - every local change is stamped with the time it was made;
//   - the newest stamp wins, per key, both here and on the server (put_kv
//     ignores an upload older than what it has);
//   - changes made offline are kept and uploaded when back online.
// So two devices editing different days never clash; editing the same day on
// two devices while offline keeps the later edit.

import * as db from "./db";

export type Row = { key: string; value: unknown; client_ts: number; server_ts: string };
export type Upload = { key: string; value: unknown; client_ts: number };

export interface Remote {
  /** Rows changed since `since` (server time), oldest first; every row when null. */
  pull(since: string | null): Promise<Row[]>;
  /** Upload; the server keeps whichever version of a key is newer. */
  push(rows: Upload[]): Promise<void>;
}

// Re-read a little before the cursor, so a write that committed late is not missed.
const OVERLAP_MS = 2 * 60 * 1000;
const back = (iso: string) => new Date(new Date(iso).getTime() - OVERLAP_MS).toISOString();

/** One round: download what changed, keep the newer side, upload what's left. Returns the new cursor. */
export async function syncOnce(remote: Remote, cursor: string | null): Promise<string | null> {
  const rows = await remote.pull(cursor ? back(cursor) : null);
  let next = cursor;
  const incoming: { key: string; value: unknown; ts: number }[] = [];
  for (const r of rows) {
    if (!next || r.server_ts > next) next = r.server_ts;
    if (!db.isSyncedKey(r.key)) continue;
    const mine = db.getMeta(r.key);
    // newer on the server (or new to this device): take it, even over an unsent local edit
    if (!mine || r.client_ts > mine.ts) incoming.push({ key: r.key, value: r.value, ts: r.client_ts });
  }
  db.applyRemote(incoming);

  const out = db.dirty();
  for (let i = 0; i < out.length; i += 200) {
    const chunk = out.slice(i, i + 200);
    await remote.push(chunk.map((d) => ({ key: d.key, value: d.value, client_ts: d.ts })));
    for (const d of chunk) db.markClean(d.key, d.ts);
  }
  return next;
}

// ---------- the running sync loop ----------

export type SyncStatus =
  | { state: "off" }
  | { state: "syncing"; last?: number }
  | { state: "synced"; last: number }
  | { state: "offline"; last?: number }
  | { state: "error"; message: string; last?: number };

type Options = {
  remote: Remote;
  userId: string;
  /** Call `poke` when the server says something changed; returns an unsubscribe. */
  listen?: (poke: () => void) => () => void;
  onStatus: (s: SyncStatus) => void;
};

const cursorKey = (uid: string) => `planner-sync:cursor:${uid}`;
const USER_KEY = "planner-sync:user";

/** Keep this device in sync until the returned stop function is called. */
export function startSync({ remote, userId, listen, onStatus }: Options) {
  // First time this account is used on this device: offer up local data,
  // but let anything already in the account win.
  if (localStorage.getItem(USER_KEY) !== userId) {
    db.queueAllAsOldest();
    localStorage.removeItem(cursorKey(userId));
    localStorage.setItem(USER_KEY, userId);
  }

  let stopped = false;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: number | undefined;

  const run = async () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    onStatus({ state: "syncing", last });
    try {
      const cursor = localStorage.getItem(cursorKey(userId));
      const next = await syncOnce(remote, cursor);
      if (next) localStorage.setItem(cursorKey(userId), next);
      last = Date.now();
      if (!stopped) onStatus({ state: "synced", last });
    } catch (err) {
      if (!stopped) {
        onStatus(
          navigator.onLine === false
            ? { state: "offline", last }
            : { state: "error", message: err instanceof Error ? err.message : String(err), last },
        );
      }
    } finally {
      running = false;
      if (again && !stopped) {
        again = false;
        void run();
      }
    }
  };

  /** Run soon, collapsing bursts (typing, dragging) into one round. */
  const soon = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };

  const offWrite = db.subscribe((_keys, fromRemote) => !fromRemote && soon(1500));
  const offListen = listen?.(() => soon(300));
  const onFocus = () => soon(200);
  window.addEventListener("focus", onFocus);
  window.addEventListener("online", onFocus);
  const interval = setInterval(run, 60_000);
  void run();

  return {
    now: () => void run(),
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(interval);
      offWrite();
      offListen?.();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    },
  };
}

/** Sign-out helper: forget which account this device belonged to. */
export function forgetAccount(userId: string) {
  localStorage.removeItem(cursorKey(userId));
  localStorage.removeItem(USER_KEY);
}

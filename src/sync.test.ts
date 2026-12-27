// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as db from "./db";
import { syncOnce, type Remote, type Row, type Upload } from "./sync";

/** Vitest's jsdom window. */
declare const jsdom: { window: Window };

/** An in-memory server with the same newest-wins rule as put_kv. */
function fakeServer() {
  const rows = new Map<string, Row>();
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString();
  const remote: Remote = {
    async pull(since) {
      return [...rows.values()].filter((r) => since == null || r.server_ts > since).sort((a, b) => (a.server_ts < b.server_ts ? -1 : 1));
    },
    async push(up: Upload[]) {
      for (const u of up) {
        const cur = rows.get(u.key);
        if (!cur || cur.client_ts < u.client_ts) rows.set(u.key, { ...u, server_ts: stamp() });
      }
    },
  };
  return { rows, remote };
}

/** Switch "device": each device is its own localStorage snapshot. */
function devices() {
  const stores: Record<string, Record<string, string>> = {};
  let current: string | null = null;
  const snapshot = () => {
    const s: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      s[k] = localStorage.getItem(k)!;
    }
    return s;
  };
  return (name: string) => {
    if (current) stores[current] = snapshot();
    localStorage.clear();
    for (const [k, v] of Object.entries(stores[name] ?? {})) localStorage.setItem(k, v);
    current = name;
    db._reset();
  };
}

const blk = (title: string) => [{ id: title, title, start: 540, end: 600, color: "0" }];

describe("sync", () => {
  beforeEach(() => {
    // Newer Node has a localStorage of its own (undefined without a flag) that hides jsdom's
    vi.stubGlobal("localStorage", jsdom.window.localStorage);
    localStorage.clear();
    db._reset();
  });

  it("uploads local edits and downloads them on another device", async () => {
    const { remote } = fakeServer();
    const use = devices();
    use("pc");
    db.write("2026-12-21", blk("Gym"));
    db.write("palettes", { active: "ocean", custom: [] });
    db.write("view", "week"); // device-only, never uploaded
    await syncOnce(remote, null);
    expect(db.dirty()).toEqual([]);

    use("phone");
    await syncOnce(remote, null);
    expect(db.read("2026-12-21", [])).toEqual(blk("Gym"));
    expect(db.read("palettes", null)).toEqual({ active: "ocean", custom: [] });
    expect(db.read("view", null)).toBeNull();
  });

  it("newest edit of the same day wins, on both devices", async () => {
    const { remote, rows } = fakeServer();
    const use = devices();
    use("pc");
    db.write("2026-12-21", blk("Old"));
    await syncOnce(remote, null);
    use("phone");
    await syncOnce(remote, null);

    // both edit offline; the phone's edit is later
    use("pc");
    db.write("2026-12-21", blk("From PC"));
    await new Promise((r) => setTimeout(r, 5));
    use("phone");
    db.write("2026-12-21", blk("From phone"));

    await syncOnce(remote, null); // phone uploads first
    use("pc");
    await syncOnce(remote, null); // pc's older edit loses, even uploaded second
    expect(db.read("2026-12-21", [])).toEqual(blk("From phone"));
    expect((rows.get("2026-12-21")!.value as { title: string }[])[0].title).toBe("From phone");
  });

  it("edits to different days both survive", async () => {
    const { remote } = fakeServer();
    const use = devices();
    use("pc");
    db.write("2026-12-21", blk("Mon on PC"));
    use("phone");
    db.write("2026-12-22", blk("Tue on phone"));
    await syncOnce(remote, null);
    use("pc");
    await syncOnce(remote, null);
    use("phone");
    await syncOnce(remote, null);
    for (const d of ["pc", "phone"]) {
      use(d);
      expect(db.read("2026-12-21", [])).toEqual(blk("Mon on PC"));
      expect(db.read("2026-12-22", [])).toEqual(blk("Tue on phone"));
    }
  });

  it("first sign-in keeps the account's version but uploads what it lacks", async () => {
    const { remote } = fakeServer();
    const use = devices();
    use("pc");
    db.write("2026-12-21", blk("Account Monday"));
    await syncOnce(remote, null);

    use("phone"); // was used signed out
    db.write("2026-12-21", blk("Phone Monday"));
    db.write("2026-12-23", blk("Phone Wednesday"));
    db.queueAllAsOldest();
    await syncOnce(remote, null);
    expect(db.read("2026-12-21", [])).toEqual(blk("Account Monday"));

    use("pc");
    await syncOnce(remote, null);
    expect(db.read("2026-12-23", [])).toEqual(blk("Phone Wednesday"));
  });

  it("an edit made while uploading is not lost", async () => {
    const { remote } = fakeServer();
    db.write("2026-12-21", blk("A"));
    const slow: Remote = {
      pull: remote.pull,
      async push(up) {
        db.write("2026-12-21", blk("B")); // user keeps editing mid-upload
        await remote.push(up);
      },
    };
    await syncOnce(slow, null);
    expect(db.dirty().map((d) => d.key)).toEqual(["2026-12-21"]);
    await syncOnce(remote, null);
    expect(db.dirty()).toEqual([]);
  });
});

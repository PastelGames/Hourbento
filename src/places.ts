// Places on tasks and blocks: searching for one, arrive and leave alerts, and
// travel times. Search, alerts and travel times come from Apple (MapKit and
// iOS's own location alerts), so they only work in the iPhone and iPad app.
// Places themselves sync, and ones used before can be picked on any device.

import * as db from "./db";
import type { Block } from "./engine";
import { isIOS, isTauri } from "./platform";
import { addDays, dateKey } from "./store";
import type { Task } from "./tasks";
import { silently } from "./undo";

export type Place = {
  /** What it's called: "Home", "Whole Foods". */
  name: string;
  address?: string;
  /** Missing when it was only typed; the phone looks a task's place up (see usePlaceAlerts). */
  lat?: number;
  lng?: number;
};
export type Located = Place & { lat: number; lng: number };

export type TaskPlace = Place & {
  on: "arrive" | "leave";
  /** How near counts, in metres. */
  within?: number;
};

export const WITHIN = 150;

export type TravelMode = "drive" | "walk" | "transit";
/** How a block's travel time was estimated, so it can be kept up to date. `from` missing: where you are. */
export type Trip = { mode: TravelMode; from?: Located };

export const isLocated = (p?: Place): p is Located => p?.lat !== undefined && p.lng !== undefined;
/** Same spot, to about 10 metres. */
export const spotKey = (p: Located) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

// ---------- the phone ----------

export const hasPlaces = () => isTauri() && isIOS();

async function call<T>(command: string, payload?: object): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(`plugin:places|${command}`, payload && { payload });
}

export type LocationStatus = { location: "granted" | "denied" | "prompt"; precise: boolean };
export const locationStatus = () => call<LocationStatus>("status");
/** Asks the first time. */
export const allowLocation = () => call<LocationStatus>("allow");
export const whereIAm = () => call<Located>("here");
export const searchPlaces = async (query: string) => (await call<{ places: Located[] }>("search", { query })).places;
export const watchPlaces = (alerts: PlaceAlert[]) => call<{ watching: number }>("watch", { alerts });

/** Travel is planned in 5-minute steps, rounded up. */
export const roundTravel = (minutes: number) => Math.max(5, Math.ceil(minutes / 5) * 5);

const spot = (p?: Located) => p && { lat: p.lat, lng: p.lng };

/** Minutes to get to a block in time and back after it, for a block on `day`. */
export async function estimate(place: Located, trip: Trip, day: string, start: number, end: number, now = Date.now()) {
  const [y, m, d] = day.split("-").map(Number);
  const at = (min: number) => new Date(y, m - 1, d, 0, min).getTime();
  // Apple only looks ahead
  const when = (k: "arrive" | "depart", min: number) => (at(min) > now ? { [k]: at(min) } : {});
  const there = await call<{ minutes: number }>("eta", { from: spot(trip.from), to: spot(place), mode: trip.mode, ...when("arrive", start) });
  const back = await call<{ minutes: number }>("eta", { from: spot(place), to: spot(trip.from), mode: trip.mode, ...when("depart", end) });
  return { travel: roundTravel(there.minutes), travelBack: roundTravel(back.minutes) };
}

// ---------- alerts ----------

export type PlaceAlert = { title: string; body: string; lat: number; lng: number; radius: number; on: "arrive" | "leave" };

/**
 * The alerts for tasks with a place. Tasks at the same place share one, since
 * iOS only watches 20. One due later isn't watched until the day before: the
 * phone is only told when the app is open, so waiting for the day itself would
 * miss it if the app isn't opened first.
 */
export function placeAlerts(tasks: Task[], now = new Date()): PlaceAlert[] {
  const soon = dateKey(addDays(now, 1));
  const groups = new Map<string, Task[]>();
  for (const t of tasks) {
    if (t.done || !t.place || !isLocated(t.place) || (t.due && t.due > soon)) continue;
    const key = `${t.place.on}:${t.place.within ?? WITHIN}:${spotKey(t.place)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.values()].map((list) => {
    list.sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || (a.priority ?? 4) - (b.priority ?? 4) || a.created - b.created);
    const p = list[0].place as TaskPlace & Located;
    const where = `${p.on === "arrive" ? "Arriving at" : "Leaving"} ${p.name}`;
    const names = list.slice(0, 4).map((t) => t.title).join(", ") + (list.length > 4 ? ", …" : "");
    return {
      title: list.length === 1 ? list[0].title : `${list.length} tasks · ${where}`,
      body: list.length === 1 ? where : names,
      lat: p.lat, lng: p.lng, radius: p.within ?? WITHIN, on: p.on,
    };
  });
}

// ---------- places used before ----------

/** Places already on tasks and blocks, most used first. */
export function knownPlaces(): Located[] {
  const seen = new Map<string, { place: Located; n: number }>();
  const add = (p?: Place) => {
    if (!isLocated(p)) return;
    const key = `${p.name.toLowerCase()}@${spotKey(p)}`;
    const cur = seen.get(key);
    if (cur) cur.n++;
    else seen.set(key, { n: 1, place: { name: p.name, ...(p.address ? { address: p.address } : {}), lat: p.lat, lng: p.lng } });
  };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) ?? "";
    if (k.startsWith("planner:task-")) add(db.read<Partial<Task> | null>(k.slice(8), null)?.place);
    else if (/^planner:\d{4}-\d{2}-\d{2}$/.test(k)) {
      for (const b of db.read<Block[]>(k.slice(8), [])) { add(b.place); add(b.trip?.from); }
    }
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).map((x) => x.place);
}

/** Places whose name or address has every word typed. */
export function matchPlaces(places: Located[], typed: string): Located[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return places.filter((p) => words.every((w) => `${p.name} ${p.address ?? ""}`.toLowerCase().includes(w)));
}

// ---------- keeping travel times up to date ----------

const REFRESH_HOURS = 4;

/** Blocks on `day` still to come in the next few hours, whose travel time was estimated. */
export const tripsToRefresh = (blocks: Block[], nowMin: number) =>
  blocks.filter((b) => b.trip && isLocated(b.place) && b.start > nowMin && b.start - nowMin <= REFRESH_HOURS * 60).slice(0, 5);

/** Estimate today's coming trips again, with the traffic as it is now. Changes only the travel time. */
export async function refreshTrips(now = new Date()) {
  const day = dateKey(now);
  const todo = tripsToRefresh(db.read<Block[]>(day, []), now.getHours() * 60 + now.getMinutes());
  if (!todo.length) return;
  const granted = (await locationStatus()).location === "granted";
  for (const b of todo) {
    if (!b.trip!.from && !granted) continue; // don't ask for the location out of the blue
    const t = await estimate(b.place!, b.trip!, day, b.start, b.end).catch(() => null);
    if (!t) continue;
    // read again: the plan may have changed while waiting
    const blocks = db.read<Block[]>(day, []);
    const cur = blocks.find((x) => x.id === b.id);
    if (!cur || cur.start !== b.start || cur.end !== b.end || JSON.stringify([cur.trip, cur.place]) !== JSON.stringify([b.trip, b.place])) continue;
    const next = { ...cur, ...(cur.travel ? { travel: t.travel } : {}), ...(cur.travelBack ? { travelBack: t.travelBack } : {}) };
    if (next.travel === cur.travel && next.travelBack === cur.travelBack) continue;
    silently(() => db.write(day, blocks.map((x) => (x.id === b.id ? next : x))));
  }
}

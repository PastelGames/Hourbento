// One direction at a time for the week view: a swipe or wheel gesture scrolls
// either sideways or up and down, never both. Sideways tweens and settles on a
// day; up and down is free, with inertia and a small bounce at the ends.
// Browsers can't lock a two-way scroller, so this does the scrolling itself.

import { useEffect, type RefObject } from "react";

export type Axis = "x" | "y";

const GESTURE_GAP = 150; // ms without wheel events: the next one starts a new gesture
const SWITCH_PX = 24; // this much clearly the other way changes direction mid-gesture
const SLOP = 8; // same as a tap's slop in the timeline
const FLING_TAU = 325; // ms; how long a vertical flick keeps gliding
const TWEEN_TAU = 90; // ms; how quickly sideways scrolling eases to a day
const MAX_BOUNCE = 80; // px
const SPRING = 0.012; // per ms; how quickly the bounce comes back

export type WheelLock = { axis: Axis; at: number; off: number };

/** Which way a wheel event scrolls, given the gesture so far (null: none yet). */
export function lockWheel(prev: WheelLock | null, dx: number, dy: number, now: number): WheelLock {
  const x = Math.abs(dx), y = Math.abs(dy);
  const main: Axis = x > y ? "x" : "y";
  if (!prev || now - prev.at > GESTURE_GAP) return { axis: main, at: now, off: 0 };
  const [on, off] = prev.axis === "x" ? [x, y] : [y, x];
  // A new swipe can start while the last one still coasts, with no gap between
  // them, so enough movement clearly the other way switches over.
  const acc = off > on * 2 ? prev.off + off : 0;
  return acc >= SWITCH_PX ? { axis: main, at: now, off: 0 } : { axis: prev.axis, at: now, off: acc };
}

/** One step of easing towards `target`, whatever the frame rate. */
export const easeTo = (pos: number, target: number, dt: number, tau: number) =>
  target - (target - pos) * Math.exp(-dt / tau);

/** Pulling `px` past an end moves the page less and less. */
export const rubber = (px: number) => Math.sign(px) * MAX_BOUNCE * (1 - 1 / ((Math.abs(px) * 0.55) / MAX_BOUNCE + 1));

/** One step of a spring back to 0 that doesn't wobble. */
export function springStep(x: number, v: number, dt: number) {
  const b = v + SPRING * x;
  const e = Math.exp(-SPRING * dt);
  return { x: (x + b * dt) * e, v: (b - SPRING * (x + b * dt)) * e };
}

/** Where a sideways swipe lands: the nearest day, or at least the next one after a flick (v in px/ms). */
export function snapDay(stops: number[], from: number, v: number): number {
  if (!stops.length) return from;
  const nearest = (p: number) => stops.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a));
  const to = nearest(from + v * 200);
  if (v > 0.3 && to <= from) return stops.find((s) => s > from) ?? to;
  if (v < -0.3 && to >= from) return [...stops].reverse().find((s) => s < from) ?? to;
  return to;
}

/** `busy`: something is being dragged, so leave the scrolling alone. */
export function useAxisScroll(ref: RefObject<HTMLElement | null>, enabled: boolean, busy: () => boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");

    const get = (a: Axis) => (a === "x" ? el.scrollLeft : el.scrollTop);
    const set = (a: Axis, v: number) => { if (a === "x") el.scrollLeft = v; else el.scrollTop = v; };
    const max = (a: Axis) => (a === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight);
    const clampTo = (a: Axis, v: number) => Math.max(0, Math.min(max(a), v));

    // ---------- bounce at the top and bottom: the content shifts by -over ----------
    let over = 0, overV = 0, overLast = 0, overRaf = 0;
    const showOver = (px: number) => {
      over = px;
      const content = el.firstElementChild as HTMLElement | null;
      if (content) content.style.transform = px ? `translateY(${-px}px)` : "";
    };
    const springTick = (now: number) => {
      const s = springStep(over, overV, Math.max(0, now - overLast));
      overLast = now;
      overV = s.v;
      const done = Math.abs(s.x) < 0.3 && Math.abs(s.v) < 0.02;
      showOver(done ? 0 : Math.max(-MAX_BOUNCE, Math.min(MAX_BOUNCE, s.x)));
      overRaf = done ? 0 : requestAnimationFrame(springTick);
    };
    const stopSpring = () => { cancelAnimationFrame(overRaf); overRaf = 0; overV = 0; };
    const spring = (v?: number) => {
      if (still.matches) { stopSpring(); showOver(0); return; }
      if (v !== undefined) overV = v;
      if (overRaf) return;
      overLast = performance.now();
      overRaf = requestAnimationFrame(springTick);
    };

    // ---------- gliding ----------
    // pos is kept here because the browser rounds what it's given; seen is what it rounded to
    let glide: { axis: Axis; pos: number; seen: number; target: number; tau: number; last: number } | null = null;
    let raf = 0;
    const stop = () => { cancelAnimationFrame(raf); glide = null; };
    const tick = (now: number) => {
      const g = glide;
      if (!g) return;
      // a drag, the scrollbar or the keyboard took over
      if (busy() || Math.abs(get(g.axis) - g.seen) > 2) return stop();
      const dt = Math.max(0, now - g.last);
      const next = easeTo(g.pos, g.target, dt, g.tau);
      g.last = now;
      const end = clampTo(g.axis, next);
      if (end !== next) {
        // a flick ran into the top or bottom: bounce with the speed it had left
        set(g.axis, end);
        const v = (g.target - next) / g.tau;
        stop();
        spring(v);
        return rest();
      }
      g.pos = next;
      const done = Math.abs(g.target - next) < 0.5;
      set(g.axis, done ? g.target : next);
      g.seen = get(g.axis);
      if (!done) raf = requestAnimationFrame(tick);
      else { glide = null; if (g.axis === "y") rest(); }
    };
    const glideTo = (axis: Axis, target: number, tau: number) => {
      if (still.matches) { stop(); set(axis, clampTo(axis, target)); return; }
      if (glide?.axis === axis) { Object.assign(glide, { target, tau }); return; }
      stop();
      const pos = get(axis);
      glide = { axis, pos, seen: pos, target, tau, last: performance.now() };
      raf = requestAnimationFrame(tick);
    };

    /** Scroll positions with a day right beside the hour labels. */
    const stops = () => {
      const edge = el.querySelector(".gutter")?.getBoundingClientRect().right ?? 0;
      return [...el.querySelectorAll(".col")].map((c) => clampTo("x", c.getBoundingClientRect().left - edge + el.scrollLeft));
    };
    const settle = (from: number, v = 0) => {
      const to = snapDay(stops(), from, v);
      if (Math.abs(to - get("x")) >= 1) glideTo("x", to, TWEEN_TAU);
      else if (glide?.axis === "x") stop();
    };
    /** Scrolling ended: if it left the week between two days, finish the tween. */
    const rest = () => { if (!busy() && !pan) settle(get("x")); };

    // ---------- mouse wheel and trackpad ----------
    let lock: WheelLock | null = null;
    let idle = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return stop(); // pinch zoom, see hourZoom.ts
      e.preventDefault();
      if (busy()) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      let dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (e.shiftKey && !dx) [dx, dy] = [dy, 0]; // Shift + wheel goes sideways
      lock = lockWheel(lock, dx, dy, e.timeStamp);
      const { axis } = lock;
      clearTimeout(idle);
      idle = window.setTimeout(() => { if (glide?.axis === "x") settle(glide.target); else if (!glide) rest(); }, GESTURE_GAP);
      const d = axis === "x" ? dx : dy;
      if (!d) return;
      const want = (glide?.axis === axis ? glide.target : get(axis)) + d;
      const to = clampTo(axis, want);
      if (axis === "x") return glideTo("x", to, TWEEN_TAU);
      // a trackpad brings its own inertia; only a mouse wheel's big steps need smoothing
      glideTo("y", to, Math.abs(d) < 50 ? 12 : 60);
      if (to !== want && !still.matches) {
        showOver(over + (want - to) * 0.2 * (1 - Math.min(1, Math.abs(over) / MAX_BOUNCE)));
        spring();
      }
    };

    // ---------- touch ----------
    let pan: { id: number; axis: Axis | null; x: number; y: number; from: number; trail: { t: number; p: number }[] } | null = null;
    let swallowClick = false;
    const down = (e: PointerEvent) => {
      swallowClick = false;
      const flying = !!glide;
      stop();
      if (e.pointerType === "mouse") return;
      if (!e.isPrimary) { pan = null; spring(); return; } // a second finger: not a swipe
      pan = { id: e.pointerId, axis: null, x: e.clientX, y: e.clientY, from: 0, trail: [] };
      // touching a gliding week stops it, and shouldn't also tap what's under the finger
      if (flying) { swallowClick = true; e.stopPropagation(); }
    };
    const move = (e: PointerEvent) => {
      if (!pan || e.pointerId !== pan.id) return;
      if (busy()) { pan = null; return; }
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (!pan.axis) {
        if (Math.hypot(dx, dy) <= SLOP) return;
        pan.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        // count from here, so it doesn't jump by the slop
        pan.x = e.clientX; pan.y = e.clientY; pan.from = get(pan.axis);
      }
      const p = pan.axis === "x" ? e.clientX : e.clientY;
      const want = pan.from - (p - (pan.axis === "x" ? pan.x : pan.y));
      const to = clampTo(pan.axis, want);
      set(pan.axis, to);
      if (pan.axis === "y" && !still.matches) { stopSpring(); showOver(rubber(want - to)); }
      pan.trail.push({ t: e.timeStamp, p });
      while (pan.trail.length > 2 && e.timeStamp - pan.trail[0].t > 100) pan.trail.shift();
    };
    const up = (e: PointerEvent) => {
      if (!pan || e.pointerId !== pan.id) return;
      const { axis, trail } = pan;
      pan = null;
      const a = trail[0], b = trail[trail.length - 1];
      // px per ms; none if it was held still before letting go
      const v = axis && e.type !== "pointercancel" && trail.length > 1 && b.t > a.t && e.timeStamp - b.t <= 60
        ? -(b.p - a.p) / (b.t - a.t) : 0;
      if (axis === "x") return settle(get("x"), v);
      if (over) spring();
      else if (Math.abs(v) > 0.05) return glideTo("y", get("y") + v * FLING_TAU, FLING_TAU);
      rest();
    };
    const click = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("click", click, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      stop();
      stopSpring();
      showOver(0);
      clearTimeout(idle);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("click", click, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}

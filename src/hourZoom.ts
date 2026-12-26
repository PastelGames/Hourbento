// Pinch to zoom the hours: taller for detail, shorter to see more of the day.
// Kept per device, like the view.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export const DEFAULT_HOUR = 64;
const MIN_HOUR = 48; // half an hour still fits a line of text
const MAX_HOUR = 192;
const KEY = "planner:hour-px";

/** Px per hour within the limits; anything unreadable is the default. */
export const clampHour = (px: number) => (px > 0 ? Math.min(MAX_HOUR, Math.max(MIN_HOUR, px)) : DEFAULT_HOUR);

/** Safari's trackpad pinch (the Mac app); other browsers send Ctrl + wheel. */
type GestureEvent = UIEvent & { scale: number; clientY: number };

/**
 * `start` is asked before a pinch: false when something is being dragged.
 * The time under the fingers stays under them.
 */
export function useHourZoom(ref: RefObject<HTMLElement | null>, start: () => boolean) {
  const [hourPx, setHourPx] = useState(() => clampHour(Number(localStorage.getItem(KEY))));
  const [zooming, setZooming] = useState(false);
  const now = useRef(hourPx);
  const ask = useRef(start);
  ask.current = start;
  // the time (in hours) to keep at a height on screen
  const anchor = useRef<{ hour: number; y: number } | null>(null);

  const top = () => ref.current?.querySelector(".col")?.getBoundingClientRect().top ?? 0;
  const hold = () => {
    const a = anchor.current;
    if (a && ref.current) ref.current.scrollTop += top() + a.hour * now.current - a.y;
  };
  useLayoutEffect(hold, [hourPx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(KEY, String(Math.round(hourPx))), 300);
    return () => clearTimeout(t);
  }, [hourPx]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: number | null = null; // px per hour when the pinch started; null when not pinching
    let dist = 1;
    let idle = 0;

    const begin = (y: number) => {
      from = now.current;
      anchor.current = { hour: (y - top()) / from, y };
      setZooming(true);
    };
    const zoom = (px: number, y: number) => {
      anchor.current!.y = y;
      const next = clampHour(px);
      if (next === now.current) return hold();
      now.current = next;
      setHourPx(next);
    };
    const end = () => { from = null; anchor.current = null; setZooming(false); };

    const spread = (t: TouchList) => Math.max(20, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY));
    const middle = (t: TouchList) => (t[0].clientY + t[1].clientY) / 2;
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) { if (from !== null) end(); return; }
      if (!ask.current()) return;
      if (e.cancelable) e.preventDefault();
      dist = spread(e.touches);
      begin(middle(e.touches));
    };
    const touchMove = (e: TouchEvent) => {
      if (from === null || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      zoom((from * spread(e.touches)) / dist, middle(e.touches));
    };
    const touchEnd = () => { if (from !== null) end(); };

    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (from === null) { if (!ask.current()) return; begin(e.clientY); }
      // a mouse wheel's steps are much bigger than a trackpad's
      zoom(now.current * Math.exp(-Math.max(-25, Math.min(25, e.deltaY)) * 0.01), e.clientY);
      clearTimeout(idle);
      idle = window.setTimeout(end, 200);
    };

    const gestureStart = (ev: Event) => {
      const e = ev as GestureEvent;
      e.preventDefault();
      if (ask.current()) begin(e.clientY);
    };
    const gestureChange = (ev: Event) => {
      const e = ev as GestureEvent;
      e.preventDefault();
      if (from !== null) zoom(from * e.scale, e.clientY);
    };
    const trackpad = navigator.maxTouchPoints === 0; // phones send these next to touches

    el.addEventListener("touchstart", touchStart, { passive: false });
    el.addEventListener("touchmove", touchMove, { passive: false });
    el.addEventListener("touchend", touchEnd);
    el.addEventListener("touchcancel", touchEnd);
    el.addEventListener("wheel", wheel, { passive: false });
    if (trackpad) {
      el.addEventListener("gesturestart", gestureStart);
      el.addEventListener("gesturechange", gestureChange);
      el.addEventListener("gestureend", touchEnd);
    }
    return () => {
      clearTimeout(idle);
      el.removeEventListener("touchstart", touchStart);
      el.removeEventListener("touchmove", touchMove);
      el.removeEventListener("touchend", touchEnd);
      el.removeEventListener("touchcancel", touchEnd);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gestureStart);
      el.removeEventListener("gesturechange", gestureChange);
      el.removeEventListener("gestureend", touchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { hourPx, zooming };
}

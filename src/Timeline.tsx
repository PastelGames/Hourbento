import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyEdit, snap, type Block, type EditKind, type Mode } from "./engine";
import { COLORS, fmtTime, newId } from "./store";

const HOUR_PX = 64;
const PX_PER_MIN = HOUR_PX / 60;
const SNAP = 15;
const LONG_PRESS_MS = 280;
const TAP_SLOP = 8;
const EDGE = 48; // auto-scroll zone, px

type Drag = {
  kind: EditKind | "create";
  id: string;
  pointerId: number;
  startContentY: number;
  startX: number;
  startClientY: number;
  lastClientY: number;
  snapshot: Block[];
  armed: boolean; // false while waiting for a touch long-press
  moved: boolean;
  timer?: number;
  shift: boolean;
  alt: boolean;
};

type Props = {
  blocks: Block[];
  mode: Mode;
  isToday: boolean;
  onChange: (b: Block[]) => void;
  onOpen: (id: string) => void;
};

/** Side-by-side lanes for blocks that overlap (only happens in free mode). */
function lanes(blocks: Block[]) {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, { lane: number; of: number }>();
  let cluster: Block[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const b of cluster) out.get(b.id)!.of = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const b of sorted) {
    if (b.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((e) => e <= b.start);
    if (lane === -1) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = b.end;
    out.set(b.id, { lane, of: 1 });
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.end);
  }
  flush();
  return out;
}

export function Timeline({ blocks, mode, isToday, onChange, onOpen }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Block[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [now, setNow] = useState(() => minutesNow());

  const shown = preview ?? blocks;
  const layout = useMemo(() => lanes(shown), [shown]);

  useEffect(() => {
    const t = setInterval(() => setNow(minutesNow()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Start scrolled to an hour before now (or 8am).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, ((isToday ? now : 9 * 60) - 60) * PX_PER_MIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isToday]);

  const contentY = (clientY: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    return clientY - r.top;
  };

  const effectiveMode = (d: Drag): Mode => (d.shift ? "shrink" : d.alt ? "free" : mode);

  const update = () => {
    const d = drag.current;
    if (!d || !d.armed) return;
    const dy = contentY(d.lastClientY) - d.startContentY;
    if (Math.abs(d.lastClientY - d.startClientY) > 3) d.moved = true;
    if (d.kind === "create") {
      const a = snap(d.startContentY / PX_PER_MIN, SNAP);
      const b = snap(contentY(d.lastClientY) / PX_PER_MIN, SNAP);
      const start = clamp(Math.min(a, b), 0, 24 * 60 - SNAP);
      const end = clamp(Math.max(a, b, start + SNAP), SNAP, 24 * 60);
      const draft: Block = { id: d.id, title: "", start, end, color: pickColor(d.snapshot) };
      setPreview([...d.snapshot, draft]);
      return;
    }
    const delta = snap(dy / PX_PER_MIN, SNAP);
    setPreview(applyEdit(d.snapshot, { kind: d.kind, id: d.id, delta }, effectiveMode(d)));
  };

  // Auto-scroll while dragging near the top/bottom edge.
  useEffect(() => {
    if (!activeId) return;
    let raf = 0;
    const tick = () => {
      const d = drag.current;
      const el = scrollRef.current;
      if (d?.armed && el) {
        const r = el.getBoundingClientRect();
        let v = 0;
        if (d.lastClientY < r.top + EDGE) v = -Math.ceil((r.top + EDGE - d.lastClientY) / 6);
        else if (d.lastClientY > r.bottom - EDGE) v = Math.ceil((d.lastClientY - (r.bottom - EDGE)) / 6);
        if (v) {
          el.scrollTop += v;
          update();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, mode]);

  // Block page scroll on touch once a drag is armed (must be non-passive).
  useEffect(() => {
    const el = scrollRef.current!;
    const stop = (e: TouchEvent) => {
      if (drag.current?.armed) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);

  const begin = (e: React.PointerEvent, kind: Drag["kind"], id: string) => {
    if (e.button !== 0 || drag.current) return;
    e.stopPropagation();
    const touch = e.pointerType === "touch";
    // On touch, moving a block (or creating one) needs a long-press so the
    // timeline can still scroll. Resize handles respond immediately.
    const needsHold = touch && kind !== "resize-start" && kind !== "resize-end";
    const d: Drag = {
      kind,
      id,
      pointerId: e.pointerId,
      startContentY: contentY(e.clientY),
      startX: e.clientX,
      startClientY: e.clientY,
      lastClientY: e.clientY,
      snapshot: blocks,
      armed: !needsHold,
      moved: false,
      shift: e.shiftKey,
      alt: e.altKey,
    };
    if (needsHold) {
      d.timer = window.setTimeout(() => {
        d.armed = true;
        navigator.vibrate?.(10);
        setActiveId(id);
        update();
      }, LONG_PRESS_MS);
    } else {
      setActiveId(id);
      if (kind === "create") update();
    }
    drag.current = d;
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.armed) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startClientY) > TAP_SLOP) {
          clearTimeout(d.timer);
          drag.current = null; // it was a scroll
        }
        return;
      }
      e.preventDefault();
      d.lastClientY = e.clientY;
      d.shift = e.shiftKey;
      d.alt = e.altKey;
      update();
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      clearTimeout(d.timer);
      drag.current = null;
      setActiveId(null);
      if (e.type === "pointercancel") {
        setPreview(null);
        return;
      }
      if (d.kind === "create") {
        if (!d.armed) {
          setPreview(null);
          return;
        }
        let next = preview ?? d.snapshot;
        if (!d.moved) {
          // a click: make a one-hour block at that slot
          const start = clamp(Math.floor(d.startContentY / PX_PER_MIN / 30) * 30, 0, 23 * 60);
          next = [...d.snapshot, { id: d.id, title: "", start, end: start + 60, color: pickColor(d.snapshot) }];
        }
        onChange(next);
        setPreview(null);
        onOpen(d.id);
        return;
      }
      if (d.moved && preview) onChange(preview);
      else if (!d.moved && d.kind === "move") onOpen(d.id); // a tap opens the editor
      setPreview(null);
    };
    const key = (e: KeyboardEvent) => {
      const d = drag.current;
      if (!d?.armed) return;
      if (e.key === "Escape") {
        drag.current = null;
        setActiveId(null);
        setPreview(null);
        return;
      }
      d.shift = e.shiftKey;
      d.alt = e.altKey;
      update();
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
    };
  });

  return (
    <div className="scroll" ref={scrollRef}>
      <div className="grid" ref={gridRef} style={{ height: 24 * HOUR_PX }}
        onPointerDown={(e) => begin(e, "create", newId())}>
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className="hour" style={{ top: h * HOUR_PX, height: HOUR_PX }}>
            <span className="hour-label">{h === 0 ? "" : fmtTime(h * 60).replace(":00", "")}</span>
          </div>
        ))}
        {isToday && (
          <div className="now" style={{ top: now * PX_PER_MIN }}>
            <span className="now-dot" />
          </div>
        )}
        <div className="lane-area">
          {shown.map((b) => {
            const l = layout.get(b.id) ?? { lane: 0, of: 1 };
            const h = (b.end - b.start) * PX_PER_MIN;
            const active = b.id === activeId;
            return (
              <div key={b.id}
                className={`block c-${b.color}${active ? " active" : ""}${h < 34 ? " tiny" : ""}`}
                style={{
                  top: b.start * PX_PER_MIN,
                  height: h,
                  left: `${(l.lane / l.of) * 100}%`,
                  width: `calc(${100 / l.of}% - 4px)`,
                }}
                onPointerDown={(e) => begin(e, "move", b.id)}>
                <div className="handle top" onPointerDown={(e) => begin(e, "resize-start", b.id)} />
                <div className="block-body">
                  <span className="block-title">{b.title || "Untitled"}</span>
                  <span className="block-time">{fmtTime(b.start)} – {fmtTime(b.end)}</span>
                </div>
                <div className="handle bottom" onPointerDown={(e) => begin(e, "resize-end", b.id)} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function minutesNow() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function pickColor(existing: Block[]) {
  return COLORS[existing.length % COLORS.length];
}

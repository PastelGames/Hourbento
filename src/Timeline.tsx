import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { acrossDays, applyEdit, insertBlock, moveGroup, snap, type Block, type EditKind, type Mode, type Wall } from "./engine";
import type { DayEvent } from "./calendar";
import { openUrl } from "./platform";
import { colorVars, usePalette, type Palette } from "./palette";
import { blockTasks, byDue, pastDayLabel, type Task } from "./tasks";
import { useAxisScroll } from "./axisScroll";
import { useHourZoom } from "./hourZoom";
import { Check, TASK_MIME } from "./TaskRow";
import { TaskChip } from "./TaskChip";
import { DropMenu, type DropChoice } from "./DropMenu";
import { DueGroup } from "./DueGroup";
import { lanes, markSpot, type Span } from "./lanes";
import { dateKey, fmtTime, newId, type DayUpdates } from "./store";

export type { DayEvent };

const SNAP = 15;
const TASK_PX = 20; // a due task is one thin line, however far the hours are zoomed
const TITLE_PX = 32; // about how far down a block its title reaches
const LONG_PRESS_MS = 280;
const TAP_SLOP = 8;
const EDGE = 48; // auto-scroll zone, px

export type Day = { date: Date; key: string; blocks: Block[]; events: DayEvent[] };

type Drag = {
  kind: EditKind | "create" | "select"; // select: a box dragged over empty time
  id: string;
  day: number; // column the drag started in
  cur: number; // column under the pointer (moves only)
  pointerId: number;
  startContentY: number;
  startX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  armed: boolean; // false while waiting for a touch long-press
  moved: boolean;
  timer?: number;
  shift: boolean;
  alt: boolean;
  mod: boolean; // pressed with Shift, Ctrl or Cmd: a click selects
  group?: ReadonlySet<string>; // the selected blocks, when one of them is dragged
  base?: ReadonlySet<string> | null; // what was selected before the box
  task?: string; // pressed on this task's title: a tap opens the task, not the block
};

type Props = {
  days: Day[];
  /** The days after those, off screen: blocks pushed past midnight can end up there. */
  later: Day[];
  mode: Mode;
  week: boolean;
  onChange: (u: DayUpdates) => void;
  onOpen: (key: string, id: string) => void;
  onOpenEvent: (e: DayEvent) => void;
  onPickDay?: (d: Date) => void;
  tasks?: Record<string, Task>;
  /** Show due tasks (in the all-day row and at their times). Checklists in blocks always show. */
  showDue?: boolean;
  onToggleTask?: (id: string) => void;
  /** The selected blocks; null when not selecting. */
  selected: ReadonlySet<string> | null;
  onSelect: (ids: ReadonlySet<string> | null) => void;
  /** A task on the plan was tapped. */
  onOpenTask?: (id: string) => void;
  /** Make a task due on a day at a time (minutes from midnight). */
  onSetTaskTime?: (id: string, key: string, time: number) => void;
};

/** Where a dragged task is: the time under it, and the block if it's over one. */
type DropSpot = { day: number; start: number; blockId?: string };

type Timed = Span & { ev: DayEvent };

/** Timed calendar events as minute spans on one day, clipped at midnight. */
export function timedFor(day: Day): Timed[] {
  const dayStart = new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate()).getTime();
  return day.events
    .filter((e) => !e.allDay)
    .map((ev) => {
      const start = clamp(Math.round((ev.start.getTime() - dayStart) / 60000), 0, 24 * 60);
      const end = clamp(Math.round((ev.end.getTime() - dayStart) / 60000), 0, 24 * 60);
      return { ev, id: `cal:${ev.id}`, start, end: Math.max(end, start + 15) };
    });
}

/** The days that differ from before. */
const changes = (days: Day[], next: Block[][]): DayUpdates =>
  Object.fromEntries(days.flatMap((x, i) => (next[i] === x.blocks ? [] : [[x.key, next[i]]])));

/** Put a block into the first of these days; what it pushes past midnight goes on to the next. */
export function insertInto(days: Day[], block: Block, mode: Mode): DayUpdates {
  const before = days.map((x) => x.blocks);
  const walls = days.map(timedFor);
  return changes(days, acrossDays(before, new Set([block.id]), mode, walls, (b) =>
    [insertBlock(before[0], block, mode, b, walls[0]), ...before.slice(1)]));
}

export function Timeline({ days, later, mode, week, onChange, onOpen, onOpenEvent, onPickDay, tasks = {}, showDue = true, onToggleTask, onOpenTask, onSetTaskTime, selected, onSelect }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colRefs = useRef<(HTMLDivElement | null)[]>([]);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<DayUpdates | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // a task being dragged in from the task list
  const [dropAt, setDropAt] = useState<DropSpot | null>(null);
  // a task that was dropped: asking whether to change its time or make a block
  const [asking, setAsking] = useState<(DropSpot & { key: string; task: string; x: number; y: number }) | null>(null);
  const asked = asking && days[asking.day]?.key === asking.key && tasks[asking.task] ? asking : null;
  const drop = dropAt ?? asked;
  // the box being dragged to select, in minutes, over columns a to b
  const [box, setBox] = useState<{ a: number; b: number; start: number; end: number } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const palette = usePalette();
  const { hourPx, zooming } = useHourZoom(scrollRef, () => {
    const d = drag.current;
    if (d?.armed && d.moved) return false;
    // the first finger may have started pressing on something: it was a pinch
    clearTimeout(d?.timer);
    drag.current = null;
    setActiveId(null);
    setPreview(null);
    setBox(null);
    return true;
  });
  const pxPerMin = hourPx / 60;
  const taskMin = TASK_PX / pxPerMin; // the time a due task covers at this zoom

  const todayKey = dateKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const timed = useMemo(() => days.map(timedFor), [days]);
  const shownFor = (i: number) => preview?.[days[i].key] ?? days[i].blocks;
  // the days on screen and the ones after, for pushing past midnight
  const span = useMemo(() => [...days, ...later], [days, later]);
  const walls = useMemo((): Wall[][] => span.map(timedFor), [span]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Start scrolled to an hour before now (or 8am).
  const hasToday = days.some((d) => d.key === todayKey);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, ((hasToday ? nowMin : 9 * 60) - 60) * pxPerMin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasToday, week]);

  useAxisScroll(scrollRef, week, () => !!drag.current?.armed);

  // Every column shares one vertical scale, so the first one gives the offset.
  const contentY = (clientY: number) => clientY - colRefs.current[0]!.getBoundingClientRect().top;

  /** Column under an x position (nearest one if outside). */
  const columnAt = (clientX: number) => {
    let best = 0;
    let bestDist = Infinity;
    colRefs.current.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dist = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    return best;
  };

  const dropSpot = (e: React.DragEvent, day: number): DropSpot => ({
    day,
    start: clamp(snap(contentY(e.clientY) / pxPerMin - 30, SNAP), 0, 23 * 60),
    blockId: (e.target as HTMLElement).closest<HTMLElement>(".block")?.dataset.id,
  });

  /** On enter as well as over: a drop right after crossing into another day counts too. */
  const dragOver = (e: React.DragEvent, day: number) => {
    if (!e.dataTransfer.types.includes(TASK_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const next = dropSpot(e, day);
    setAsking(null);
    setDropAt((cur) => (cur && cur.day === next.day && cur.blockId === next.blockId && cur.start === next.start ? cur : next));
  };

  const dropChoices = ({ day: i, key, start, blockId, task: id }: NonNullable<typeof asking>): DropChoice[] => {
    const day = days[i];
    const task = tasks[id];
    const end = start + 60;
    const over = day.blocks.find((b) => b.id === blockId);
    const out: DropChoice[] = [
      { label: task.dueTime === undefined ? "Set task time" : "Change task time",
        detail: `Due ${day.date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(start)}`,
        run: () => onSetTaskTime?.(id, key, start) },
      { label: "Create time block", detail: `${fmtTime(start)} – ${fmtTime(end)}`,
        run: () => {
          const nb: Block = { id: newId(), title: task.title, start, end, color: pickColor(day.blocks, palette), taskIds: [id] };
          onChange(insertInto(span.slice(i), nb, mode));
        } },
    ];
    if (over && !over.taskIds?.includes(id)) out.push({
      label: "Add to this block", detail: over.title || "Untitled",
      run: () => onChange({ [key]: day.blocks.map((b) => (b.id === over.id ? { ...b, taskIds: [...(b.taskIds ?? []), id] } : b)) }),
    });
    return out;
  };

  const effectiveMode = (d: Drag): Mode => (d.shift ? "shrink" : d.alt ? "free" : mode);

  const update = () => {
    const d = drag.current;
    if (!d || !d.armed) return;
    const origin = days[d.day];
    const y = contentY(d.lastClientY);
    if (Math.hypot(d.lastClientX - d.startX, d.lastClientY - d.startClientY) > 3) d.moved = true;

    if (d.kind === "create") {
      const a = snap(d.startContentY / pxPerMin, SNAP);
      const b = snap(y / pxPerMin, SNAP);
      const start = clamp(Math.min(a, b), 0, 24 * 60 - SNAP);
      const end = clamp(Math.max(a, b, start + SNAP), SNAP, 24 * 60);
      const draft: Block = { id: d.id, title: "", start, end, color: pickColor(origin.blocks, palette) };
      setPreview({ [origin.key]: [...origin.blocks, draft] });
      return;
    }

    if (d.kind === "select") {
      if (!d.moved) return;
      const from = clamp(d.startContentY / pxPerMin, 0, 24 * 60);
      const to = clamp(y / pxPerMin, 0, 24 * 60);
      const col = columnAt(d.lastClientX);
      const r = { a: Math.min(d.day, col), b: Math.max(d.day, col), start: Math.min(from, to), end: Math.max(from, to) };
      setBox(r);
      const hit = days.slice(r.a, r.b + 1).flatMap((x) => x.blocks.filter((b) => b.start < r.end && b.end > r.start));
      onSelect(new Set([...(d.base ?? []), ...hit.map((b) => b.id)]));
      return;
    }

    const delta = snap((y - d.startContentY) / pxPerMin, SNAP);
    const m = effectiveMode(d);
    if (d.kind === "move") d.cur = columnAt(d.lastClientX);

    if (d.group) {
      const group = d.group;
      const before = span.map((x) => x.blocks);
      const shownDays = before.slice(0, days.length);
      const next = acrossDays(before, group, m, walls, (b) =>
        [...moveGroup(shownDays, group, { delta, days: d.cur - d.day }, m, b, timed), ...before.slice(days.length)]);
      setPreview(changes(span, next));
      return;
    }

    if (d.kind !== "move" || d.cur === d.day) {
      // calendar events are walls: pushed neighbours flow around them
      const edit = { kind: d.kind, id: d.id, delta };
      const from = span.slice(d.day);
      const before = from.map((x) => x.blocks);
      const next = acrossDays(before, new Set([d.id]), m, walls.slice(d.day), (b) =>
        [applyEdit(before[0], edit, m, b, walls[d.day]), ...before.slice(1)]);
      setPreview({ [origin.key]: next[0], ...changes(from, next) });
      return;
    }

    // Moving to another day: lift it out of its day and drop it into the other.
    const block = origin.blocks.find((b) => b.id === d.id)!;
    const len = block.end - block.start;
    const start = clamp(block.start + delta, 0, 24 * 60 - len);
    const without = origin.blocks.filter((b) => b.id !== d.id);
    const lifted = span.map((x) => (x.key === origin.key ? { ...x, blocks: without } : x));
    setPreview({ [origin.key]: without, ...insertInto(lifted.slice(d.cur), { ...block, start, end: start + len }, m) });
  };

  // Auto-scroll while dragging near an edge (vertical always, horizontal in week view).
  useEffect(() => {
    if (!activeId) return;
    let raf = 0;
    const tick = () => {
      const d = drag.current;
      const el = scrollRef.current;
      if (d?.armed && el) {
        const r = el.getBoundingClientRect();
        let vy = 0;
        let vx = 0;
        if (d.lastClientY < r.top + EDGE + 40) vy = -Math.ceil((r.top + EDGE + 40 - d.lastClientY) / 6);
        else if (d.lastClientY > r.bottom - EDGE) vy = Math.ceil((d.lastClientY - (r.bottom - EDGE)) / 6);
        if (d.kind === "move" || d.kind === "select") {
          if (d.lastClientX < r.left + EDGE + 56) vx = -Math.ceil((r.left + EDGE + 56 - d.lastClientX) / 6);
          else if (d.lastClientX > r.right - EDGE) vx = Math.ceil((d.lastClientX - (r.right - EDGE)) / 6);
        }
        // one direction at a time here too: the edge it's furthest into
        if (Math.abs(vx) > Math.abs(vy)) vy = 0;
        else vx = 0;
        const before = [el.scrollTop, el.scrollLeft];
        if (vy) el.scrollTop += vy;
        if (vx) el.scrollLeft += vx;
        if (el.scrollTop !== before[0] || el.scrollLeft !== before[1]) update();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, mode, span]);

  // Block page scroll on touch once a drag is armed (must be non-passive).
  useEffect(() => {
    const el = scrollRef.current!;
    const stop = (e: TouchEvent) => {
      if (drag.current?.armed) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);

  // The task whose title was just tapped. Opened on the click that follows, not on
  // pointer up: on touch, that click would land on whatever had just appeared there.
  const tappedTask = useRef<string | null>(null);

  const begin = (e: React.PointerEvent, kind: Drag["kind"], day: number, id: string) => {
    tappedTask.current = null;
    if (e.button !== 0 || drag.current) return;
    e.stopPropagation();
    const mod = e.shiftKey || e.ctrlKey || e.metaKey;
    if (kind === "create" && (selected || mod)) kind = "select";
    const touch = e.pointerType === "touch";
    // On touch, moving a block (or creating one) needs a long-press so the
    // timeline can still scroll. Resize handles respond immediately.
    const needsHold = touch && kind !== "resize-start" && kind !== "resize-end";
    const d: Drag = {
      kind,
      id,
      day,
      cur: day,
      pointerId: e.pointerId,
      startContentY: contentY(e.clientY),
      startX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      armed: !needsHold,
      moved: false,
      shift: e.shiftKey,
      alt: e.altKey,
      mod,
      group: kind === "move" && selected?.has(id) ? selected : undefined,
      base: selected,
      task: selected || mod ? undefined : (e.target as HTMLElement).closest<HTMLElement>("[data-block-task]")?.dataset.blockTask,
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
      d.lastClientX = e.clientX;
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
      setBox(null);
      if (e.type === "pointercancel") {
        setPreview(null);
        if (d.kind === "select" && d.moved) onSelect(d.base ?? null);
        return;
      }
      if (d.kind === "select") {
        // a click on empty time ends selecting (not a tap: too easy to do by accident)
        if (!d.moved && e.pointerType !== "touch") onSelect(null);
        return;
      }
      const origin = days[d.day];
      if (d.kind === "create") {
        if (!d.armed) {
          setPreview(null);
          return;
        }
        let next = preview ?? { [origin.key]: origin.blocks };
        if (!d.moved) {
          // a click: make a one-hour block at that slot
          const start = clamp(Math.floor(d.startContentY / pxPerMin / 30) * 30, 0, 23 * 60);
          const b: Block = { id: d.id, title: "", start, end: start + 60, color: pickColor(origin.blocks, palette) };
          next = { [origin.key]: [...origin.blocks, b] };
        }
        onChange(next);
        setPreview(null);
        onOpen(origin.key, d.id);
        return;
      }
      if (d.moved && preview) onChange(preview);
      else if (!d.moved && d.kind === "move") {
        if (selected || d.mod) {
          const next = new Set(selected);
          if (!next.delete(d.id)) next.add(d.id);
          onSelect(next);
        } else if (d.task) tappedTask.current = d.task;
        else onOpen(origin.key, d.id); // a tap opens the editor
      }
      setPreview(null);
    };
    const key = (e: KeyboardEvent) => {
      const d = drag.current;
      if (!d) {
        if (e.key === "Escape" && e.type === "keydown" && selected && !document.querySelector(".scrim")) onSelect(null);
        return;
      }
      if (!d.armed) return;
      if (e.key === "Escape") {
        drag.current = null;
        setActiveId(null);
        setBox(null);
        if (d.kind === "select") onSelect(d.base ?? null);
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

  // Tasks due on each day: without a time in the all-day row, with a time as a
  // marker on the timeline. Open tasks from past days move to today as overdue:
  // the timed ones at their time, the rest in the all-day row.
  const allTasks = showDue ? Object.values(tasks) : [];
  const due = days.map((day) => {
    // past days keep what got done
    const on = allTasks.filter((t) => t.due === day.key && (t.done || day.key >= todayKey));
    const overdue = day.key === todayKey ? allTasks.filter((t) => !t.done && t.due && t.due < todayKey) : [];
    const timed = new Map<number, Task[]>();
    for (const t of [...on, ...overdue].filter((t) => t.dueTime !== undefined).sort(byDue)) {
      timed.set(t.dueTime!, [...(timed.get(t.dueTime!) ?? []), t]);
    }
    const untimed = (ts: Task[]) => ts.filter((t) => t.dueTime === undefined).sort(byDue);
    return { untimed: [...untimed(overdue), ...untimed(on)], timed };
  });
  const anyAllDay = days.some((d) => d.events.some((e) => e.allDay)) || due.some((d) => d.untimed.length > 0);
  const showHead = week || anyAllDay;

  return (
    <div className={`scroll${week ? " week" : ""}${zooming ? " zooming" : ""}`} ref={scrollRef}>
      <div className="tgrid" style={{ "--cols": days.length, "--hour": `${hourPx}px` } as React.CSSProperties}>
        {showHead && (
          <>
            <div className="corner">{anyAllDay && <span className="allday-label">all day</span>}</div>
            {days.map((day, i) => {
              const isToday = day.key === todayKey;
              return (
                <div key={day.key} className="col-head">
                  {week && (onPickDay ? (
                    <button className={`day-label${isToday ? " today" : ""}`} onClick={() => onPickDay(day.date)}
                      title="Open this day">
                      <span className="dow">{day.date.toLocaleDateString(undefined, { weekday: "short" })}</span>
                      <span className="dom">{day.date.getDate()}</span>
                    </button>
                  ) : (
                    // no day picker: weekday names only
                    <div className="day-label weekday-only">
                      <span className="dow">{day.date.toLocaleDateString(undefined, { weekday: "short" })}</span>
                    </div>
                  ))}
                  <div className="allday-items">
                    {day.events.filter((e) => e.allDay).map((e) => (
                      <button key={e.id} className="allday-chip" style={colorVars(e.color, palette)}
                        title={`${e.title} · ${e.calendar}`}
                        onClick={() => onOpenEvent(e)}>
                        {e.title}
                      </button>
                    ))}
                    {/* overdue ones and that day's ones; two or more collapse into "N tasks due" */}
                    {[due[i].untimed.filter((t) => t.due! < day.key), due[i].untimed.filter((t) => t.due === day.key)].map((group, g) =>
                      group.length > 1 ? (
                        <DueGroup key={g ? "day" : "late"} tasks={group} overdue={!g} onToggle={onToggleTask} onOpenTask={onOpenTask} />
                      ) : group.map((t) => (
                        <TaskChip key={t.id} task={t} from={!t.done && t.due! < todayKey ? pastDayLabel(t.due!) : ""}
                          onToggle={() => onToggleTask?.(t.id)} onOpen={() => onOpenTask?.(t.id)} />
                      )))}
                  </div>
                </div>
              );
            })}
          </>
        )}

        <div className="gutter" style={{ height: 24 * hourPx }}>
          {Array.from({ length: 23 }, (_, i) => (
            <span key={i} className="hour-label" style={{ top: (i + 1) * hourPx }}>
              {fmtTime((i + 1) * 60).replace(":00", "")}
            </span>
          ))}
        </div>

        {days.map((day, i) => {
          const shown = shownFor(i);
          const layout = lanes([...shown, ...timed[i]]);
          // blocks this drag pushes past midnight: they leave this column, so say where they go
          const pushedOut = preview
            ? day.blocks.filter((b) => b.id !== activeId && !drag.current?.group?.has(b.id) && !shown.some((x) => x.id === b.id)).length
            : 0;
          const isToday = day.key === todayKey;
          const marks = [...due[i].timed].map(([time, ts]) => {
            const start = Math.min(time, 24 * 60 - taskMin);
            return { id: `due-${time}`, start, end: start + taskMin, time, ts };
          });
          const markLanes = lanes(marks);
          return (
            <div key={day.key} className={`col${isToday ? " is-today" : ""}`} style={{ height: 24 * hourPx }}
              ref={(el) => { colRefs.current[i] = el; }}
              onPointerDown={(e) => begin(e, "create", i, newId())}
              onDragEnter={(e) => dragOver(e, i)}
              onDragOver={(e) => dragOver(e, i)}
              onDragLeave={(e) => {
                // the next column has been entered by now: leave its spot alone
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt((cur) => (cur?.day === i ? null : cur));
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(TASK_MIME);
                setDropAt(null);
                document.body.classList.remove("dragging-task");
                if (!tasks[id]) return;
                e.preventDefault();
                setAsking({ ...dropSpot(e, i), key: day.key, task: id, x: e.clientX, y: e.clientY });
              }}>
              {box && i >= box.a && i <= box.b && (
                <div className="select-box-area" style={{ top: box.start * pxPerMin, height: (box.end - box.start) * pxPerMin }} />
              )}
              {marks.map(({ id, start, time, ts }) => {
                const l = markLanes.get(id)!;
                const under = [...shown, ...timed[i]].filter((b) => b.start < l.to && b.end > l.from);
                const nearTop = (b: Span) => b.start + TITLE_PX / pxPerMin > l.from;
                const spot = markSpot(under.map((b) => ({ ...layout.get(b.id)!, titled: nearTop(b) })));
                // over a block or event it takes the right side, so their text stays readable;
                // week columns are narrow: only leave that much room where there's a title to show
                const inset = spot.on === "empty" ? 0 : !week ? 0.45 : spot.on === "title" ? 0.3 : 0.12;
                const left = 100 * (spot.left + (spot.right - spot.left) * inset);
                const linkBelow = shown.some((b) => {
                  const at = layout.get(b.id)!;
                  return b.url && under.includes(b) && nearTop(b) && at.lane / at.of < spot.right && (at.lane + 1) / at.of > spot.left;
                });
                const w = (100 * spot.right - left) / l.of;
                const gap = linkBelow ? 34 : 4; // keep a block's link button reachable
                return (
                  <div key={id} className="due-mark"
                    style={{
                      top: start * pxPerMin,
                      height: TASK_PX,
                      left: `calc(${left + l.lane * w}% - ${(gap * l.lane) / l.of}px)`,
                      width: `calc(${w}% - ${gap / l.of}px)`,
                    }}>
                    {ts.length > 1 ? (
                      <DueGroup tasks={ts} time={time} onToggle={onToggleTask} onOpenTask={onOpenTask} />
                    ) : (
                      <TaskChip task={ts[0]} time={time} from={ts[0].due! < day.key ? pastDayLabel(ts[0].due!) : ""}
                        onToggle={() => onToggleTask?.(ts[0].id)} onOpen={() => onOpenTask?.(ts[0].id)} />
                    )}
                  </div>
                );
              })}
              {drop?.day === i && (
                <div className={`drop-ghost${drop.blockId ? " on-block" : ""}`} style={{ top: drop.start * pxPerMin, height: 60 * pxPerMin }}>
                  <span>{fmtTime(drop.start)}</span>
                </div>
              )}
              {pushedOut > 0 && (
                <div className="pushed-out" role="status">
                  {pushedOut} to {span[i + 1].date.toLocaleDateString(undefined, { weekday: week ? "short" : "long" })} →
                </div>
              )}
              {isToday && (
                <div className="now" style={{ top: nowMin * pxPerMin }}>
                  <span className="now-dot" />
                </div>
              )}
              {timed[i].map(({ ev, id, start, end }) => {
                const l = layout.get(id) ?? { lane: 0, of: 1 };
                const h = (end - start) * pxPerMin;
                return (
                  <div key={id} className={`event${h < 34 ? " tiny" : ""}`}
                    style={{
                      ...colorVars(ev.color, palette),
                      top: start * pxPerMin,
                      height: h,
                      left: `${(l.lane / l.of) * 100}%`,
                      width: `calc(${100 / l.of}% - 4px)`,
                    }}
                    title={`${ev.title} · ${ev.calendar}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onOpenEvent(ev)}>
                    <div className="block-body">
                      <span className="block-title">{ev.title}</span>
                      <span className="block-time">
                        {fmtClock(ev.start)} – {fmtClock(ev.end)}{ev.location ? ` · ${ev.location}` : ""}
                      </span>
                    </div>
                  </div>
                );
              })}
              {shown.map((b) => {
                const l = layout.get(b.id) ?? { lane: 0, of: 1 };
                const h = (b.end - b.start) * pxPerMin;
                const active = b.id === activeId || (!!preview && !!drag.current?.group?.has(b.id));
                const checks = blockTasks(b, tasks, day.key, now);
                const doneCount = checks.filter((t) => t.done).length;
                // rows that fit under the title and time (about 19px each)
                const room = Math.max(0, Math.floor((h - (week ? 40 : 44)) / 19));
                const visible = checks.length > room ? checks.slice(0, Math.max(0, room - 1)) : checks;
                return (
                  <div key={b.id} data-id={b.id}
                    className={`block${active ? " active" : ""}${selected?.has(b.id) ? " selected" : ""}${h < 34 ? " tiny" : ""}${h < 24 ? " mini" : ""}${drop?.blockId === b.id ? " drop-target" : ""}`}
                    style={{
                      ...colorVars(b.color, palette),
                      top: b.start * pxPerMin,
                      height: h,
                      left: `${(l.lane / l.of) * 100}%`,
                      width: `calc(${100 / l.of}% - 4px)`,
                    }}
                    onPointerDown={(e) => begin(e, "move", i, b.id)}>
                    <div className="handle top" onPointerDown={(e) => begin(e, "resize-start", i, b.id)} />
                    <div className="block-body">
                      <span className="block-title">{b.series && <span className="block-repeat" aria-label="Repeats" title="Repeats">🔁 </span>}{b.title || "Untitled"}</span>
                      <span className="block-time">
                        {fmtTime(b.start)} – {fmtTime(b.end)}
                        {checks.length > 0 && <span className="block-count"> · {doneCount === checks.length ? "✓ " : ""}{doneCount}/{checks.length}</span>}
                      </span>
                      {visible.length > 0 && (
                        <ul className="block-checks">
                          {visible.map((t) => (
                            <li key={t.id} className={t.done ? "done" : ""}>
                              <Check done={t.done} label={t.title} priority={t.priority} onToggle={() => onToggleTask?.(t.id)} />
                              <span className="block-task" data-block-task={t.id} role="button" tabIndex={0} title={`Show "${t.title}" in Tasks`}
                                onClick={() => { if (tappedTask.current === t.id) onOpenTask?.(t.id); tappedTask.current = null; }}
                                onKeyDown={(e) => e.key === "Enter" && onOpenTask?.(t.id)}>{t.title}</span>
                              {t.priority && !t.done && <i className={`block-prio p${t.priority}`} aria-hidden>!</i>}
                            </li>
                          ))}
                          {visible.length < checks.length && <li className="more">+{checks.length - visible.length} more</li>}
                        </ul>
                      )}
                      {b.notes && checks.length === 0 && h >= 70 && <span className="block-notes">{b.notes}</span>}
                    </div>
                    {b.url && (
                      <button className="block-link" aria-label="Open link" title={b.url}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); openUrl(b.url!); }}>
                        🔗
                      </button>
                    )}
                    <div className="handle bottom" onPointerDown={(e) => begin(e, "resize-end", i, b.id)} />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {asked && (
        <DropMenu title={tasks[asked.task].title} x={asked.x} y={asked.y} choices={dropChoices(asked)} onClose={() => setAsking(null)} />
      )}
    </div>
  );
}

const fmtClock = (d: Date) => fmtTime(d.getHours() * 60 + d.getMinutes());

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Next palette slot, cycling with the number of blocks already in the day. */
function pickColor(existing: Block[], palette: Palette) {
  return String(existing.length % palette.colors.length);
}

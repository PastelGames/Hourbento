import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type DropChoice = { label: string; detail: string; run: () => void };

/** Asks what to do with a task dropped on the plan, next to where it was dropped. */
export function DropMenu({ title, x, y, choices, onClose }: {
  title: string; x: number; y: number; choices: DropChoice[]; onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const close = useRef(onClose);
  close.current = onClose;

  // keep it inside the window, and ready for the keyboard
  useLayoutEffect(() => {
    const r = root.current!.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
    root.current!.querySelector("button")?.focus({ preventScroll: true });
  }, [x, y]);

  // a tap elsewhere or Esc leaves everything as it was
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      // only close: don't also draw a block on the plan underneath
      if ((e.target as HTMLElement).closest?.(".col")) { e.stopPropagation(); e.preventDefault(); }
      close.current();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc, true); };
  }, []);

  return createPortal(
    <div ref={root} className="drop-menu" role="dialog" aria-label={`Plan "${title}"`} style={pos}>
      <div className="drop-menu-title">{title}</div>
      {choices.map((c) => (
        <button key={c.label} type="button" onClick={() => { c.run(); onClose(); }}>
          <span>{c.label}</span>
          <small>{c.detail}</small>
        </button>
      ))}
    </div>,
    document.body,
  );
}

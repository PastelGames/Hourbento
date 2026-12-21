import { useEffect, useState } from "react";
import type { Block } from "./engine";
import { colorVars, usePalette } from "./palette";
import { addDays, dateKey, fmtTime } from "./store";
import { templateIsEmpty, tplKey } from "./template";

type Props = {
  get: (key: string) => Block[];
  /** The seven dates of the week on screen (first day first). */
  dates: Date[];
  weekLabel: string;
  onEdit: () => void;
  onSaveWeek: () => void;
  onApply: (how: "fill" | "replace") => number;
  onClose: () => void;
};

export function WeekTemplate({ get, dates, weekLabel, onEdit, onSaveWeek, onApply, onClose }: Props) {
  const palette = usePalette();
  const empty = templateIsEmpty(get);
  // Destructive buttons ask for a second tap instead of a dialog.
  const [armed, setArmed] = useState<"save" | "replace" | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const apply = (how: "fill" | "replace") => {
    const n = onApply(how);
    setArmed(null);
    setDone(n === 0 ? "Nothing to add: every day already has plans." : `Added to ${n} day${n === 1 ? "" : "s"}.`);
  };

  const weekHasPlans = dates.some((d) => get(dateKey(d)).length > 0);

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Default week</h2>
        {empty ? (
          <p className="hint">
            Plan your usual week once, then drop it into any week. Edit it like a normal week, or
            save a week you've already planned.
          </p>
        ) : (
          <ul className="tpl-list">
            {dates.map((d) => {
              const blocks = [...get(tplKey(d.getDay()))].sort((a, b) => a.start - b.start);
              return (
                <li key={d.getDay()}>
                  <span className="tpl-dow">{d.toLocaleDateString(undefined, { weekday: "short" })}</span>
                  <span className="tpl-items">
                    {blocks.length === 0 && <span className="tpl-none">nothing</span>}
                    {blocks.map((b) => (
                      <span key={b.id} className="tpl-pill" style={colorVars(b.color, palette)}>
                        {b.title || "Untitled"} <small>{fmtTime(b.start)}</small>
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="row tpl-actions">
          <button type="button" className="btn tonal" onClick={onEdit}>
            {empty ? "Plan default week" : "Edit default week"}
          </button>
          <button type="button" className="btn ghost" disabled={!weekHasPlans}
            title={weekHasPlans ? undefined : "This week has no blocks yet"}
            onClick={() => (empty || armed === "save" ? (onSaveWeek(), setArmed(null), setDone("Saved this week as your default.")) : setArmed("save"))}>
            {armed === "save" ? "Tap again to overwrite" : "Save this week as default"}
          </button>
        </div>

        {!empty && (
          <div className="tpl-apply">
            <div className="tpl-apply-label">Use it for <strong>{weekLabel}</strong></div>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => apply("fill")}
                title="Only days with no blocks get the template">Fill empty days</button>
              <button type="button" className="btn ghost danger"
                onClick={() => (armed === "replace" ? apply("replace") : setArmed("replace"))}
                title="Days in the template lose what's planned there now">
                {armed === "replace" ? "Tap again: replaces plans" : "Replace days"}
              </button>
            </div>
          </div>
        )}

        {done && <p className="tpl-done" role="status">{done}</p>}

        <div className="row actions">
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

export const weekOf = (first: Date) => Array.from({ length: 7 }, (_, i) => addDays(first, i));

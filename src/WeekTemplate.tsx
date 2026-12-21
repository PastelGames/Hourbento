import { useEffect, useState } from "react";
import type { Block } from "./engine";
import { colorVars, usePalette } from "./palette";
import { addDays, dateKey, fmtTime } from "./store";
import { templateIsEmpty, tplKey } from "./template";

type Props = {
  get: (key: string) => Block[];
  /** The seven dates of the week on screen (first day first). */
  dates: Date[];
  /** The default week repeats from this day (a day key). */
  repeatsFrom?: string;
  /** Not filling days yet (waiting for sync). */
  waiting?: boolean;
  onEdit: () => void;
  onSaveWeek: () => void;
  onStartNow: () => void;
  onClose: () => void;
};

const longDay = (key: string) => new Date(key + "T00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

export function WeekTemplate({ get, dates, repeatsFrom, waiting, onEdit, onSaveWeek, onStartNow, onClose }: Props) {
  const palette = usePalette();
  const empty = templateIsEmpty(get);
  // overwriting asks for a second tap instead of a dialog
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const today = dateKey(new Date());

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const weekHasPlans = dates.some((d) => get(dateKey(d)).length > 0);

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Default week</h2>
        <p className="hint">
          {empty
            ? "Plan your usual week once and it repeats every week by itself. Edit it like a normal week, or save a week you have already planned."
            : "Your usual week. Every block here repeats every week on its day. Changing it updates the weeks ahead from tomorrow; days you changed by hand keep your changes."}
        </p>
        {!empty && (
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

        {!empty && repeatsFrom && (
          <div className="tpl-apply">
            <div className="tpl-apply-label">
              🔁 {repeatsFrom <= today ? "Repeating every week." : <>Repeats every week from <strong>{longDay(repeatsFrom)}</strong>.</>}
              {waiting && " (Waiting to sync before adding them here.)"}
            </div>
            {repeatsFrom > today && (
              <div className="row">
                <button type="button" className="btn tonal" onClick={() => { onStartNow(); setDone("Added to the rest of this week too."); }}
                  title="Blocks that are already there are not added twice">
                  Start this week instead
                </button>
              </div>
            )}
          </div>
        )}

        <div className="row tpl-actions">
          <button type="button" className="btn tonal" onClick={onEdit}>
            {empty ? "Plan default week" : "Edit default week"}
          </button>
          <button type="button" className="btn ghost" disabled={!weekHasPlans}
            title={weekHasPlans ? undefined : "This week has no blocks yet"}
            onClick={() => (empty || armed ? (onSaveWeek(), setArmed(false), setDone("Saved this week as your default week.")) : setArmed(true))}>
            {armed ? "Tap again to replace it" : "Save this week as default"}
          </button>
        </div>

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

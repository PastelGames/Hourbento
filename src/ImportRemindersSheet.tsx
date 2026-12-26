import { useEffect, useState } from "react";
import { addMissingRepeats, type AppleReminder, fetchOpenReminders, plan, summarize } from "./appleReminders";
import type { TaskApi } from "./tasks";

type Props = { api: TaskApi; onClose: () => void };

type State =
  | { step: "loading" }
  | { step: "error"; message: string }
  | { step: "pick"; reminders: AppleReminder[] }
  | { step: "done"; count: number; repaired: number; simplified: string[] };

/** Copy open reminders from Apple Reminders into tasks, one list = one #tag. */
export function ImportRemindersSheet({ api, onClose }: Props) {
  const [state, setState] = useState<State>({ step: "loading" });
  const [lists, setLists] = useState<Set<string>>(new Set());
  const tasks = Object.values(api.tasks);

  useEffect(() => {
    let live = true;
    fetchOpenReminders()
      .then((reminders) => {
        if (!live) return;
        setState({ step: "pick", reminders });
        // start with every list that has something new ticked
        setLists(new Set(summarize(reminders, tasks).filter((s) => s.fresh > 0).map((s) => s.list)));
      })
      .catch((e) => live && setState({ step: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
    // read once when the sheet opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const summary = state.step === "pick" ? summarize(state.reminders, tasks) : [];
  const count = state.step === "pick" ? plan(state.reminders, lists, tasks).tasks.length : 0;
  // imported before repeats came across: give them their repeat now
  const repairs = state.step === "pick" ? addMissingRepeats(state.reminders, tasks) : [];
  const flip = (list: string) => setLists((s) => { const n = new Set(s); if (n.has(list)) n.delete(list); else n.add(list); return n; });

  const run = () => {
    if (state.step !== "pick") return;
    const { tasks: fresh, simplified } = plan(state.reminders, lists, tasks);
    for (const t of [...fresh, ...repairs]) api.update(t);
    setState({ step: "done", count: fresh.length, repaired: repairs.length, simplified });
  };

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Import from Reminders</h2>

        {state.step === "loading" && <p className="hint">Reading your reminders…</p>}
        {state.step === "error" && <p className="hint remind-warn">{state.message}</p>}

        {state.step === "pick" && (summary.length === 0
          ? <p className="hint">You have no open reminders.</p>
          : <>
              <p className="hint">
                Open reminders are copied in as tasks, tagged with their list. Reminders itself isn't changed, and the two
                don't stay in sync. Ones you've imported before are skipped.
              </p>
              <ul className="import-lists">
                {summary.map((s) => (
                  <li key={s.list}>
                    <label className={`import-list${s.fresh ? "" : " empty"}`}>
                      <input type="checkbox" checked={lists.has(s.list)} disabled={!s.fresh} onChange={() => flip(s.list)} />
                      <span className="import-name">
                        {s.list || "Untitled list"}
                        {s.tag && <small>#{s.tag}</small>}
                      </span>
                      <span className="import-count">
                        {s.fresh === s.total ? s.total : s.fresh ? `${s.fresh} new of ${s.total}` : "all imported"}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>)}

        {state.step === "done" && (
          <>
            <p className="hint">
              {state.count === 0 ? "Nothing new to import." : `Imported ${state.count} ${state.count === 1 ? "task" : "tasks"}.`}
              {state.repaired > 0 && ` Added repeats to ${state.repaired} ${state.repaired === 1 ? "task" : "tasks"} you imported before.`}
            </p>
            {state.simplified.length > 0 && (
              <p className="hint remind-warn">
                Hourbento can't repeat these exactly as Reminders does (like "Tue and Thu", "the 2nd Monday" or an end
                date), so they got the nearest repeat. Check them: {state.simplified.join(", ")}.
              </p>
            )}
          </>
        )}

        <div className="row actions">
          <span className="spacer" />
          {state.step === "pick" && (count > 0 || repairs.length > 0)
            ? <>
                <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
                <button type="button" className="btn primary" onClick={run}>
                  {count > 0 ? `Import ${count} ${count === 1 ? "task" : "tasks"}` : `Add ${repairs.length} ${repairs.length === 1 ? "repeat" : "repeats"}`}
                </button>
              </>
            : <button type="button" className="btn primary" onClick={onClose}>Done</button>}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { askPermission, isMobileApp, markPastShown, permission, PHONE_DAYS, show, type Permission } from "./notify";
import { isTauri } from "./platform";
import type { Lead, Reminder, ReminderPrefs } from "./reminders";
import { fmtTime } from "./store";
import { hasPlaces } from "./places";
import { LocationAccess } from "./PlaceHint";

type Props = {
  prefs: ReminderPrefs;
  onChange: (p: ReminderPrefs) => void;
  /** What's coming up with the current settings. */
  upcoming: () => Reminder[];
  onClose: () => void;
};

const LEADS: [Lead, string][] = [[null, "Off"], [0, "When it starts"], [5, "5 min before"], [10, "10 min before"], [15, "15 min before"], [30, "30 min before"], [60, "1 hour before"]];
const DUE_LEADS: [Lead, string][] = LEADS.map(([v, l]) => [v, v === 0 ? "At the due time" : l]);
const SUMMARY: [number | null, string][] = [[null, "Off"], ...[6, 7, 8, 9, 10].map((h) => [h * 60, fmtTime(h * 60)] as [number, string])];

function LeadSelect({ label, value, options, onChange }: { label: string; value: number | null; options: [number | null, string][]; onChange: (v: number | null) => void }) {
  return (
    <label className="remind-row">
      <span>{label}</span>
      <select className="field" value={value ?? "off"} onChange={(e) => onChange(e.target.value === "off" ? null : Number(e.target.value))}>
        {options.map(([v, l]) => <option key={l} value={v ?? "off"}>{l}</option>)}
      </select>
    </label>
  );
}

export function Reminders({ prefs, onChange, upcoming, onClose }: Props) {
  const [perm, setPerm] = useState<Permission | null>(null);
  useEffect(() => { void permission().then(setPerm); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const [error, setError] = useState("");
  const turnOn = async (on: boolean) => {
    setError("");
    if (!on) return onChange({ ...prefs, on: false });
    let p: Permission;
    try {
      p = await askPermission();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setPerm(p);
    if (p !== "granted") return;
    const next = { ...prefs, on: true };
    onChange(next);
    // don't replay reminders from a few minutes ago
    setTimeout(() => markPastShown(upcoming()), 0);
  };

  const set = (k: keyof ReminderPrefs) => (v: number | null) => onChange({ ...prefs, [k]: v });
  const next = prefs.on ? upcoming().filter((r) => r.at > Date.now()).slice(0, 3) : [];
  const when = (t: number) => {
    const d = new Date(t);
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
    const day = days === 0 ? "" : days === 1 ? "Tomorrow " : `${d.toLocaleDateString(undefined, { weekday: "short" })} `;
    return `${day}${fmtTime(d.getHours() * 60 + d.getMinutes())}`;
  };

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Reminders</h2>

        <label className="remind-switch">
          <span>
            <strong>Reminders on this device</strong>
            <small>
              {isMobileApp() ? "Scheduled ahead, so they come even when the app is closed. Open it every day or two to keep them all coming."
                : isTauri() ? "They come while Hourbento is open. Minimised is fine."
                : "They come while this tab is open."}
            </small>
          </span>
          <input type="checkbox" role="switch" checked={prefs.on} disabled={perm === "unsupported"}
            onChange={(e) => void turnOn(e.target.checked)} />
        </label>

        {perm === "denied" && (
          <p className="hint remind-warn">
            Notifications are blocked for {isTauri() ? "Hourbento" : "this site"}. Allow them in{" "}
            {isTauri() ? "your system's notification settings" : "the browser's site settings (the icon left of the address)"}, then try again.
          </p>
        )}
        {error && <p className="hint remind-warn">Couldn't turn reminders on: {error}</p>}
        {perm === "unsupported" && <p className="hint remind-warn">This browser can't show notifications.</p>}

        <fieldset className="remind-opts" disabled={!prefs.on}>
          <LeadSelect label="Time blocks" value={prefs.blocks} options={LEADS} onChange={set("blocks")} />
          <LeadSelect label="Tasks with a due time" value={prefs.tasks} options={DUE_LEADS} onChange={set("tasks")} />
          <LeadSelect label="Calendar events" value={prefs.events} options={LEADS} onChange={set("events")} />
          <LeadSelect label="Morning list of today's tasks" value={prefs.summary} options={SUMMARY} onChange={set("summary")} />
          {hasPlaces() && (
            <label className="remind-row">
              <span>Tasks with a place</span>
              <select className="field" value={prefs.places ? "on" : "off"} onChange={(e) => onChange({ ...prefs, places: e.target.value === "on" })}>
                <option value="on">When I arrive or leave</option>
                <option value="off">Off</option>
              </select>
            </label>
          )}
          {prefs.on && prefs.places && <LocationAccess />}
          <p className="hint">Blocks with travel time remind you before it's time to leave.</p>
          <p className="hint">Calendar apps usually remind you about events already, so that one starts off.</p>
        </fieldset>

        {prefs.on && (
          <div className="remind-next">
            <span className="remind-next-title">Coming up</span>
            {next.length ? next.map((r) => (
              <div key={r.id} className="remind-next-item">
                <span className="remind-when">{when(r.at)}</span>
                <span className="remind-what">{r.title}</span>
              </div>
            )) : <span className="hint">Nothing in the next {isMobileApp() ? `${PHONE_DAYS} days` : "two days"}.</span>}
          </div>
        )}

        <div className="row actions">
          <button type="button" className="btn ghost" disabled={!prefs.on}
            onClick={() => void show({ id: "test", title: "Reminders are on 🌸", body: "This is what they'll look like." })}>
            Send a test
          </button>
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

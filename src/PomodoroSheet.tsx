import { useEffect, useMemo, useState } from "react";
import { clock, minutesLabel, nextBreak, stats, type PomoSettings } from "./pomodoro";
import { dateKey, fmtTime, startOfWeek } from "./store";
import type { PomoApi } from "./usePomodoro";

type Props = {
  pomo: PomoApi;
  /** What's planned right now, to name the session after. */
  suggestion?: { label: string; blockId: string };
  onClose: () => void;
};

const NUM = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)));

export function PomodoroSheet({ pomo, suggestion, onClose }: Props) {
  const [tab, setTab] = useState<"timer" | "stats">("timer");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet pomo-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="pomo-top">
          <h2 className="sheet-title">Pomodoro</h2>
          <div className="seg" role="tablist" aria-label="Pomodoro">
            {(["timer", "stats"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "timer" ? "Timer" : "Stats"}
              </button>
            ))}
          </div>
        </div>
        {tab === "timer" ? <TimerTab pomo={pomo} suggestion={suggestion} /> : <StatsTab pomo={pomo} />}
        <div className="row actions">
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

function Rounds({ done, every }: { done: number; every: number }) {
  const n = Math.max(1, every);
  const filled = done === 0 ? 0 : ((done - 1) % n) + 1;
  return (
    <div className="pomo-rounds" aria-label={`${filled} of ${n} before a long break`}>
      {Array.from({ length: n }, (_, i) => <span key={i} className={i < filled ? "on" : ""} />)}
    </div>
  );
}

function TimerTab({ pomo, suggestion }: { pomo: PomoApi; suggestion?: Props["suggestion"] }) {
  const { timer, now, settings } = pomo;
  const [label, setLabel] = useState(suggestion?.label ?? "");
  const [askStop, setAskStop] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const brk = nextBreak(timer.round, settings);
  const [breakMin, setBreakMin] = useState<number | null>(null);
  useEffect(() => setBreakMin(null), [timer.phase]);

  const left = timer.phase === "focus" || timer.phase === "break" ? (timer.pausedAt ?? now) - timer.end : 0;
  const paused = (timer.phase === "focus" || timer.phase === "break") && !!timer.pausedAt;

  let big = clock(settings.focus * 60_000), caption = "Ready to focus";
  if (timer.phase === "focus") { big = clock(-left); caption = paused ? "Paused" : timer.label ? `Focusing on ${timer.label}` : "Focus"; }
  else if (timer.phase === "break") { big = clock(-left); caption = paused ? "Paused" : timer.kind === "long" ? "Long break" : "Short break"; }
  else if (timer.phase === "ended") { big = `+${clock(now - timer.end)}`; caption = timer.extended ? "Logged until now" : "Focus done 🍅 Logged"; }

  const elapsed = timer.phase === "focus" ? Math.round(((timer.pausedAt ?? now) - timer.start - timer.paused) / 60000) : 0;
  const pick = breakMin ?? brk.minutes;

  return (
    <div className={`pomo-timer phase-${timer.phase}${paused ? " paused" : ""}`}>
      <Rounds done={timer.round} every={settings.every} />
      <div className="pomo-clock" role="timer" aria-live="off">{big}</div>
      <div className="pomo-caption">{caption}</div>

      {timer.phase === "idle" && (
        <>
          <input className="field pomo-label" value={label} placeholder="What are you working on? (optional)"
            aria-label="Session label" onChange={(e) => setLabel(e.target.value)} />
          <div className="pomo-actions">
            <button type="button" className="btn primary big"
              onClick={() => pomo.startFocus(label, suggestion && label === suggestion.label ? suggestion.blockId : undefined)}>
              Start focus · {settings.focus} min
            </button>
            <button type="button" className="btn ghost" onClick={() => pomo.startBreak(brk.kind, brk.minutes)}>
              Take a {brk.minutes}-min break
            </button>
          </div>
        </>
      )}

      {timer.phase === "focus" && (askStop ? (
        <div className="pomo-actions">
          <span className="pomo-ask">Stop after {elapsed} min?</span>
          <button type="button" className="btn primary" disabled={elapsed < 1} onClick={() => { pomo.stopFocus(true); setAskStop(false); }}>Log {elapsed} min</button>
          <button type="button" className="btn ghost danger" onClick={() => { pomo.stopFocus(false); setAskStop(false); }}>Don't log</button>
          <button type="button" className="btn ghost" onClick={() => setAskStop(false)}>Keep going</button>
        </div>
      ) : (
        <div className="pomo-actions">
          {paused
            ? <button type="button" className="btn primary big" onClick={pomo.resume}>Resume</button>
            : <button type="button" className="btn tonal big" onClick={pomo.pause}>Pause</button>}
          <button type="button" className="btn ghost" onClick={() => setAskStop(true)}>Stop</button>
        </div>
      ))}

      {timer.phase === "ended" && (
        <>
          <p className="hint pomo-hint">
            {timer.extended
              ? "Your session now runs until you stopped. Take a break when you're ready."
              : <>Logged {settings.focus} minutes. Still in the zone? Keep working and tap <em>Log until now</em> when you stop.</>}
          </p>
          <div className="pomo-break-pick" role="radiogroup" aria-label="Break length">
            {[...new Set([settings.short, settings.long, brk.minutes])].sort((a, b) => a - b).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={pick === m} className={pick === m ? "on" : ""} onClick={() => setBreakMin(m)}>
                {m} min{m === brk.minutes ? (brk.kind === "long" ? " · long" : " · short") : ""}
              </button>
            ))}
            <label className="pomo-break-custom">
              <input className="field" type="number" min={1} max={120} value={pick} aria-label="Break minutes"
                onChange={(e) => setBreakMin(NUM(e.target.value, 1, 120))} /> min
            </label>
          </div>
          <div className="pomo-actions">
            <button type="button" className="btn primary big"
              onClick={() => pomo.startBreak(pick >= settings.long ? "long" : brk.kind === "long" && pick === brk.minutes ? "long" : "short", pick)}>
              Start {pick}-min break
            </button>
            <button type="button" className="btn tonal" onClick={pomo.logUntilNow}
              title="Count the extra time too: the session ends now">
              Log until now (+{Math.max(0, Math.round((now - timer.end) / 60000))} min)
            </button>
            <button type="button" className="btn ghost" onClick={pomo.finish}>Done for now</button>
          </div>
        </>
      )}

      {timer.phase === "break" && (
        <div className="pomo-actions">
          {paused
            ? <button type="button" className="btn primary big" onClick={pomo.resume}>Resume</button>
            : <button type="button" className="btn tonal big" onClick={pomo.pause}>Pause</button>}
          <button type="button" className="btn ghost" onClick={() => { pomo.finish(); pomo.startFocus(label); }}>Skip break, focus now</button>
          <button type="button" className="btn ghost" onClick={pomo.finish}>End break</button>
        </div>
      )}

      <button type="button" className="pomo-settings-toggle" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
        {showSettings ? "▾" : "▸"} Timer settings · {settings.focus}/{settings.short}/{settings.long} min, long break every {settings.every}
      </button>
      {showSettings && <SettingsForm s={settings} onChange={pomo.setSettings} onResetRound={pomo.resetRound} />}
    </div>
  );
}

function SettingsForm({ s, onChange, onResetRound }: { s: PomoSettings; onChange: (s: PomoSettings) => void; onResetRound: () => void }) {
  const field = (k: keyof PomoSettings, label: string, max: number, unit = "min") => (
    <label className="pomo-set">
      <span>{label}</span>
      <span className="pomo-set-input">
        <input className="field" type="number" min={1} max={max} value={s[k]}
          onChange={(e) => onChange({ ...s, [k]: NUM(e.target.value, 1, max) })} />
        {unit}
      </span>
    </label>
  );
  return (
    <div className="pomo-settings">
      {field("focus", "Focus", 180)}
      {field("short", "Short break", 60)}
      {field("long", "Long break", 120)}
      {field("every", "Long break after", 12, "sessions")}
      <button type="button" className="btn ghost small" onClick={onResetRound}>Start a new round</button>
    </div>
  );
}

function StatsTab({ pomo }: { pomo: PomoApi }) {
  const weekStart = dateKey(startOfWeek(new Date()));
  const s = useMemo(() => stats(pomo.logs, new Date(), weekStart), [pomo.logs, weekStart]);
  const [adding, setAdding] = useState(false);
  const [mins, setMins] = useState(pomo.settings.focus);
  const [label, setLabel] = useState("");
  const today = dateKey(new Date());
  const max = Math.max(1, ...s.week.map((d) => d.sessions));
  const [hover, setHover] = useState<number | null>(null);

  const tile = (title: string, big: string, small: string) => (
    <div className="pomo-tile"><span className="pomo-tile-title">{title}</span><span className="pomo-tile-big">{big}</span><span className="pomo-tile-small">{small}</span></div>
  );
  const when = (t: number) => {
    const d = new Date(t);
    const k = dateKey(d);
    return `${k === today ? "Today" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ${fmtTime(d.getHours() * 60 + d.getMinutes())}`;
  };

  return (
    <div className="pomo-stats">
      <div className="pomo-tiles">
        {tile("Today", `🍅 ${s.today.sessions}`, minutesLabel(s.today.minutes))}
        {tile("This week", `${s.weekTotal.sessions}`, minutesLabel(s.weekTotal.minutes))}
        {tile("Streak", `${s.streak}`, s.streak === 1 ? "day" : "days")}
        {tile("All time", `${s.total.sessions}`, minutesLabel(s.total.minutes))}
      </div>

      <figure className="pomo-chart">
        <figcaption>Sessions this week</figcaption>
        <div className="pomo-bars" onPointerLeave={() => setHover(null)}>
          {s.week.map((d, i) => {
            const day = new Date(d.key + "T00:00");
            return (
              <div key={d.key} className={`pomo-bar-col${d.key === today ? " today" : ""}`}
                onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                aria-label={`${day.toLocaleDateString(undefined, { weekday: "long" })}: ${d.sessions} sessions, ${minutesLabel(d.minutes)}`}>
                {hover === i && (
                  <div className="pomo-tip" role="tooltip">
                    <strong>{day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</strong>
                    <span>{d.sessions} {d.sessions === 1 ? "session" : "sessions"} · {minutesLabel(d.minutes)}</span>
                  </div>
                )}
                <div className="pomo-bar-track">
                  {d.sessions > 0 && <div className="pomo-bar" style={{ height: `${(d.sessions / max) * 100}%` }} />}
                </div>
                <span className="pomo-bar-day">{day.toLocaleDateString(undefined, { weekday: "narrow" })}</span>
              </div>
            );
          })}
        </div>
        <table className="sr-only">
          <caption>Sessions this week</caption>
          <thead><tr><th>Day</th><th>Sessions</th><th>Minutes</th></tr></thead>
          <tbody>{s.week.map((d) => <tr key={d.key}><td>{d.key}</td><td>{d.sessions}</td><td>{d.minutes}</td></tr>)}</tbody>
        </table>
      </figure>

      {s.labels.length > 0 && (
        <div className="pomo-section">
          <div className="pomo-section-title">What you focused on</div>
          <ul className="pomo-labels">
            {s.labels.slice(0, 6).map((l) => (
              <li key={l.label}><span>{l.label}</span><span className="pomo-num">{l.sessions} · {minutesLabel(l.minutes)}</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="pomo-section">
        <div className="pomo-section-title">
          Recent
          <span className="spacer" />
          {!adding && <button type="button" className="btn ghost small" onClick={() => setAdding(true)}>+ Log a session</button>}
        </div>
        {adding && (
          <form className="pomo-add" onSubmit={(e) => {
            e.preventDefault();
            const end = Date.now();
            pomo.addLog({ start: end - mins * 60_000, end, minutes: mins, source: "manual", ...(label.trim() ? { label: label.trim() } : {}) });
            setAdding(false); setLabel("");
          }}>
            <input className="field" type="number" min={1} max={600} value={mins} aria-label="Minutes" onChange={(e) => setMins(NUM(e.target.value, 1, 600))} />
            <span>min, ending now, on</span>
            <input className="field" value={label} placeholder="label (optional)" aria-label="Label" onChange={(e) => setLabel(e.target.value)} />
            <button type="submit" className="btn primary small">Log</button>
            <button type="button" className="btn ghost small" onClick={() => setAdding(false)}>Cancel</button>
          </form>
        )}
        {s.recent.length === 0 ? <p className="hint">No sessions yet. Start a timer, or log a time block from its editor.</p> : (
          <ul className="pomo-recent">
            {s.recent.map((l) => (
              <li key={l.id}>
                <span className="pomo-when">{when(l.start)}</span>
                <span className="pomo-what">{l.source === "block" ? "▦ " : "🍅 "}{l.label ?? "No label"}</span>
                <span className="pomo-num">{minutesLabel(l.minutes)}</span>
                <button type="button" className="icon-btn small" aria-label={`Remove ${l.label ?? "session"}`} title="Remove"
                  onClick={() => pomo.removeLog(dateKey(new Date(l.start)), l.id)}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

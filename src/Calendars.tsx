import { useEffect, useState } from "react";
import type { CalendarSource, useCalendars } from "./calendar";
import { COLORS, newId } from "./store";

type Props = ReturnType<typeof useCalendars> & { onClose: () => void };

export function Calendars({ sources, setSources, feeds, refreshOne, onClose }: Props) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [color, setColor] = useState<string>("sky");

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const add = () => {
    if (!url.trim()) return;
    const s: CalendarSource = { id: newId(), name: name.trim() || "Calendar", url: url.trim(), color };
    setSources([...sources, s]);
    setName("");
    setUrl("");
  };

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Calendars</h2>
        <p className="hint">
          Events from these calendars show up read-only. Paste a calendar's ICS link:
          in Google Calendar it's <em>Settings → your calendar → Secret address in iCal format</em>;
          in iCloud, share the calendar as <em>Public</em>; in Outlook, <em>Settings → Shared calendars → Publish</em>.
        </p>

        {sources.length > 0 && (
          <ul className="cal-list">
            {sources.map((s) => {
              const f = feeds[s.id];
              const status = f?.loading ? "Updating…" : f?.error ? `Couldn't load: ${f.error}` : f?.feed ? "Synced" : "";
              return (
                <li key={s.id} className={`cal-item c-${s.color}`}>
                  <span className="cal-dot" />
                  <div className="cal-meta">
                    <span className="cal-name">{s.name}</span>
                    <span className={`cal-status${f?.error ? " err" : ""}`}>{status}</span>
                  </div>
                  <button className="icon-btn small" aria-label={`Refresh ${s.name}`} onClick={() => refreshOne(s)}>↻</button>
                  <button className="icon-btn small" aria-label={`Remove ${s.name}`}
                    onClick={() => setSources(sources.filter((x) => x.id !== s.id))}>✕</button>
                </li>
              );
            })}
          </ul>
        )}

        <form className="cal-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="field" placeholder="Name (e.g. Work)" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="field" type="url" inputMode="url" placeholder="https://… or webcal://… .ics link"
            value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className="swatches">
            {COLORS.map((c) => (
              <button type="button" key={c} aria-label={c}
                className={`swatch c-${c}${color === c ? " on" : ""}`} onClick={() => setColor(c)} />
            ))}
          </div>
          <div className="row actions">
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={onClose}>Done</button>
            <button type="submit" className="btn primary" disabled={!url.trim()}>Add calendar</button>
          </div>
        </form>
      </div>
    </div>
  );
}

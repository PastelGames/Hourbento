import { useEffect } from "react";
import { colorVars, usePalette } from "./palette";
import { openUrl } from "./platform";
import type { DayEvent } from "./Timeline";

const URL_RE = /(https?:\/\/[^\s<>"')]+)/g;

/** Plain text with web links turned into buttons that open in the browser. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <button key={i} type="button" className="inline-link" onClick={() => openUrl(p)}>{p}</button>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function EventSheet({ event, onClose }: { event: DayEvent; onClose: () => void }) {
  const palette = usePalette();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const time = event.allDay
    ? "All day"
    : `${event.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} – ${event.end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" style={colorVars(event.color, palette)} onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="event-head">
          <span className="cal-dot" />
          <span className="event-cal">{event.calendar} · read-only</span>
        </div>
        <h2 className="sheet-title">{event.title}</h2>
        <div className="event-time">{time}</div>
        {event.location && (
          <div className="event-line">📍 <Linkified text={event.location} /></div>
        )}
        {event.url && (
          <div className="event-line">🔗 <button type="button" className="inline-link" onClick={() => openUrl(event.url!)}>{event.url}</button></div>
        )}
        {event.description && <div className="event-desc"><Linkified text={event.description} /></div>}
        <div className="row actions">
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

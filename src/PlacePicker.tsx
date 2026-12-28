import { useEffect, useMemo, useRef, useState } from "react";
import { hasPlaces, isLocated, knownPlaces, matchPlaces, searchPlaces, spotKey, whereIAm, type Located, type Place } from "./places";
import { mapsUrl, openUrl } from "./platform";

const isLink = (s: string) => /^https?:\/\//i.test(s.trim());

/**
 * A place: type to search (Apple Maps on iPhone and iPad, places used before
 * anywhere), or just leave what's typed. A picked one can be renamed ("Home").
 */
export function PlacePicker({ value, onChange, placeholder = "Add a location" }: {
  value?: Place;
  onChange: (p?: Place) => void;
  placeholder?: string;
}) {
  const located = isLocated(value);
  const [focused, setFocused] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [found, setFound] = useState<Located[]>([]);
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const typed = located ? "" : value?.name ?? "";
  const known = useMemo(() => (focused ? knownPlaces() : []), [focused]);

  // search once typing pauses
  useEffect(() => {
    setFound([]);
    setNote("");
    const q = typed.trim();
    if (!focused || !hasPlaces() || q.length < 3 || isLink(q)) return;
    let live = true;
    const t = window.setTimeout(() => {
      searchPlaces(q).then(
        (r) => { if (live) { setFound(r); if (!r.length) setNote("No places found."); } },
        (e) => { if (live) setNote(String(e)); },
      );
    }, 400);
    return () => { live = false; window.clearTimeout(t); };
  }, [typed, focused]);

  const pick = (p: Located) => { onChange(p); setFocused(false); };
  const here = async () => {
    setNote("Finding where you are…");
    try { pick(await whereIAm()); setNote(""); } catch (e) { setNote(String(e)); }
  };

  const before = isLink(typed) ? [] : matchPlaces(known, typed).slice(0, 4);
  const spots = new Set(before.map(spotKey));
  const list = [...before, ...found.filter((p) => !spots.has(spotKey(p)))];
  const open = focused && !located;

  return (
    <div className="place-pick">
      <div className="link-row">
        <span className="link-icon" aria-hidden>📍</span>
        {located && !renaming ? (
          <span className="place-name" title={value.address}>
            <strong>{value.name}</strong>
            {value.address && value.address !== value.name && <small>{value.address}</small>}
          </span>
        ) : (
          <input ref={input} className="link-input" placeholder={placeholder} aria-label={renaming ? "Name of this place" : "Location"} autoComplete="off"
            value={value?.name ?? ""} autoFocus={renaming}
            onFocus={() => setFocused(true)}
            onBlur={() => { if (renaming) setRenaming(false); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && renaming) { e.preventDefault(); setRenaming(false); }
              else if (e.key === "Escape" && open && list.length) { e.stopPropagation(); setFocused(false); }
            }}
            onChange={(e) => {
              setFocused(true);
              const name = e.target.value;
              onChange(renaming ? { ...value!, name } : name ? { name } : undefined);
            }} />
        )}
        {value?.name.trim() && !renaming && (
          <button type="button" className="btn ghost small" onClick={() => openUrl(mapsUrl(value.name, isLocated(value) ? value : undefined))}>
            {!located && isLink(value.name) ? "Open" : "Directions"}
          </button>
        )}
        {located && !renaming && <>
          <button type="button" className="btn ghost small" onClick={() => setRenaming(true)}>Rename</button>
          <button type="button" className="task-x place-x" aria-label="Remove location" onClick={() => onChange(undefined)}>✕</button>
        </>}
      </div>
      {open && (list.length > 0 || note || (hasPlaces() && !typed.trim())) && (
        <div className="task-suggest place-list">
          {hasPlaces() && !typed.trim() && (
            <button type="button" className="task-suggest-item" onClick={here}><span aria-hidden>🧭</span> Where I am now</button>
          )}
          {list.map((p) => (
            <button key={`${p.name}@${spotKey(p)}`} type="button" className="task-suggest-item" onClick={() => pick(p)}>
              <span className="place-name"><strong>{p.name}</strong>{p.address && p.address !== p.name && <small>{p.address}</small>}</span>
            </button>
          ))}
          {note && <span className="task-suggest-hint" role="status">{note}</span>}
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import { PlacePicker } from "./PlacePicker";
import { estimate, isLocated, knownPlaces, spotKey, type Located, type Place, type TravelMode, type Trip } from "./places";

const KEY = "planner:travel-from"; // how you last travelled, on this device
const lastTrip = (): Trip => {
  try { return { mode: "drive", ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { mode: "drive" }; }
};
const MODES: [TravelMode, string][] = [["drive", "🚗 Drive"], ["walk", "🚶 Walk"], ["transit", "🚆 Transit"]];

/** Fill in a block's travel time from Apple Maps (iPhone and iPad app). */
export function TravelEstimate({ place, trip: saved, day, start, end, onChange }: {
  place: Located; trip?: Trip; day: string; start: number; end: number;
  onChange: (t: { travel: number; travelBack: number; trip: Trip }) => void;
}) {
  const [trip, setTrip] = useState<Trip>(() => saved ?? lastTrip());
  const [other, setOther] = useState<Place | null>(null); // typing another place to start from
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const known = useMemo(() => {
    const all = knownPlaces().filter((p) => spotKey(p) !== spotKey(place));
    return trip.from && !all.some((p) => spotKey(p) === spotKey(trip.from!)) ? [trip.from, ...all] : all;
  }, [place, trip.from]);

  const run = async () => {
    setState({ busy: true });
    try {
      const t = await estimate(place, trip, day, start, end);
      localStorage.setItem(KEY, JSON.stringify(trip));
      onChange({ ...t, trip });
      setState({});
    } catch (e) {
      setState({ error: String(e) });
    }
  };

  return (
    <div className="travel-est">
      <div className="travel-est-row">
        <select className="field" aria-label="How you travel" value={trip.mode} onChange={(e) => setTrip({ ...trip, mode: e.target.value as TravelMode })}>
          {MODES.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
        </select>
        <select className="field" aria-label="Travel from" value={other ? "other" : trip.from ? spotKey(trip.from) : "here"}
          onChange={(e) => {
            const v = e.target.value;
            setOther(v === "other" ? { name: "" } : null);
            if (v !== "other") setTrip({ mode: trip.mode, ...(v === "here" ? {} : { from: known.find((p) => spotKey(p) === v) }) });
          }}>
          <option value="here">from where I am</option>
          {known.map((p) => <option key={spotKey(p)} value={spotKey(p)}>from {p.name}</option>)}
          <option value="other">from another place…</option>
        </select>
        <button type="button" className="btn tonal small" disabled={state.busy || !!other} onClick={run}>{state.busy ? "Looking…" : "Estimate"}</button>
      </div>
      {other && (
        <PlacePicker value={other} placeholder="Start from…" onChange={(p) => {
          if (isLocated(p)) { setTrip({ mode: trip.mode, from: p }); setOther(null); } else setOther(p ?? { name: "" });
        }} />
      )}
      {state.error && <p className="hint" role="status">{state.error}</p>}
    </div>
  );
}

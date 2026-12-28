import { useEffect, useState } from "react";
import { placeAlertsOn } from "./notify";
import { allowLocation, hasPlaces, isLocated, locationStatus, type LocationStatus, type Place } from "./places";

/** Location permission on this device; asks for it when it hasn't been yet. */
export function LocationAccess({ ask }: { ask?: boolean }) {
  const [status, setStatus] = useState<LocationStatus | null>(null);
  const request = () => void allowLocation().then((s) => {
    setStatus(s);
    window.dispatchEvent(new Event("location-allowed"));
  }, () => {});
  useEffect(() => {
    if (!hasPlaces()) return;
    void locationStatus().then((s) => { setStatus(s); if (ask && s.location === "prompt") request(); }, () => {});
  }, [ask]);
  if (!status) return null;
  if (status.location === "prompt") return <button type="button" className="btn tonal small" onClick={request}>Allow location</button>;
  if (status.location === "denied") return <p className="hint remind-warn">Hourbento can't use your location, so these won't come. Allow it in Settings → Apps → Hourbento → Location.</p>;
  if (!status.precise) return <p className="hint remind-warn">Turn on Precise Location in Settings → Apps → Hourbento → Location, or these won't come.</p>;
  return null;
}

/** Under a task's place: what's still needed for the reminder to come. */
export function PlaceHint({ place }: { place: Place }) {
  if (!hasPlaces()) return <p className="hint">Your iPhone or iPad reminds you, once Hourbento has been opened there.</p>;
  return (
    <>
      {!placeAlertsOn() && <p className="hint remind-warn">Reminders for places are off on this device. Turn them on with 🔕 at the top.</p>}
      {!isLocated(place) && <p className="hint">Pick a suggestion to say exactly where. Otherwise the nearest match is used.</p>}
      {placeAlertsOn() && isLocated(place) && <LocationAccess ask />}
    </>
  );
}

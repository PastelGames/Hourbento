// Small shims so the same code runs in a browser and inside the Tauri app.

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** iPhone or iPad (iPadOS reports itself as a Mac with touch). */
export const isIOS = () =>
  /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * In the app, the page shouldn't pinch- or double-tap-zoom like a web page
 * (iOS also zooms into small text fields on focus). The website stays zoomable.
 */
export function lockAppZoom() {
  if (!isTauri()) return;
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
  document.documentElement.classList.add("native-app");
  // WebKit's own pinch gesture events; cancelling them stops a pinch zoom.
  for (const type of ["gesturestart", "gesturechange"]) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
}

/** Add https:// when a link was typed without a scheme. */
export function normalizeUrl(raw: string) {
  const s = raw.trim();
  if (!s) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return `https://${s}`;
}

/** Directions to a place in the device's maps, or the link itself if the location is one. */
export function mapsUrl(location: string, at?: { lat: number; lng: number }) {
  const s = at ? `${at.lat},${at.lng}` : location.trim();
  if (/^https?:\/\//i.test(s)) return s;
  const to = encodeURIComponent(s);
  return isIOS() || /Mac/i.test(navigator.platform)
    ? `https://maps.apple.com/?daddr=${to}`
    : `https://www.google.com/maps/dir/?api=1&destination=${to}`;
}

/** Open a link in the system browser (Tauri) or a new tab (web). */
export async function openUrl(url: string) {
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Fetch text from another site. The Tauri HTTP plugin isn't bound by CORS;
 * in the browser dev server, requests go through a local proxy instead.
 */
export async function fetchText(url: string): Promise<string> {
  let res: Response;
  if (isTauri()) {
    const { fetch } = await import("@tauri-apps/plugin-http");
    res = await fetch(url);
  } else if (import.meta.env.DEV) {
    res = await fetch(`/__ics?url=${encodeURIComponent(url)}`);
  } else {
    res = await fetch(url);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Small shims so the same code runs in a browser and inside the Tauri app.

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Add https:// when a link was typed without a scheme. */
export function normalizeUrl(raw: string) {
  const s = raw.trim();
  if (!s) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return `https://${s}`;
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

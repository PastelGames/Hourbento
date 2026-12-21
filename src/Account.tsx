import { useEffect, useState, type FormEvent } from "react";
import type { Account as AccountApi } from "./cloud";
import type { SyncStatus } from "./sync";

type Props = { account: AccountApi; onClose: () => void };

export function statusText(s: SyncStatus): string {
  const ago = (t?: number) => (t ? ` · ${relative(t)}` : "");
  switch (s.state) {
    case "off": return "Not syncing";
    case "syncing": return "Syncing…";
    case "synced": return `Synced${ago(s.last)}`;
    case "offline": return "Offline: changes will upload when you're back online";
    case "error": return `Couldn't sync: ${s.message}`;
  }
}

function relative(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function Account({ account, onClose }: Props) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState<"delete" | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    const t = setInterval(() => tick((n) => n + 1), 15_000); // keep "x min ago" fresh
    return () => {
      window.removeEventListener("keydown", esc);
      clearInterval(t);
    };
  }, [onClose]);

  const attempt = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      await account.sendCode(email.trim());
      setStep("code");
    });
  };
  const verify = (e: FormEvent) => {
    e.preventDefault();
    void attempt(() => account.verifyCode(email.trim(), code.replace(/\s/g, "")));
  };

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Sync</h2>

        {!account.configured ? (
          <p className="hint">
            This build has no sync server set up. See <em>Sync</em> in the README to connect one.
          </p>
        ) : account.email ? (
          <>
            <div className="acct-card">
              <div className="acct-email">{account.email}</div>
              <div className={`acct-status s-${account.status.state}`} role="status">{statusText(account.status)}</div>
            </div>
            <p className="hint">
              Your blocks, default week, colour palettes and calendar list sync to every device you
              sign in on. Calendar events still come from each calendar's own link.
            </p>
            <div className="row acct-actions">
              <button type="button" className="btn tonal" onClick={account.syncNow}>Sync now</button>
              <button type="button" className="btn ghost" disabled={busy}
                onClick={() => attempt(() => account.signOut(false))}
                title="Your plans stay on this device">Sign out</button>
              <button type="button" className="btn ghost" disabled={busy}
                onClick={() => attempt(() => account.signOut(true))}
                title="They stay in your account">Sign out and remove plans here</button>
            </div>
            <div className="acct-danger">
              <button type="button" className="btn ghost danger small" disabled={busy}
                onClick={() => (armed === "delete" ? attempt(account.deleteAccount) : setArmed("delete"))}>
                {armed === "delete" ? "Tap again: deletes the account and its synced plans" : "Delete account"}
              </button>
              {armed === "delete" && <span className="hint">Plans on this device are kept.</span>}
            </div>
          </>
        ) : step === "email" ? (
          <form className="acct-form" onSubmit={send}>
            <p className="hint">
              Sign in to keep your plans on all your devices. We'll email you a code; no password.
            </p>
            <input className="field" type="email" autoComplete="email" inputMode="email" required
              placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <div className="row actions">
              <span className="spacer" />
              <button type="button" className="btn ghost" onClick={onClose}>Not now</button>
              <button type="submit" className="btn primary" disabled={busy || !email.includes("@")}>
                {busy ? "Sending…" : "Email me a code"}
              </button>
            </div>
          </form>
        ) : (
          <form className="acct-form" onSubmit={verify}>
            <p className="hint">Enter the code we sent to <em>{email}</em>.</p>
            <input className="field code" autoComplete="one-time-code" inputMode="numeric" required autoFocus
              placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} maxLength={12} />
            <div className="row actions">
              <button type="button" className="btn ghost" onClick={() => { setStep("email"); setCode(""); setError(null); }}>
                Use another email
              </button>
              <span className="spacer" />
              <button type="submit" className="btn primary" disabled={busy || code.replace(/\s/g, "").length < 6}>
                {busy ? "Checking…" : "Sign in"}
              </button>
            </div>
          </form>
        )}

        {error && <p className="acct-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}

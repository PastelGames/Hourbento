import { nthOf, ruleLabel, type RepeatRule } from "./series";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NTH: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", [-1]: "last" };

type Preset = { key: string; label: string; rule: RepeatRule | null };

/** The usual choices for a block on this day. */
export function presets(dayKey: string): Preset[] {
  const { nth, last, dow } = nthOf(dayKey);
  const date = Number(dayKey.slice(8));
  const out: Preset[] = [
    { key: "none", label: "Doesn't repeat", rule: null },
    { key: "day", label: "Every day", rule: { freq: "day", every: 1 } },
    { key: "weekday", label: "Every weekday", rule: { freq: "day", every: 1, weekdays: true } },
    { key: "week", label: `Weekly on ${DOW_LONG[dow]}`, rule: { freq: "week", every: 1, days: [dow] } },
    { key: "week2", label: `Every 2 weeks on ${DOW_LONG[dow]}`, rule: { freq: "week", every: 2, days: [dow] } },
    { key: "month", label: `Monthly on day ${date}`, rule: { freq: "month", every: 1 } },
  ];
  if (nth <= 4) out.push({ key: "monthnth", label: `Monthly on the ${NTH[nth]} ${DOW_LONG[dow]}`, rule: { freq: "month", every: 1, nth, nthDow: dow } });
  if (last) out.push({ key: "monthlast", label: `Monthly on the last ${DOW_LONG[dow]}`, rule: { freq: "month", every: 1, nth: -1, nthDow: dow } });
  return out;
}

const same = (a: RepeatRule | null, b: RepeatRule | null) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const norm = (r: RepeatRule | null) => r && {
  freq: r.freq, every: Math.max(1, r.every || 1), weekdays: !!r.weekdays,
  days: r.freq === "week" ? [...(r.days ?? [])].sort() : [], nth: r.nth ?? null, nthDow: r.nthDow ?? null,
};
export const sameRule = same;

type Props = { dayKey: string; value: RepeatRule | null; onChange: (r: RepeatRule | null) => void; custom: boolean; onCustom: (on: boolean) => void };

/** "Doesn't repeat / Every day / Weekly on Monday / … / Custom" and, for custom, every N units on which days. */
export function RepeatPicker({ dayKey, value, onChange, custom, onCustom }: Props) {
  const list = presets(dayKey);
  const match = custom ? undefined : list.find((p) => same(p.rule, value));
  const key = match?.key ?? "custom";
  const dow = nthOf(dayKey).dow;
  const r = value ?? { freq: "week" as const, every: 1, days: [dow] };

  return (
    <div className="repeat-pick">
      <label className="repeat-row">
        <span className="repeat-icon" aria-hidden>🔁</span>
        <select className="field" value={key} aria-label="Repeat"
          onChange={(e) => {
            if (e.target.value === "custom") { onCustom(true); onChange(r); return; }
            onCustom(false);
            onChange(list.find((p) => p.key === e.target.value)!.rule);
          }}>
          {list.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          <option value="custom">{key === "custom" && value ? `Custom: ${ruleLabel(value, dayKey)}` : "Custom…"}</option>
        </select>
      </label>
      {key === "custom" && (
        <div className="repeat-custom">
          <span>Every</span>
          <input className="field" type="number" min={1} max={99} value={r.every} aria-label="Repeat every"
            onChange={(e) => onChange({ ...r, every: Math.max(1, Number(e.target.value) || 1) })} />
          <select className="field" value={r.freq} aria-label="Repeat unit"
            onChange={(e) => {
              const freq = e.target.value as RepeatRule["freq"];
              onChange(freq === "week" ? { freq, every: r.every, days: [dow] } : { freq, every: r.every });
            }}>
            <option value="day">{r.every === 1 ? "day" : "days"}</option>
            <option value="week">{r.every === 1 ? "week" : "weeks"}</option>
            <option value="month">{r.every === 1 ? "month" : "months"}</option>
          </select>
          {r.freq === "week" && (
            <span className="repeat-days" role="group" aria-label="On">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const on = (r.days ?? [dow]).includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} className={on ? "on" : ""} aria-label={DOW_LONG[d]}
                    onClick={() => {
                      const cur = r.days ?? [dow];
                      const next = on ? cur.filter((x) => x !== d) : [...cur, d];
                      if (next.length) onChange({ ...r, days: next });
                    }}>
                    {DOW[d].slice(0, 2)}
                  </button>
                );
              })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

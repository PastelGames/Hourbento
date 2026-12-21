import { presets, RepeatPicker, sameRule } from "./RepeatPicker";
import type { RepeatRule } from "./series";
import { useEffect, useRef, useState } from "react";
import type { Block } from "./engine";
import { normalizeUrl, openUrl } from "./platform";
import { ColorPicker } from "./ColorPicker";
import { BlockTasks } from "./BlockTasks";
import type { TaskApi } from "./tasks";

/** How a block repeats: not at all, as part of a series, or from the default week. */
export type RepeatInfo =
  | { kind: "none" }
  | { kind: "series"; rule: RepeatRule; from: string }
  | { kind: "week" };

/** "one": just this block. "later": this and later occurrences ("make" for a block that starts repeating). "week": the default week. */
export type SaveScope = { kind: "one" } | { kind: "make"; rule: RepeatRule } | { kind: "later"; rule: RepeatRule | null } | { kind: "week" };

type Props = {
  block: Block;
  tasks: TaskApi;
  /** The day this block is on, and how it repeats (left out in the default week). */
  dayKey?: string;
  repeat?: RepeatInfo;
  onSave: (b: Block, scope?: SaveScope) => void;
  onDelete: (scope?: "one" | "later" | "week") => void;
  /** Save this block and add a copy of it right after. */
  onDuplicate?: (b: Block) => void;
  onClose: () => void;
};

const toInput = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromInput = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};

export function Editor({ block, tasks, dayKey, repeat, onSave, onDelete, onDuplicate, onClose }: Props) {
  const [draft, setDraft] = useState(block);
  const startRule = repeat?.kind === "series" ? repeat.rule : null;
  const [rule, setRule] = useState<RepeatRule | null>(startRule);
  const [custom, setCustom] = useState(() => !!startRule && !!dayKey && !presets(dayKey).some((p) => sameRule(p.rule, startRule)));
  const occurrence = repeat?.kind === "series" || repeat?.kind === "week";
  const ruleChanged = !sameRule(rule, startRule);
  const [scope, setScope] = useState<"one" | "later">("one");
  const [askDelete, setAskDelete] = useState(false);
  // a new rule can only apply from here on
  const effScope = ruleChanged ? "later" : scope;
  const title = useRef<HTMLInputElement>(null);

  useEffect(() => {
    title.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const clean = (): Block => {
    let end = draft.end === 0 ? 24 * 60 : draft.end; // 12:00am end means midnight
    if (end <= draft.start) end = Math.min(24 * 60, draft.start + 15);
    const notes = draft.notes?.trim() || undefined;
    const url = normalizeUrl(draft.url ?? "") || undefined;
    return { ...draft, end, notes, url };
  };
  const save = () => {
    const b = clean();
    if (!repeat || !dayKey) return onSave(b);
    if (repeat.kind === "none") return onSave(b, rule ? { kind: "make", rule } : undefined);
    if (repeat.kind === "series") return onSave(b, effScope === "later" ? { kind: "later", rule } : { kind: "one" });
    return onSave(b, effScope === "later" ? { kind: "week" } : { kind: "one" });
  };

  return (
    <div className="scrim" onPointerDown={onClose}>
      <form className="sheet" noValidate onPointerDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="sheet-grip" />
        <input ref={title} className="title-input" placeholder="What are you doing?"
          value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <div className="row">
          <label>
            <span>Start</span>
            <input type="time" step={300} value={toInput(draft.start)}
              onChange={(e) => e.target.value && setDraft({ ...draft, start: fromInput(e.target.value) })} />
          </label>
          <label>
            <span>End</span>
            <input type="time" step={300} value={toInput(draft.end)}
              onChange={(e) => e.target.value && setDraft({ ...draft, end: fromInput(e.target.value) })} />
          </label>
        </div>
        <BlockTasks api={tasks} taskIds={draft.taskIds ?? []}
          onChange={(ids) => setDraft({ ...draft, taskIds: ids.length ? ids : undefined })} />
        <textarea className="notes-input" placeholder="Notes" rows={3}
          value={draft.notes ?? ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        <div className="link-row">
          <span className="link-icon" aria-hidden>🔗</span>
          <input className="link-input" type="url" inputMode="url" placeholder="Add a link"
            value={draft.url ?? ""} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          {draft.url?.trim() && (
            <button type="button" className="btn ghost small" onClick={() => openUrl(normalizeUrl(draft.url!))}>
              Open
            </button>
          )}
        </div>
        <ColorPicker value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
        {repeat && dayKey && (repeat.kind === "week" ? (
          <p className="hint repeat-note">🔁 Part of your default week: every {new Date(dayKey + "T00:00").toLocaleDateString(undefined, { weekday: "long" })}.</p>
        ) : (
          <RepeatPicker dayKey={dayKey} value={rule} onChange={setRule} custom={custom} onCustom={setCustom} />
        ))}
        {occurrence && (
          <div className="seg repeat-scope" role="radiogroup" aria-label="Save for">
            {([["one", "Just this one"], ["later", repeat?.kind === "week" ? "Every week" : "This and later"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={effScope === k} className={effScope === k ? "on" : ""}
                disabled={k === "one" && ruleChanged} onClick={() => setScope(k)}>{label}</button>
            ))}
          </div>
        )}
        {askDelete ? (
          <div className="row actions delete-ask">
            <span className="delete-ask-label">Delete</span>
            <button type="button" className="btn ghost danger" onClick={() => onDelete("one")}>Just this one</button>
            <button type="button" className="btn danger-solid small" onClick={() => onDelete(repeat?.kind === "week" ? "week" : "later")}>
              {repeat?.kind === "week" ? "Remove from default week" : "This and later"}
            </button>
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={() => setAskDelete(false)}>Cancel</button>
          </div>
        ) : (
        <div className="row actions">
          <button type="button" className="btn ghost danger" onClick={() => (occurrence ? setAskDelete(true) : onDelete())}>Delete</button>
          {onDuplicate && (
            <button type="button" className="btn ghost" title="Save, and add a copy right after this block"
              onClick={() => onDuplicate(clean())}>Duplicate</button>
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary">Save</button>
        </div>
        )}
      </form>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import type { Block } from "./engine";
import { normalizeUrl, openUrl } from "./platform";
import { ColorPicker } from "./ColorPicker";
import { BlockTasks } from "./BlockTasks";
import type { TaskApi } from "./tasks";

type Props = {
  block: Block;
  tasks: TaskApi;
  onSave: (b: Block) => void;
  onDelete: () => void;
  /** Save this block and add a copy of it right after. */
  onDuplicate?: (b: Block) => void;
  onClose: () => void;
};

const toInput = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromInput = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};

export function Editor({ block, tasks, onSave, onDelete, onDuplicate, onClose }: Props) {
  const [draft, setDraft] = useState(block);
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
  const save = () => onSave(clean());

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
        <div className="row actions">
          <button type="button" className="btn ghost danger" onClick={onDelete}>Delete</button>
          {onDuplicate && (
            <button type="button" className="btn ghost" title="Save, and add a copy right after this block"
              onClick={() => onDuplicate(clean())}>Duplicate</button>
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary">Save</button>
        </div>
      </form>
    </div>
  );
}

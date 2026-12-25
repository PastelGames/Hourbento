import { useState } from "react";
import type { Step } from "./engine";
import { nextPriority, parseStep } from "./steps";
import { PRIORITY_LABEL } from "./tasks";
import { Check } from "./TaskRow";

type Props = {
  steps: Step[];
  onChange: (steps: Step[]) => void;
  /** Part of a repeating block: say that each day starts fresh. */
  repeating: boolean;
};

/** The Steps section of the block editor: the block's own checklist. */
export function BlockSteps({ steps, onChange, repeating }: Props) {
  const [text, setText] = useState("");
  const set = (id: string, patch: Partial<Step>) => onChange(steps.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const add = () => {
    const s = parseStep(text);
    if (s) onChange([...steps, s]);
    setText("");
  };
  const move = (i: number, d: number) => {
    const next = [...steps];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  return (
    <div className="block-tasks block-steps">
      <div className="block-tasks-head">
        Steps{steps.length > 0 && <span className="steps-count"> · {steps.filter((s) => s.done).length}/{steps.length}</span>}
      </div>
      {steps.map((s, i) => (
        <div key={s.id} className={`step-row${s.done ? " done" : ""}`}>
          <Check done={!!s.done} priority={s.priority} label={s.title} onToggle={() => set(s.id, { done: !s.done })} />
          <input className="step-title" value={s.title} aria-label="Step"
            onChange={(e) => set(s.id, { title: e.target.value })}
            onBlur={() => !s.title.trim() && onChange(steps.filter((x) => x.id !== s.id))}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          <button type="button" className={`step-prio${s.priority ? ` p${s.priority}` : ""}`}
            aria-label={`Priority: ${s.priority ? PRIORITY_LABEL[s.priority] : "none"}`}
            title={`Priority: ${s.priority ? PRIORITY_LABEL[s.priority] : "none"} (tap to change)`}
            onClick={() => set(s.id, { priority: nextPriority(s.priority) })}>
            {s.priority ? `!${s.priority}` : "⚑"}
          </button>
          <button type="button" className="step-move" aria-label={`Move "${s.title}" up`} disabled={i === 0}
            onClick={() => move(i, -1)}>↑</button>
          <button type="button" className="task-x" aria-label={`Delete step "${s.title}"`} title="Delete step"
            onClick={() => onChange(steps.filter((x) => x.id !== s.id))}>✕</button>
        </div>
      ))}
      <input className="task-input" placeholder="Add a step… !1 for high priority" value={text} enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() && add()}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); add(); } // don't save the whole block
        }} />
      {repeating && steps.length > 0 && <div className="task-suggest-hint">Each day starts with these unticked.</div>}
    </div>
  );
}

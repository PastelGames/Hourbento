import { useEffect, useState } from "react";
import { ColorPicker } from "./ColorPicker";
import { inkFor, type Palette, type PaletteApi } from "./palette";

const MAX_COLORS = 12;

type Props = { api: PaletteApi; onClose: () => void };

export function Palettes({ api, onClose }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const edited = api.all.find((p) => p.id === editing && !p.builtIn);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (editing ? setEditing(null) : onClose());
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, editing]);

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        {edited ? (
          <PaletteEditor palette={edited} onChange={api.update}
            onDelete={() => { api.remove(edited.id); setEditing(null); }}
            onDone={() => setEditing(null)} />
        ) : (
          <>
            <h2 className="sheet-title">Colours</h2>
            <p className="hint">
              Blocks coloured from the palette change when you switch palettes. Blocks with a
              custom colour keep it.
            </p>
            <ul className="pal-list">
              {api.all.map((p) => {
                const on = p.id === api.active.id;
                return (
                  <li key={p.id} className={`pal-row${on ? " on" : ""}`}>
                    <button className="pal-pick" role="radio" aria-checked={on} onClick={() => api.setActive(p.id)}>
                      <span className="pal-name">{p.name}{on && <span className="pal-check"> ✓</span>}</span>
                      <span className="pal-strip">
                        {p.colors.map((c, i) => <span key={i} style={{ background: c }} />)}
                      </span>
                    </button>
                    {p.builtIn ? (
                      <button className="btn ghost small" title="Make an editable copy"
                        onClick={() => setEditing(api.duplicate(p).id)}>Copy</button>
                    ) : (
                      <button className="btn ghost small" onClick={() => { api.setActive(p.id); setEditing(p.id); }}>Edit</button>
                    )}
                  </li>
                );
              })}
            </ul>
            <h3 className="pal-sub">Tasks on the plan</h3>
            <ColorPicker value={api.taskColor} onChange={api.setTaskColor} />
            <div className="row actions">
              <button type="button" className="btn ghost" onClick={() => setEditing(api.duplicate(api.active).id)}>
                New palette
              </button>
              <span className="spacer" />
              <button type="button" className="btn primary" onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PaletteEditor({ palette, onChange, onDelete, onDone }: {
  palette: Palette;
  onChange: (p: Palette) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const setColor = (i: number, c: string) =>
    onChange({ ...palette, colors: palette.colors.map((x, j) => (j === i ? c.toLowerCase() : x)) });
  const removeColor = (i: number) => onChange({ ...palette, colors: palette.colors.filter((_, j) => j !== i) });
  const addColor = () => {
    const last = palette.colors[palette.colors.length - 1] ?? "#e0577f";
    onChange({ ...palette, colors: [...palette.colors, last] });
  };

  return (
    <>
      <input className="title-input" aria-label="Palette name" value={palette.name}
        onChange={(e) => onChange({ ...palette, name: e.target.value })} />
      <p className="hint">Tap a colour to change it. Blocks use these in order, so colour 1 stays colour 1.</p>
      <div className="pal-edit">
        {palette.colors.map((c, i) => (
          <div key={i} className="pal-chip">
            <label className="pal-color" style={{ background: c, color: inkFor(c) }} title={c}>
              <input type="color" aria-label={`Colour ${i + 1}`} value={c} onChange={(e) => setColor(i, e.target.value)} />
              <span>{i + 1}</span>
            </label>
            {palette.colors.length > 1 && (
              <button className="pal-remove" aria-label={`Remove colour ${i + 1}`} onClick={() => removeColor(i)}>✕</button>
            )}
          </div>
        ))}
        {palette.colors.length < MAX_COLORS && (
          <button className="pal-add" aria-label="Add a colour" onClick={addColor}>+</button>
        )}
      </div>
      <div className="row actions">
        <button type="button" className="btn ghost danger" onClick={onDelete}>Delete palette</button>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={onDone}>Done</button>
      </div>
    </>
  );
}

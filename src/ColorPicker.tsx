import { colorVars, isCustom, resolveHex, slotOf, usePalette } from "./palette";

type Props = { value: string; onChange: (c: string) => void };

/** The active palette's swatches, plus a custom colour (system colour picker). */
export function ColorPicker({ value, onChange }: Props) {
  const palette = usePalette();
  const custom = isCustom(value);
  const selectedSlot = custom ? -1 : (slotOf(value) ?? 0) % palette.colors.length;

  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {palette.colors.map((hex, i) => (
        <button type="button" key={i} role="radio" aria-checked={selectedSlot === i} aria-label={`Colour ${i + 1}`}
          className={`swatch${selectedSlot === i ? " on" : ""}`} style={colorVars(String(i), palette)}
          title={hex} onClick={() => onChange(String(i))} />
      ))}
      <label className={`swatch custom${custom ? " on" : ""}`} title="Custom colour"
        style={custom ? colorVars(value, palette) : undefined}>
        <input type="color" aria-label="Custom colour"
          value={custom ? value : resolveHex(value, palette)}
          onChange={(e) => onChange(e.target.value.toLowerCase())} />
      </label>
    </div>
  );
}

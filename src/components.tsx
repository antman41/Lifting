import type { ComponentChildren } from 'preact';

export function Stepper({
  value, onChange, step = 1, min = 0, placeholder, label, wide, base,
}: {
  /** Starting value when empty (e.g. the target reps), so one tap lands near it. */
  base?: number;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number;
  min?: number;
  placeholder?: string;
  label?: string;
  wide?: boolean;
}) {
  const bump = (d: number) =>
    onChange(value === undefined && base !== undefined ? base : Math.max(min, Math.round(((value ?? 0) + d) * 100) / 100));
  return (
    <div class={wide ? 'stepper wide' : 'stepper'}>
      <button type="button" aria-label={`less ${label ?? ''}`} onClick={() => bump(-step)}>−</button>
      <input
        type="number"
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={value ?? ''}
        onInput={(e) => {
          const raw = (e.target as HTMLInputElement).value;
          onChange(raw === '' ? undefined : Number(raw));
        }}
      />
      <button type="button" aria-label={`more ${label ?? ''}`} onClick={() => bump(step)}>+</button>
    </div>
  );
}

export function Chips<T extends string>({
  options, selected, onToggle, render,
}: {
  options: readonly T[];
  selected: readonly T[];
  onToggle: (v: T) => void;
  render?: (v: T) => ComponentChildren;
}) {
  return (
    <div class="chips">
      {options.map((o) => (
        <button type="button" key={o} class={selected.includes(o) ? 'chip on' : 'chip'} onClick={() => onToggle(o)}>
          {render ? render(o) : o}
        </button>
      ))}
    </div>
  );
}

export function toggle<T>(list: readonly T[] | undefined, v: T): T[] {
  const l = list ?? [];
  return l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
}

export const BAND_HEX: Record<string, string> = {
  yellow: '#facc15', orange: '#fb923c', red: '#ef4444', green: '#22c55e', blue: '#3b82f6', black: '#111827', purple: '#a855f7',
};

export function BandDot({ color }: { color: string }) {
  return <span class="band-dot" style={{ background: BAND_HEX[color] ?? '#888' }} />;
}

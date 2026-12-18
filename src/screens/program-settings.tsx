import { useState } from 'preact/hooks';
import { DEFAULT_PERCENTS, type PercentTable, type WeekTemplate } from '../program';
import {
  addManualMax, getLoading, getPercents, programStates, saveLoading, savePercents, saveSeed, todayISO, useData,
} from '../store';
import { type Lift, LIFT_NAMES, LIFTS, type Week, WAVES, type WaveId, WEEK_NAMES } from '../types';

export function ProgramSettings() {
  const states = useData(programStates);
  const loading = useData(getLoading);
  const [lift, setLift] = useState<Lift>('bench');

  return (
    <>
      <h2>Program</h2>
      <div class="card">
        <div class="seg">
          {LIFTS.map((l) => (
            <button key={l} class={l === lift ? 'on' : ''} onClick={() => setLift(l)}>
              {LIFT_NAMES[l]}
            </button>
          ))}
        </div>
        {states && <PositionEditor key={lift + states[lift].max + states[lift].wave + states[lift].week} lift={lift} state={states[lift]} />}
      </div>

      <h2>Percentages · {LIFT_NAMES[lift]}</h2>
      <details class="card fold">
        <summary>Show and edit the percentage table</summary>
        <PercentEditor key={lift} lift={lift} />
      </details>

      <h2>Loading</h2>
      <div class="card">
        {loading && (
          <div class="row">
            <label class="field">
              <span>Jump (lb)</span>
              <select
                value={String(loading.increment)}
                onChange={(e) => saveLoading({ ...loading, increment: Number((e.target as HTMLSelectElement).value) })}
              >
                <option value="5">5 (2.5 lb plates)</option>
                <option value="2.5">2.5 (1.25 lb plates)</option>
                <option value="10">10 (5 lb plates)</option>
              </select>
            </label>
            <label class="field">
              <span>Bar (lb)</span>
              <input
                type="number"
                inputMode="decimal"
                value={loading.bar}
                onChange={(e) => saveLoading({ ...loading, bar: Number((e.target as HTMLInputElement).value) || 45 })}
              />
            </label>
          </div>
        )}
      </div>
    </>
  );
}

function PositionEditor({ lift, state }: { lift: Lift; state: { max: number; wave: WaveId; week: Week } }) {
  const [max, setMax] = useState(String(state.max));
  const [wave, setWave] = useState<WaveId>(state.wave);
  const [week, setWeek] = useState<Week>(state.week);
  const [msg, setMsg] = useState('');
  const dirty = Number(max) !== state.max || wave !== state.wave || week !== state.week;

  const save = async () => {
    const m = Number(max);
    if (!(m > 0)) return setMsg('Enter a max above 0.');
    if (m !== state.max) await addManualMax({ lift, date: todayISO(), max: m, source: 'manual' });
    await saveSeed({ lift, max: m, wave, week, setAt: new Date().toISOString() });
    setMsg('Saved.');
  };

  return (
    <>
      <label class="field">
        <span>Current max (lb)</span>
        <input type="number" inputMode="decimal" step="0.1" value={max} onInput={(e) => setMax((e.target as HTMLInputElement).value)} />
      </label>
      <div class="row">
        <label class="field">
          <span>Wave</span>
          <select value={wave} onChange={(e) => setWave((e.target as HTMLSelectElement).value as WaveId)}>
            {WAVES.map((w) => (
              <option key={w} value={w}>{w}</option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Week</span>
          <select value={String(week)} onChange={(e) => setWeek(Number((e.target as HTMLSelectElement).value) as Week)}>
            {([1, 2, 3, 4] as Week[]).map((w) => (
              <option key={w} value={w}>{w} · {WEEK_NAMES[w]}</option>
            ))}
          </select>
        </label>
      </div>
      <p class="muted small">The program moves forward only when you log a program day. Change this to skip ahead or fix your spot.</p>
      {dirty && <button class="btn primary" onClick={save}>Save position</button>}
      {msg && <p class="ok">{msg}</p>}
    </>
  );
}

function PercentEditor({ lift }: { lift: Lift }) {
  const table = useData(() => getPercents(lift), [lift]);
  if (!table) return null;

  const update = (fn: (t: PercentTable) => void) => {
    const t = structuredClone(table);
    fn(t);
    savePercents(lift, t);
  };

  const rows: { label: string; get: (t: PercentTable) => WeekTemplate }[] = [];
  for (const w of WAVES) for (const wk of [1, 2, 3] as const) rows.push({ label: `${w} · ${WEEK_NAMES[wk]}`, get: (t) => t[w][wk] });
  rows.push({ label: 'Deload', get: (t) => t.deload });

  return (
    <div>
      <p class="muted small">Percent of your max · reps · sets. A + marks the AMRAP set. Changes save as you type.</p>
      {rows.map((r) => (
        <div key={r.label} class="pct-block">
          <h3 class="pct-title">{r.label}</h3>
          <table class="pct">
            <tbody>
              {r.get(table).map((s, i) => (
                <tr key={i}>
                  <td>
                    <input
                      type="number" inputMode="decimal" step="0.5" value={s.pct}
                      onChange={(e) => update((t) => (r.get(t)[i].pct = Number((e.target as HTMLInputElement).value)))}
                    />%
                  </td>
                  <td>× {s.reps}{s.amrap ? '+' : ''}</td>
                  <td>{s.sets > 1 ? `${s.sets} sets` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <button
        class="btn small-btn"
        onClick={() => confirm('Reset this lift to your Juggernaut sheet?') && savePercents(lift, structuredClone(DEFAULT_PERCENTS))}
      >
        Reset to my sheet
      </button>
    </div>
  );
}

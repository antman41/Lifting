import { useRef, useState } from 'preact/hooks';
import { DAY } from '../analysis';
import { importAll } from '../backup';
import { db, setKV } from '../db';
import { addManualMax, notifyChange, saveSeed, todayISO } from '../store';
import { type Lift, LIFT_NAMES, LIFTS, type Week, WAVES, type WaveId, WEEK_NAMES } from '../types';

interface Start { max: string; wave: WaveId; week: Week }

/** First screen on a new install: who you are and where you are in the program. */
export function Setup() {
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [start, setStart] = useState<Record<Lift, Start>>({
    bench: { max: '', wave: '10s', week: 1 },
    strict: { max: '', wave: '10s', week: 1 },
  });
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const patch = (l: Lift, p: Partial<Start>) => setStart({ ...start, [l]: { ...start[l], ...p } });

  const save = async () => {
    if (LIFTS.some((l) => !(Number(start[l].max) > 0))) return setError('Enter a max for both lifts. A good guess is fine.');
    const setAt = new Date().toISOString();
    if (name.trim()) await setKV(db, 'me.name', name.trim());
    if (Number(goal) > 0) await setKV(db, 'goal.bench', Number(goal));
    // Dated yesterday, so a test logged today shows as a gain on top of it.
    const before = todayISO(new Date(Date.now() - DAY));
    for (const lift of LIFTS) await addManualMax({ lift, date: before, max: Number(start[lift].max), source: 'manual' });
    for (const lift of LIFTS) await saveSeed({ lift, max: Number(start[lift].max), wave: start[lift].wave, week: start[lift].week, setAt });
  };

  const restore = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      await importAll(db, JSON.parse(await f.text()));
      notifyChange();
    } catch (err) {
      setError(err instanceof SyntaxError ? 'That file is not valid JSON.' : (err as Error).message);
    }
  };

  return (
    <section>
      <h1>Set up your program</h1>
      <div class="card">
        <label class="field"><span>Your name</span>
          <input maxLength={20} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <label class="field"><span>Bench goal in lb (optional)</span>
          <input type="number" inputMode="decimal" value={goal} onInput={(e) => setGoal((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      {LIFTS.map((l) => (
        <div key={l}>
          <h2>{LIFT_NAMES[l]}</h2>
          <div class="card">
            <label class="field"><span>1-rep max (lb)</span>
              <input aria-label={`${LIFT_NAMES[l]} max`} type="number" inputMode="decimal" value={start[l].max} onInput={(e) => patch(l, { max: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field"><span>Wave</span>
                <select value={start[l].wave} onChange={(e) => patch(l, { wave: (e.target as HTMLSelectElement).value as WaveId })}>
                  {WAVES.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </label>
              <label class="field"><span>Week</span>
                <select value={String(start[l].week)} onChange={(e) => patch(l, { week: Number((e.target as HTMLSelectElement).value) as Week })}>
                  {([1, 2, 3, 4] as Week[]).map((w) => <option key={w} value={w}>{w} · {WEEK_NAMES[w]}</option>)}
                </select>
              </label>
            </div>
          </div>
        </div>
      ))}
      <p class="muted small" style={{ marginTop: '12px' }}>New to the program? Leave it on 10s, week 1. You can change all of this in Settings, along with your equipment.</p>
      {error && <p class="error">{error}</p>}
      <button class="btn primary" onClick={save}>Start</button>
      <button class="btn" onClick={() => file.current?.click()}>Restore from a backup file</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={restore} />
    </section>
  );
}

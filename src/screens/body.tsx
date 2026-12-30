import { useState } from 'preact/hooks';
import { ACTIVITY_LEVELS, DEFAULT_PROFILE, macroPlan, type Profile, trend } from '../body';
import { toTime } from '../analysis';
import { LineChart, SERIES } from '../charts';
import { Stepper } from '../components';
import { db, getKV, newId, setKV } from '../db';
import { notifyChange, todayISO, useData } from '../store';
import { formatDate } from './log';

async function getProfile(): Promise<Profile> {
  return { ...DEFAULT_PROFILE, ...((await getKV<Partial<Profile>>(db, 'profile')) ?? {}) };
}
async function saveProfile(p: Profile) {
  await setKV(db, 'profile', p);
  notifyChange();
}

/** Serializes profile edits. */
let profileQueue: Promise<void> = Promise.resolve();

export function Body() {
  const data = useData(async () => ({
    entries: (await db.bodyweight.toArray()).sort((a, b) => (a.date < b.date ? -1 : 1)),
    profile: await getProfile(),
  }));
  // null = not touched yet (show the last weigh-in); undefined = cleared while typing.
  const [lb, setLb] = useState<number | undefined | null>(null);
  const [date, setDate] = useState(todayISO());
  if (!data) return <section><h1>Body</h1></section>;

  const { entries, profile } = data;
  const t = trend(entries, todayISO());
  const current = t.avg7 ?? entries.at(-1)?.lb;
  const plan = current ? macroPlan(profile, current, t.lbPerWeek) : null;
  const value = lb === null ? entries.at(-1)?.lb ?? 195 : lb;

  const add = async () => {
    if (value === undefined) return;
    const existing = entries.find((e) => e.date === date);
    await db.bodyweight.put({ id: existing?.id ?? newId(), date, lb: value });
    setLb(null);
    notifyChange();
  };
  // Read the saved profile fresh so quick edits in a row don't overwrite each other.
  const patch = (p: Partial<Profile> | ((prev: Profile) => Partial<Profile>)) => {
    profileQueue = profileQueue.then(async () => {
      const prev = await getProfile();
      await saveProfile({ ...prev, ...(typeof p === 'function' ? p(prev) : p) });
    });
  };

  return (
    <section>
      <h1>Body</h1>

      <div class="card">
        <span class="label">Weigh-in (lb)</span>
        <Stepper wide label="bodyweight" value={value} step={0.2} onChange={(v) => setLb(v)} />
        <div class="row" style={{ marginTop: '8px' }}>
          <input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} />
          <button class="btn primary" style={{ marginTop: 0 }} onClick={add}>Save</button>
        </div>
        <p class="muted small" style={{ marginTop: '8px' }}>Same time each morning works best. One entry per day; saving again replaces it.</p>
      </div>

      <h2>Trend</h2>
      <div class="card">
        <div class="stat-row">
          <div class="stat"><b>{t.avg7 ?? '—'}</b><span>7-day avg</span></div>
          <div class="stat"><b>{t.lbPerWeek === undefined ? '—' : `${t.lbPerWeek > 0 ? '+' : ''}${t.lbPerWeek}`}</b><span>lb / week</span></div>
          <div class="stat"><b>{plan ? `+${plan.goalLbPerWeek}` : '—'}</b><span>goal / week</span></div>
        </div>
        {t.lbPerWeek === undefined && <p class="muted small" style={{ marginTop: '8px' }}>Weekly rate shows after 6 weigh-ins over 10+ days.</p>}
        <LineChart
          series={[
            { name: 'Weigh-ins', color: SERIES[0], points: t.points.map((p) => ({ x: toTime(p.date), y: p.lb, label: `${p.lb} lb` })) },
            { name: '7-day average', color: SERIES[1], points: t.points.map((p) => ({ x: toTime(p.date), y: p.avg7, label: `${p.avg7} lb (7-day avg)` })) },
          ]}
        />
      </div>

      <h2>Daily targets</h2>
      <div class="card">
        {plan ? (
          <>
            <div class="stat-row">
              <div class="stat"><b>{plan.calories}</b><span>kcal</span></div>
              <div class="stat"><b>{plan.protein}g</b><span>protein</span></div>
            </div>
            <div class="stat-row" style={{ marginTop: '8px' }}>
              <div class="stat"><b>{plan.carbs}g</b><span>carbs</span></div>
              <div class="stat"><b>{plan.fat}g</b><span>fat</span></div>
            </div>
            <p class="small" style={{ marginTop: '10px' }}>
              Estimated maintenance {plan.maintenance} kcal plus a surplus for +{plan.goalLbPerWeek} lb/week.
              {plan.adjustmentNote ? ` ${plan.adjustmentNote}` : ' Targets adjust once there are 2+ weeks of weigh-ins.'}
            </p>
          </>
        ) : (
          <p class="muted">Fill in the details below to get calorie and macro targets.</p>
        )}
        <details class="fold" open={!plan}>
          <summary>Your details</summary>
          <div class="seg">
            {(['male', 'female'] as const).map((s) => (
              <button key={s} class={profile.sex === s ? 'on' : ''} onClick={() => patch({ sex: s })}>{s === 'male' ? 'Male' : 'Female'}</button>
            ))}
          </div>
          <div class="row">
            <label class="field"><span>Age</span>
              <input type="number" inputMode="numeric" value={profile.age ?? ''} onChange={(e) => patch({ age: Number((e.target as HTMLInputElement).value) || undefined })} />
            </label>
            <label class="field"><span>Height (ft)</span>
              <input type="number" inputMode="numeric" value={profile.heightIn ? Math.floor(profile.heightIn / 12) : ''} onChange={(e) => { const ft = Number((e.target as HTMLInputElement).value) || 0; patch((prev) => ({ heightIn: ft * 12 + ((prev.heightIn ?? 0) % 12) })); }} />
            </label>
            <label class="field"><span>(in)</span>
              <input type="number" inputMode="numeric" value={profile.heightIn !== undefined ? profile.heightIn % 12 : ''} onChange={(e) => { const inch = Number((e.target as HTMLInputElement).value) || 0; patch((prev) => ({ heightIn: Math.floor((prev.heightIn ?? 0) / 12) * 12 + inch })); }} />
            </label>
          </div>
          <label class="field"><span>Activity</span>
            <select value={String(profile.activity)} onChange={(e) => patch({ activity: Number((e.target as HTMLSelectElement).value) })}>
              {ACTIVITY_LEVELS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
          <label class="field"><span>Gain speed</span>
            <select value={String(profile.ratePct)} onChange={(e) => patch({ ratePct: Number((e.target as HTMLSelectElement).value) })}>
              <option value="0.25">Slow and lean (0.25% of bodyweight/week)</option>
              <option value="0.35">Steady (0.35%/week)</option>
              <option value="0.5">Faster (0.5%/week)</option>
            </select>
          </label>
          <div class="row">
            <label class="field"><span>Protein g per lb</span>
              <input type="number" inputMode="decimal" step="0.1" value={profile.proteinPerLb} onChange={(e) => patch({ proteinPerLb: Number((e.target as HTMLInputElement).value) || 0.9 })} />
            </label>
            <label class="field"><span>Fat g per lb</span>
              <input type="number" inputMode="decimal" step="0.05" value={profile.fatPerLb} onChange={(e) => patch({ fatPerLb: Number((e.target as HTMLInputElement).value) || 0.4 })} />
            </label>
          </div>
        </details>
        <p class="muted small">General guidance for a lean gain, not medical advice.</p>
      </div>

      <h2>History</h2>
      <div class="card">
        {entries.length === 0 && <p class="muted">No weigh-ins yet.</p>}
        {entries.slice(-20).reverse().map((e) => (
          <div class="eq-row" key={e.id}>
            <span>{formatDate(e.date)} · <strong>{e.lb}</strong> lb</span>
            <button class="mini danger" onClick={async () => { await db.bodyweight.delete(e.id); notifyChange(); }}>Delete</button>
          </div>
        ))}
      </div>
    </section>
  );
}

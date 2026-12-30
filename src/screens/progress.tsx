import { useState } from 'preact/hooks';
import {
  accessoryList, accessorySeries, amrapPoints, consistency, DAY, findStalls, injuryEvents, mainLiftStalls,
  recurringInjuries, REST_MIN_SAMPLES, restInsights, type RestBucket, toTime, waveStats, weeklyVolume,
} from '../analysis';
import { BarChart, LineChart, SERIES } from '../charts';
import { db, getKV } from '../db';
import { allSessions, maxHistory, programStates, todayISO, useData } from '../store';
import { type Lift, LIFT_NAMES, LIFTS } from '../types';
import { formatDate } from './log';

export function Progress() {
  const data = useData(async () => {
    const sessions = await allSessions();
    const history = { bench: await maxHistory('bench'), strict: await maxHistory('strict') };
    const states = await programStates();
    const goal = await getKV<number>(db, 'goal.bench');
    return { sessions, history, states, goal };
  });
  const [lift, setLift] = useState<Lift>('bench');
  const [acc, setAcc] = useState<string>('');

  if (!data) return <section><h1>Progress</h1></section>;
  const { sessions, history, states, goal } = data;
  const today = todayISO();
  const amraps = amrapPoints(sessions);
  const accs = accessoryList(sessions).filter((a) => a.sessions >= 3);
  const accKey = acc || accs[0]?.key || '';
  const accName = accs.find((a) => a.key === accKey)?.name ?? '';
  const stalls = [...mainLiftStalls(history), ...findStalls(sessions, today)];
  const cons = consistency(sessions, today);
  const injuries = injuryEvents(sessions);
  const recurring = recurringInjuries(injuries).filter((r) => r.count >= 2);
  const vol = weeklyVolume(sessions).filter((w) => toTime(w.week) >= toTime(today) - 26 * 7 * DAY);

  return (
    <section>
      <h1>Progress</h1>

      <h2>Maxes</h2>
      <div class="card">
        <div class="stat-row">
          {LIFTS.map((l) => (
            <div class="stat" key={l}>
              <b>{states[l].max}</b>
              <span>{LIFT_NAMES[l]} max</span>
            </div>
          ))}
        </div>
        {goal && <GoalLine history={history.bench} goal={goal} />}
        <LineChart
          unit=""
          series={LIFTS.map((l, i) => ({
            name: LIFT_NAMES[l],
            color: SERIES[i],
            points: history[l].map((p) => ({ x: toTime(p.date), y: p.max, label: `${p.max} lb${p.source === 'manual' ? ' (set by hand)' : p.source === 'estimated' ? ` (estimated: ${p.note})` : ''}` })),
          }))}
        />
        <details class="max-list">
          <summary>Every max, oldest first</summary>
          {LIFTS.map((l) => (
            <div key={l}>
              <h3>{LIFT_NAMES[l]}</h3>
              {history[l].map((p) => (
                <p key={p.date} class="small">
                  {formatDate(p.date)}: <b>{p.max} lb</b>
                  <span class="muted">{p.source === 'estimated' ? ` estimated from ${p.note}` : p.source === 'manual' ? ' set by hand' : ''}</span>
                </p>
              ))}
            </div>
          ))}
        </details>
      </div>

      <div class="seg">
        {LIFTS.map((l) => (
          <button key={l} class={l === lift ? 'on' : ''} onClick={() => setLift(l)}>{LIFT_NAMES[l]}</button>
        ))}
      </div>

      <h2>+ set reps vs target</h2>
      <div class="card">
        <BarChart
          color={SERIES[LIFTS.indexOf(lift)]}
          bars={amraps.filter((p) => p.lift === lift).slice(-30).map((p) => ({
            key: p.date + p.target,
            value: p.over,
            label: `${formatDate(p.date)}: ${p.weight ?? '?'} × ${p.reps} (target ${p.target}+, ${p.over >= 0 ? '+' : ''}${p.over})${p.test ? ' · test' : ''}`,
            tick: p.date.slice(5).replace('-', '/'),
          }))}
        />
        <p class="muted small">Bars above zero = reps beyond the target. Each rep over on a test adds 2.5 lb.</p>
        <table class="data">
          <thead><tr><th>Wave</th><th>+ sets</th><th>Avg over</th><th>On tests</th></tr></thead>
          <tbody>
            {waveStats(amraps, lift).map((w) => (
              <tr key={w.wave}><td>{w.wave}</td><td>{w.sessions}</td><td>{fmtSigned(w.avgOver)}</td><td>{w.testAvgOver === null ? '—' : fmtSigned(w.testAvgOver)}</td></tr>
            ))}
          </tbody>
        </table>
        <BestWave stats={waveStats(amraps, lift)} />
      </div>

      <h2>Weekly volume · {LIFT_NAMES[lift]}</h2>
      <div class="card">
        <BarChart
          color={SERIES[LIFTS.indexOf(lift)]}
          bars={vol.map((w) => ({
            key: w.week,
            value: Math.round(w[lift] / 1000 * 10) / 10,
            label: `Week of ${formatDate(w.week)}: ${w[lift].toLocaleString()} lb lifted (${w.sessions} sessions, ${w.accessorySets} accessory sets)`,
            tick: w.week.slice(5).replace('-', '/'),
          }))}
          unit="k"
        />
        <p class="muted small">Weight × reps on working sets, last 26 weeks, in thousands of lb.</p>
      </div>

      <h2>Accessories</h2>
      <div class="card">
        {accs.length === 0 ? (
          <p class="muted">Log or import a few sessions to see trends.</p>
        ) : (
          <>
            <select value={accKey} onChange={(e) => setAcc((e.target as HTMLSelectElement).value)}>
              {accs.map((a) => <option key={a.key} value={a.key}>{a.name} ({a.sessions})</option>)}
            </select>
            <AccChart sessions={sessions} k={accKey} name={accName} weighted={!!accs.find((a) => a.key === accKey)?.weighted} />
          </>
        )}
      </div>

      <h2>Rest vs performance</h2>
      <RestCard sessions={sessions} />

      <h2>Lagging or stalling</h2>
      <div class="card">
        {stalls.length === 0 ? <p class="muted">Nothing stalling right now.</p> : stalls.map((s) => (
          <div class="insight" key={s.name}><strong>{s.name}</strong><span class="muted small">{s.detail}</span></div>
        ))}
      </div>

      <h2>Consistency · last 26 weeks</h2>
      <div class="card">
        <div class="stat-row">
          <div class="stat"><b>{cons.perWeek}</b><span>sessions / week</span></div>
          <div class="stat"><b>{cons.missedWeeks.length}</b><span>weeks missed</span></div>
          <div class="stat"><b>{cons.deloads}</b><span>deload days</span></div>
        </div>
        {cons.longestGapDays > 7 && cons.longestGapFrom && (
          <p class="muted small" style={{ marginTop: '10px' }}>Longest break: {cons.longestGapDays} days after {formatDate(cons.longestGapFrom)}.</p>
        )}
        {cons.missedWeeks.length > 0 && (
          <p class="muted small">Missed weeks starting: {cons.missedWeeks.map(formatDate).join(', ')}</p>
        )}
      </div>

      <h2>Injuries and tweaks</h2>
      <div class="card">
        {injuries.length === 0 && <p class="muted">None noted.</p>}
        {recurring.map((r) => (
          <div class="insight" key={r.area}>
            <strong>Recurring: {r.area} ({r.count}×)</strong>
            <span class="muted small">{r.dates.map(formatDate).join(', ')}</span>
          </div>
        ))}
        {injuries.slice(0, 12).map((e, i) => (
          <div class="insight" key={i}>
            <strong>{formatDate(e.date)} · {e.area}</strong>
            {e.note && <span class="small">{e.note}<br /></span>}
            <span class="muted small">Lifts that day: {e.lifts || '—'}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function AccChart({ sessions, k, name, weighted }: { sessions: Parameters<typeof accessorySeries>[0]; k: string; name: string; weighted: boolean }) {
  const ser = accessorySeries(sessions, k);
  return (
    <>
      <LineChart series={[{ name, color: SERIES[0], points: ser.map((p) => ({ x: toTime(p.date), y: p.value, label: `${p.label}${weighted ? ` (≈${p.value} lb 1-rep)` : ' reps'}` })) }]} />
      <p class="muted small">{weighted ? 'Best set each session as an estimated 1-rep max (weight × (1 + reps/30)).' : 'Most reps in a set each session.'}</p>
    </>
  );
}

function GoalLine({ history, goal }: { history: { date: string; max: number }[]; goal: number }) {
  if (history.length < 2) return null;
  const last = history.at(-1)!;
  const yearAgo = toTime(last.date) - 183 * DAY;
  const base = history.find((h) => toTime(h.date) >= yearAgo) ?? history[0];
  const months = (toTime(last.date) - toTime(base.date)) / (30.4 * DAY);
  const rate = months > 0 ? (last.max - base.max) / months : 0;
  const left = goal - last.max;
  if (left <= 0) return <p class="ok">You've hit your {goal} bench goal.</p>;
  return (
    <p class="small" style={{ margin: '10px 0 0' }}>
      {left.toFixed(1)} lb to a {goal} bench.{' '}
      {rate > 0 ? <span class="muted">At your recent pace (+{rate.toFixed(1)} lb/month) that's about {Math.ceil(left / rate)} months.</span> : null}
    </p>
  );
}

function BestWave({ stats }: { stats: ReturnType<typeof waveStats> }) {
  const withTests = stats.filter((s) => s.testAvgOver !== null);
  if (withTests.length < 2) return null;
  const best = withTests.reduce((a, b) => (b.testAvgOver! > a.testAvgOver! ? b : a));
  const worst = withTests.reduce((a, b) => (b.testAvgOver! < a.testAvgOver! ? b : a));
  return (
    <p class="small" style={{ marginTop: '10px' }}>
      You beat the target most on <strong>{best.wave}</strong> tests ({fmtSigned(best.testAvgOver!)} reps) and least on <strong>{worst.wave}</strong> ({fmtSigned(worst.testAvgOver!)}).
    </p>
  );
}

const fmtSigned = (n: number) => `${n > 0 ? '+' : ''}${n}`;

function RestCard({ sessions }: { sessions: Parameters<typeof restInsights>[0] }) {
  const r = restInsights(sessions);
  if (r.timed < 6) {
    return (
      <div class="card">
        <p class="muted small">
          Start the timer and tap Restart after each set. Each tap saves how long you rested, and after a few sessions this shows which rest
          gets you the most reps. {r.timed ? `${r.timed} timed sets so far.` : ''}
        </p>
      </div>
    );
  }
  const rows = (bs: RestBucket[], fmt: (v: number) => string) =>
    bs.filter((b) => b.n).map((b) => (
      <p key={b.label} class="small rest-row">
        <span>{b.label}</span>
        <b>{fmt(b.value!)}</b>
        <span class="muted">{b.n} set{b.n === 1 ? '' : 's'}{b.n < REST_MIN_SAMPLES ? ' (too few)' : ''}</span>
      </p>
    ));
  return (
    <div class="card">
      <p class="muted small">
        Rest is the time between Restart taps (rest plus the set).
        {r.ignored ? ` ${r.ignored} time${r.ignored === 1 ? '' : 's'} left out as mistakes (way too short or too long).` : ''}
      </p>
      <h3>+ sets: reps over target</h3>
      {r.plus.some((b) => b.n) ? rows(r.plus, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`) : <p class="muted small">No timed + sets yet.</p>}
      {r.bestPlus && <p class="ok small">Best so far: {r.bestPlus} before your + set.</p>}
      <h3>Other sets: reps kept from the set before</h3>
      {r.accessories.some((b) => b.n) ? rows(r.accessories, (v) => `${Math.round(v)}%`) : <p class="muted small">No timed sets at the same weight yet.</p>}
      {r.bestAccessories && <p class="ok small">Best so far: {r.bestAccessories} between sets.</p>}
    </div>
  );
}

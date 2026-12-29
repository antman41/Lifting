import { useEffect, useState } from 'preact/hooks';
import { db } from '../db';
import { backupIsDue } from '../backup';
import { AMRAP_GUIDE, platesPerSide, prescribe } from '../program';
import { allSessions, getEquipment, getLoading, getPercents, programStates, todayISO, useData } from '../store';
import { haveSet } from '../equipment';
import { listNames } from '../friend';
import { linkState } from '../link';
import { activeItems, getPlan } from '../plan';
import { PlanEditor } from './plan-editor';
import { suggest, suggestPlanned, type Suggestion } from '../suggest';
import { type Lift, LIFT_NAMES, LIFTS, WEEK_NAMES } from '../types';

export interface TodayProps {
  onOpenSettings: () => void;
  onStartDay: (lift: Lift, accessories: Suggestion[]) => void;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function Today({ onOpenSettings, onStartDay }: TodayProps) {
  const [due, setDue] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  useEffect(() => {
    backupIsDue(db).then(setDue);
  }, []);

  const data = useData(async () => {
    const states = await programStates();
    const loading = await getLoading();
    const percents = { bench: await getPercents('bench'), strict: await getPercents('strict') };
    const equipment = await getEquipment();
    const sessions = await allSessions();
    const today = todayISO();
    const suggestions = Object.fromEntries(
      LIFTS.map((l) => [l, suggest({ lift: l, week: states[l].week, sessions, have: haveSet(equipment), dumbbellMax: equipment.dumbbellMax, today })]),
    ) as Record<Lift, Suggestion[]>;
    const automatic = suggestions.strict;
    const plan = activeItems(await getPlan());
    if (plan.length) suggestions.strict = plan.map((i) => suggestPlanned(i, { week: states.strict.week, sessions, dumbbellMax: equipment.dumbbellMax }));
    const friends = (await linkState()).friends.map((f) => f.name);
    return { states, loading, percents, equipment, suggestions, automatic, friends };
  });

  if (editingPlan && data) {
    return <PlanEditor friends={data.friends} suggestions={data.automatic} onClose={() => { setEditingPlan(false); scrollTo(0, 0); }} />;
  }
  return (
    <section>
      <h1>Today</h1>
      {due && (
        <button class="banner" onClick={onOpenSettings}>
          Time to back up your data. Tap to export a copy.
        </button>
      )}
      {data &&
        LIFTS.map((lift) => {
          const st = data.states[lift];
          const sets = prescribe(data.percents[lift], st.max, st.wave, st.week, data.loading.increment, data.loading.bar);
          return (
            <div class="card lift-card" key={lift}>
              <div class="lift-head">
                <h2 class="lift-title">{LIFT_NAMES[lift]}</h2>
                <span class={`pill week-${st.week}`}>
                  {st.week === 4 ? 'Deload' : `${st.wave} · ${WEEK_NAMES[st.week]}`}
                </span>
              </div>
              <p class="muted small">
                Max {fmt(st.max)} lb · {AMRAP_GUIDE[st.week]}
              </p>
              <ol class="sets">
                {sets.map((x, i) => (
                  <li key={i} class={x.amrap ? 'set amrap' : 'set'}>
                    <span class="set-weight">
                      {x.weight}
                      <span class="set-exact">{fmt(x.pct)}% · {fmt(x.exact)}</span>
                    </span>
                    <span class="set-reps">
                      × {x.reps}
                      {x.amrap ? '+' : ''}
                    </span>
                    <span class="set-plates muted">{plateText(x.weight, data.loading.bar, data.equipment.plates)}</span>
                  </li>
                ))}
              </ol>
              <details class="fold acc-fold">
                <summary>Accessories ({data.suggestions[lift].length})</summary>
                <ul class="acc-list">
                  {data.suggestions[lift].map((a) => (
                    <li key={a.exercise}>
                      <div><strong>{a.exercise}</strong> <span class="acc-plan">{a.plan}</span></div>
                      <div class="muted small">{a.reason}</div>
                    </li>
                  ))}
                </ul>
              </details>
              {lift === 'strict' && (
                <button class="btn small-btn" onClick={() => { setEditingPlan(true); scrollTo(0, 0); }}>
                  {data.friends.length ? `Edit exercises with ${listNames(data.friends)}` : 'Edit exercises'}
                </button>
              )}
              <button class="btn primary" onClick={() => onStartDay(lift, data.suggestions[lift])}>
                Start {LIFT_NAMES[lift]} day
              </button>
            </div>
          );
        })}
    </section>
  );
}

function plateText(weight: number, bar: number, plates: number[]) {
  const p = platesPerSide(weight, bar, [...plates].sort((a, b) => b - a));
  return p.length ? `${p.join(' + ')} /side` : 'bar';
}

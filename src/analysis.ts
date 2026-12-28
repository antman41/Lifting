import type { MaxPoint } from './program';
import { type ExerciseEntry, type Lift, LIFTS, type Session, type SetEntry } from './types';

export const DAY = 86_400_000;
export const toTime = (iso: string) => new Date(`${iso}T12:00:00`).getTime();

/** Monday of the week containing `iso`, as YYYY-MM-DD. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const working = (e: ExerciseEntry) => e.kind !== 'warmup' && !e.skipped;

export function mainSets(s: Session, lift: Lift): SetEntry[] {
  return s.exercises.filter((e) => working(e) && e.kind === 'main' && e.lift === lift).flatMap((e) => e.sets);
}

// ---------- AMRAP vs target ----------

export interface AmrapPoint {
  date: string;
  lift: Lift;
  weight?: number;
  reps: number;
  target: number;
  over: number;
  test: boolean;
}

export function amrapPoints(sessions: Session[]): AmrapPoint[] {
  const out: AmrapPoint[] = [];
  for (const s of sessions) {
    for (const lift of LIFTS) {
      const sets = mainSets(s, lift).filter((x) => x.amrap && x.reps !== undefined);
      const last = sets.at(-1);
      if (!last) continue;
      const target = last.target ?? (s.program?.wave ? Number(s.program.wave.replace('s', '')) : undefined);
      if (target === undefined) continue;
      out.push({
        date: s.date, lift, weight: last.weight, reps: last.reps!, target, over: last.reps! - target,
        test: s.tags.includes('TEST') || s.program?.week === 3,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

const WAVE_OF: Record<number, string> = { 10: '10s', 8: '8s', 5: '5s', 3: '3s' };

export interface WaveStat {
  wave: string;
  sessions: number;
  avgOver: number;
  testAvgOver: number | null;
}

/** Average reps over target on + sets, grouped by wave (target 10/8/5/3). */
export function waveStats(points: AmrapPoint[], lift?: Lift): WaveStat[] {
  const out: WaveStat[] = [];
  for (const t of [10, 8, 5, 3]) {
    const ps = points.filter((p) => p.target === t && (!lift || p.lift === lift));
    if (!ps.length) continue;
    const tests = ps.filter((p) => p.test);
    out.push({
      wave: WAVE_OF[t],
      sessions: ps.length,
      avgOver: avg(ps.map((p) => p.over)),
      testAvgOver: tests.length ? avg(tests.map((p) => p.over)) : null,
    });
  }
  return out;
}

/** Max gained per wave from consecutive maxes, labelled by the test that produced them. */
export function maxGainsByWave(points: AmrapPoint[], lift: Lift): { wave: string; gain: number; tests: number }[] {
  const tests = points.filter((p) => p.lift === lift && p.test);
  const out: Record<string, { gain: number; tests: number }> = {};
  for (const p of tests) {
    const w = WAVE_OF[p.target];
    if (!w) continue;
    out[w] ??= { gain: 0, tests: 0 };
    out[w].gain += Math.max(0, p.over) * 2.5;
    out[w].tests++;
  }
  return Object.entries(out).map(([wave, v]) => ({ wave, ...v }));
}

// ---------- volume ----------

export interface WeekVolume {
  week: string;
  bench: number;
  strict: number;
  accessorySets: number;
  sessions: number;
}

export function weeklyVolume(sessions: Session[]): WeekVolume[] {
  const map = new Map<string, WeekVolume>();
  for (const s of sessions) {
    const wk = weekStart(s.date);
    const v = map.get(wk) ?? { week: wk, bench: 0, strict: 0, accessorySets: 0, sessions: 0 };
    v.sessions++;
    for (const lift of LIFTS) for (const x of mainSets(s, lift)) v[lift] += (x.weight ?? 0) * (x.reps ?? 0);
    for (const e of s.exercises) if (working(e) && e.kind === 'accessory') v.accessorySets += e.sets.length;
    map.set(wk, v);
  }
  return [...map.values()].sort((a, b) => (a.week < b.week ? -1 : 1));
}

// ---------- accessories ----------

/** Groups spelling variants: "Pull ups", "Pull up", "pull-ups" -> "pull up". */
export function exerciseKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[“”"']/g, '')
    .replace(/-/g, ' ')
    .replace(/\b(\w{2,}?)s\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface AccessoryPoint {
  date: string;
  /** Best estimated strength (Epley) when weighted, else best reps. */
  value: number;
  topWeight?: number;
  topReps?: number;
  bands?: string;
  label: string;
}

const epley = (w: number, r: number) => w * (1 + r / 30);

export function accessorySeries(sessions: Session[], key: string): AccessoryPoint[] {
  const out: AccessoryPoint[] = [];
  for (const s of sessions) {
    const sets = s.exercises.filter((e) => working(e) && e.kind === 'accessory' && exerciseKey(e.name) === key).flatMap((e) => e.sets);
    const real = sets.filter((x) => x.reps !== undefined && x.reps > 0);
    if (!real.length) continue;
    const weighted = real.filter((x) => (x.weight ?? 0) > 0);
    if (weighted.length) {
      const best = weighted.reduce((a, b) => (epley(b.weight!, b.reps!) > epley(a.weight!, a.reps!) ? b : a));
      out.push({ date: s.date, value: Math.round(epley(best.weight!, best.reps!)), topWeight: best.weight, topReps: best.reps, label: `${best.weight}×${best.reps}` });
    } else {
      const best = real.reduce((a, b) => (b.reps! > a.reps! ? b : a));
      const bands = best.bands?.join('+');
      out.push({ date: s.date, value: best.reps!, topReps: best.reps, bands, label: `${bands ?? 'BW'}×${best.reps}` });
    }
  }
  return out;
}

export interface AccessorySummary {
  key: string;
  name: string;
  sessions: number;
  last: string;
  weighted: boolean;
}

export function accessoryList(sessions: Session[]): AccessorySummary[] {
  const map = new Map<string, AccessorySummary & { names: Map<string, number> }>();
  for (const s of sessions) {
    for (const e of s.exercises) {
      if (!working(e) || e.kind !== 'accessory' || !e.sets.some((x) => x.reps)) continue;
      const key = exerciseKey(e.name);
      const v = map.get(key) ?? { key, name: e.name, sessions: 0, last: s.date, weighted: false, names: new Map() };
      v.sessions++;
      if (s.date > v.last) v.last = s.date;
      if (e.sets.some((x) => (x.weight ?? 0) > 0)) v.weighted = true;
      v.names.set(e.name, (v.names.get(e.name) ?? 0) + 1);
      map.set(key, v);
    }
  }
  return [...map.values()]
    .map(({ names, ...v }) => ({ ...v, name: [...names.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.sessions - a.sessions);
}

export interface Stall {
  name: string;
  detail: string;
}

/**
 * An exercise is stalling when its best recent result (last 3 sessions) is no better
 * than the 3 before, among exercises done at least 6 times in the last 6 months.
 */
export function findStalls(sessions: Session[], today: string): Stall[] {
  const cutoff = toTime(today) - 183 * DAY;
  const recent = sessions.filter((s) => toTime(s.date) >= cutoff);
  const out: Stall[] = [];
  for (const a of accessoryList(recent)) {
    if (a.sessions < 6) continue;
    const ser = accessorySeries(recent, a.key);
    if (ser.length < 6) continue;
    const last3 = Math.max(...ser.slice(-3).map((p) => p.value));
    const prev3 = Math.max(...ser.slice(-6, -3).map((p) => p.value));
    if (last3 <= prev3) out.push({ name: a.name, detail: `Best of last 3 sessions (${ser.slice(-3).map((p) => p.label).join(', ')}) isn't above the 3 before.` });
  }
  return out;
}

export function mainLiftStalls(history: Record<Lift, MaxPoint[]>): Stall[] {
  const out: Stall[] = [];
  for (const lift of LIFTS) {
    const h = history[lift];
    if (h.length < 3) continue;
    const [a, b, c] = h.slice(-3).map((p) => p.max);
    if (c <= a) out.push({ name: lift === 'bench' ? 'Bench' : 'Strict Press', detail: `Max hasn't moved over the last 3 tests (${a} → ${b} → ${c}).` });
  }
  return out;
}

// ---------- consistency ----------

export interface Consistency {
  weeks: number;
  perWeek: number;
  missedWeeks: string[];
  deloads: number;
  longestGapDays: number;
  longestGapFrom?: string;
}

export function consistency(sessions: Session[], today: string, weeks = 26): Consistency {
  const end = weekStart(today);
  const startT = toTime(end) - (weeks - 1) * 7 * DAY;
  const inRange = sessions.filter((s) => toTime(s.date) >= startT && s.date <= today);
  const counts = new Map<string, number>();
  for (const s of inRange) counts.set(weekStart(s.date), (counts.get(weekStart(s.date)) ?? 0) + 1);
  const missed: string[] = [];
  for (let i = 0; i < weeks; i++) {
    const wk = weekStart(new Date(startT + i * 7 * DAY).toISOString().slice(0, 10));
    if (!counts.has(wk)) missed.push(wk);
  }
  const dates = [...new Set(inRange.map((s) => s.date))].sort();
  let gap = 0;
  let gapFrom: string | undefined;
  for (let i = 1; i < dates.length; i++) {
    const g = (toTime(dates[i]) - toTime(dates[i - 1])) / DAY;
    if (g > gap) {
      gap = g;
      gapFrom = dates[i - 1];
    }
  }
  return {
    weeks,
    perWeek: Math.round((inRange.length / weeks) * 10) / 10,
    missedWeeks: missed,
    deloads: inRange.filter((s) => s.tags.includes('DELOAD') || s.program?.week === 4).length,
    longestGapDays: Math.round(gap),
    longestGapFrom: gapFrom,
  };
}

// ---------- injuries ----------

export interface InjuryEvent {
  date: string;
  area: string;
  note: string;
  lifts: string;
}

export function injuryEvents(sessions: Session[]): InjuryEvent[] {
  const out: InjuryEvent[] = [];
  for (const s of sessions) {
    for (const area of s.injuries ?? []) {
      const lifts = s.exercises
        .filter((e) => e.kind !== 'warmup')
        .map((e) => `${e.name}${e.skipped ? ' (skipped)' : ''}`)
        .join(', ');
      const note = [s.notes, s.ratingNote, ...s.exercises.map((e) => e.note)].filter((t) => t && new RegExp(area.replace(/s$/, ''), 'i').test(t)).join(' · ');
      out.push({ date: s.date, area, note, lifts });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function recurringInjuries(events: InjuryEvent[]): { area: string; count: number; dates: string[] }[] {
  const map = new Map<string, string[]>();
  for (const e of events) map.set(e.area, [...(map.get(e.area) ?? []), e.date]);
  return [...map.entries()].map(([area, dates]) => ({ area, count: dates.length, dates: dates.sort() })).sort((a, b) => b.count - a.count);
}

export function avg(xs: number[]): number {
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0;
}

// ---------- Rest vs performance ----------

export const REST_BUCKETS = [
  { label: 'Under 1:30', lo: 0, hi: 90 },
  { label: '1:30–2:30', lo: 90, hi: 150 },
  { label: '2:30–3:30', lo: 150, hi: 210 },
  { label: '3:30–4:30', lo: 210, hi: 270 },
  { label: '4:30+', lo: 270, hi: Infinity },
];
/** Sets needed in a rest range before it can be called best. */
export const REST_MIN_SAMPLES = 3;

export interface RestBucket {
  label: string;
  /** Main lifts: average reps over target on + sets. Accessories: average % of the previous set's reps kept. */
  value: number | null;
  n: number;
}
export interface RestInsight {
  plus: RestBucket[];
  accessories: RestBucket[];
  bestPlus?: string;
  bestAccessories?: string;
  /** Sets with a rest time recorded. */
  timed: number;
  /** Rest times left out as outliers (forgotten or accidental taps). */
  ignored: number;
}

/** Rest times that are clearly a mistake: under 20 s (double tap), over 10 min (forgot), or 3x off the usual rest. */
export function restOutlierBounds(all: number[]): [number, number] {
  const sorted = all.slice().sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 180;
  return [Math.max(20, median / 3), Math.min(600, median * 3)];
}

/**
 * Uses the time between Restart taps stored on each set (rest plus the set).
 * + sets: reps over target by rest range. Other sets: reps kept vs the set before at the same load.
 */
export function restInsights(sessions: Session[]): RestInsight {
  const plus: number[][] = REST_BUCKETS.map(() => []);
  const acc: number[][] = REST_BUCKETS.map(() => []);
  const bucketOf = (sec: number) => REST_BUCKETS.findIndex((b) => sec >= b.lo && sec < b.hi);
  let timed = 0;
  let ignored = 0;
  const allRest = sessions.flatMap((s) => s.exercises.flatMap((e) => e.sets.map((x) => x.restSec).filter((r): r is number => r !== undefined)));
  const [lo, hi] = restOutlierBounds(allRest);
  for (const s of sessions) {
    for (const e of s.exercises) {
      if (!working(e)) continue;
      const sets = e.sets.filter((x) => !x.flags?.includes('warmup'));
      sets.forEach((x, i) => {
        if (x.restSec === undefined || x.reps === undefined) return;
        if (x.restSec < lo || x.restSec > hi) {
          ignored++;
          return;
        }
        timed++;
        const b = bucketOf(x.restSec);
        if (x.amrap && x.target) plus[b].push(x.reps - x.target);
        const prev = sets[i - 1];
        const sameLoad = prev && prev.weight === x.weight && (prev.bands ?? []).join() === (x.bands ?? []).join();
        if (!x.amrap && sameLoad && prev.reps) acc[b].push((100 * x.reps) / prev.reps);
      });
    }
  }
  const toBuckets = (xs: number[][]): RestBucket[] =>
    REST_BUCKETS.map((b, i) => ({ label: b.label, n: xs[i].length, value: xs[i].length ? avg(xs[i]) : null }));
  const best = (bs: RestBucket[]) => {
    const ok = bs.filter((b) => b.n >= REST_MIN_SAMPLES && b.value !== null);
    if (ok.length < 2) return undefined;
    return ok.reduce((a, b) => (b.value! > a.value! ? b : a)).label;
  };
  const p = toBuckets(plus);
  const a = toBuckets(acc);
  return { plus: p, accessories: a, bestPlus: best(p), bestAccessories: best(a), timed, ignored };
}

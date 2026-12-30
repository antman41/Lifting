import { db, newId } from './db';
import { prescribe, roundLoad, type PercentTable, type ProgramState } from './program';
import { notifyChange, todayISO, type LoadingSettings } from './store';
import { type ExerciseEntry, type Lift, LIFT_NAMES, type Session, type SetEntry, WEEK_NAMES } from './types';

export const SESSION_TAGS = ['TEST', 'DELOAD', 'RESET'];
export const SPLITS = ['Bench day', 'Strict day', "Chest and Tri's", "Back and Bi's", 'Shoulders and Legs'];
export const INJURY_AREAS = ['shoulder', 'back', 'groin', 'knees', 'wrist', 'elbow', 'tricep', 'hip', 'neck'];

export function blankSession(): Session {
  return { id: newId(), date: todayISO(), order: Date.now(), createdAt: new Date().toISOString(), tags: [], exercises: [], source: 'app' };
}

/** Warm-up sets before the working sets: empty bar, then about 30% and 40% of max, 5 reps each, only if lighter than set 1. */
export function warmupSets(firstWorking: number, max: number, loading: LoadingSettings): SetEntry[] {
  const out: SetEntry[] = [];
  for (const w of [loading.bar, roundLoad(max * 0.3, loading.increment, loading.bar), roundLoad(max * 0.4, loading.increment, loading.bar)]) {
    // Reps stay empty until done (tap + or Restart); undone warm-up sets aren't saved.
    if (w < firstWorking && !out.some((x) => x.weight === w)) out.push({ weight: w, target: 5, flags: ['warmup'] });
  }
  return out;
}

/** His usual mobility warm-ups (Spider, Hip CARs...), copied from the latest session of this lift that had any. */
export function usualWarmups(lift: Lift, history: Session[]): ExerciseEntry[] {
  const hasWarmups = (s: Session) => s.exercises.some((e) => e.kind === 'warmup' && !e.lift && /[a-z]{3,}/i.test(e.name));
  const byDateDesc = (a: Session, b: Session) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.order - a.order);
  const withLift = history.filter((s) => hasWarmups(s) && s.exercises.some((e) => e.kind === 'main' && e.lift === lift)).sort(byDateDesc);
  const src = withLift[0] ?? history.filter(hasWarmups).sort(byDateDesc)[0];
  if (!src) return [];
  // Unchecked until done; unchecked ones are dropped on save.
  return src.exercises.filter((e) => e.kind === 'warmup' && !e.lift && /[a-z]{3,}/i.test(e.name)).map((e) => ({ name: e.name, kind: 'warmup', sets: [], skipped: true }));
}

export function programSession(lift: Lift, st: ProgramState, table: PercentTable, loading: LoadingSettings, history: Session[] = []): Session {
  const working: SetEntry[] = prescribe(table, st.max, st.wave, st.week, loading.increment, loading.bar).map((p) => ({
    weight: p.weight,
    reps: p.amrap ? undefined : p.reps,
    amrap: p.amrap || undefined,
  }));
  const sets = [...warmupSets(working[0]?.weight ?? Infinity, st.max, loading), ...working];
  const tags = st.week === 3 ? ['TEST'] : st.week === 4 ? ['DELOAD'] : [];
  return {
    ...blankSession(),
    title: lift === 'bench' ? 'Bench day' : 'Strict day',
    tags,
    program: { lift, wave: st.wave, week: st.week, max: st.max },
    exercises: [...usualWarmups(lift, history), { name: LIFT_NAMES[lift], kind: 'main', lift, sets }],
  };
}

/** Percent of max and the unrounded weight for each prescribed set. */
export function programHints(s: Session, table: PercentTable, loading: LoadingSettings): { pct: number; exact: number }[] {
  if (!s.program) return [];
  return prescribe(table, s.program.max, s.program.wave, s.program.week, loading.increment, loading.bar).map((p) => ({ pct: p.pct, exact: p.exact }));
}

/** Number of warm-up sets in front of the working sets. */
export function leadingWarmups(e: ExerciseEntry | undefined): number {
  let n = 0;
  while (e && e.sets[n]?.flags?.includes('warmup')) n++;
  return n;
}

/**
 * The order sets get done in: exercise by exercise, except a superset group alternates
 * (A1, B1, A2, B2...). Warm-up checklists, cardio and skipped exercises are left out.
 */
export function setOrder(exs: ExerciseEntry[]): { ex: number; set: number }[] {
  const out: { ex: number; set: number }[] = [];
  let i = 0;
  while (i < exs.length) {
    const group = [i];
    let j = i + 1;
    while (j < exs.length && exs[j].superset) group.push(j++);
    const g = group.filter((k) => (exs[k].kind === 'main' || exs[k].kind === 'accessory') && !exs[k].skipped);
    const n = Math.max(0, ...g.map((k) => exs[k].sets.length));
    for (let r = 0; r < n; r++) for (const k of g) if (r < exs[k].sets.length) out.push({ ex: k, set: r });
    i = j;
  }
  return out;
}

/** Seconds spent on each exercise: each finished set gets the time since the one before it (rest included). */
export function exerciseTimes(steps: { ex: number; at: number }[], startedAt: number): Map<number, number> {
  const out = new Map<number, number>();
  steps.forEach((st, k) => {
    const from = k === 0 ? startedAt : steps[k - 1].at;
    out.set(st.ex, (out.get(st.ex) ?? 0) + Math.round((st.at - from) / 1000));
  });
  return out;
}

/** Target reps for each prescribed set, so the editor can show "8+" next to the AMRAP set. */
export function programTargets(s: Session, table: PercentTable, loading: LoadingSettings): number[] {
  if (!s.program) return [];
  return prescribe(table, s.program.max, s.program.wave, s.program.week, loading.increment, loading.bar).map((p) => p.reps);
}

export function mainExercise(s: Session): ExerciseEntry | undefined {
  return s.exercises.find((e) => e.kind === 'main' && (!s.program || e.lift === s.program.lift));
}

/** Fills program.amrapReps from the AMRAP set so the max rule can use it. */
export function finalize(s: Session): Session {
  const out = structuredClone(s);
  if (out.program) {
    const main = mainExercise(out);
    const amrap = main?.sets.filter((x) => x.amrap).at(-1);
    out.program.amrapReps = amrap?.reps;
  }
  // Accessory sets with no reps were planned but not done (suggestions prefill only the load).
  for (const e of out.exercises) {
    if (e.kind === 'main') {
      // Warm-up sets only go in the log if they were done.
      e.sets = e.sets.filter((x) => !(x.flags?.includes('warmup') && x.reps === undefined));
      for (const x of e.sets) if (x.flags?.includes('warmup')) delete x.target;
      continue;
    }
    e.sets = e.sets.filter((x) => x.reps !== undefined || x.seconds !== undefined || x.note);
    for (const x of e.sets) if (!x.amrap) delete x.target;
  }
  out.exercises = out.exercises.filter((e) =>
    e.kind === 'warmup' ? !e.skipped : e.kind === 'main' || e.kind === 'cardio' || e.skipped || (e.name.trim() && e.sets.length));
  return out;
}

export async function saveSession(s: Session) {
  await db.sessions.put(finalize(s));
  notifyChange();
}

export async function deleteSession(id: string) {
  await db.sessions.delete(id);
  notifyChange();
}

export function setText(x: SetEntry): string {
  const load = x.bands?.length ? x.bands.join('+') : x.weight !== undefined ? `${x.weight}` : 'BW';
  const reps = x.seconds ? `${x.seconds}s` : x.reps !== undefined ? `${x.reps}${x.amrap ? '+' : ''}` : x.amrap ? '?+' : '';
  const flags = x.flags?.length ? ` (${x.flags.join(', ')})` : '';
  return `${load}×${reps}${flags}`;
}

export function sessionHeadline(s: Session): string {
  if (s.program) {
    const p = s.program;
    const week = p.week === 4 ? 'Deload' : `${p.wave} ${WEEK_NAMES[p.week]}`;
    return `${LIFT_NAMES[p.lift]} · ${week}`;
  }
  return s.title || s.tags.join(' ') || 'Session';
}

export function sessionSummary(s: Session): string {
  const parts = s.exercises
    .filter((e) => e.kind !== 'warmup' && !e.skipped)
    .map((e) => {
      const top = e.sets.at(-1);
      return top ? `${e.name} ${setText(top)}` : e.name;
    });
  return parts.join(' · ');
}

export async function exerciseNames(): Promise<string[]> {
  const names = new Map<string, number>();
  await db.sessions.each((s) => {
    for (const e of s.exercises) if (e.kind !== 'warmup') names.set(e.name, (names.get(e.name) ?? 0) + 1);
  });
  return [...names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/** Most recent logged sets for an exercise name (case-insensitive), for "same as last time". */
export async function lastSetsFor(name: string, beforeDate?: string): Promise<SetEntry[] | undefined> {
  const key = name.trim().toLowerCase();
  const rows = await db.sessions.orderBy('date').reverse().toArray();
  for (const s of rows) {
    if (beforeDate && s.date > beforeDate) continue;
    const e = s.exercises.find((x) => x.name.trim().toLowerCase() === key && !x.skipped && x.sets.length);
    if (e) return e.sets;
  }
  return undefined;
}

/** Index of the first exercise in the superset group that exercise `i` belongs to. */
export function supersetLeader(exs: ExerciseEntry[], i: number): number {
  while (i > 0 && exs[i]?.superset) i--;
  return i;
}

/**
 * Whether finishing step `pos` should start the rest timer. In a superset you go straight
 * from one exercise to the next, so only the last exercise of each round starts the rest.
 */
export function restsAfter(exs: ExerciseEntry[], order: { ex: number; set: number }[], pos: number): boolean {
  const cur = order[pos];
  const next = order[pos + 1];
  if (!cur || !next) return true;
  return !(next.set === cur.set && next.ex !== cur.ex && supersetLeader(exs, next.ex) === supersetLeader(exs, cur.ex));
}

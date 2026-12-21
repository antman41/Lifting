import { db, newId } from './db';
import { prescribe, type PercentTable, type ProgramState } from './program';
import { notifyChange, todayISO, type LoadingSettings } from './store';
import { type ExerciseEntry, type Lift, LIFT_NAMES, type Session, type SetEntry, WEEK_NAMES } from './types';

export const SESSION_TAGS = ['TEST', 'DELOAD', 'RESET'];
export const SPLITS = ['Bench day', 'Strict day', "Chest and Tri's", "Back and Bi's", 'Shoulders and Legs'];
export const INJURY_AREAS = ['shoulder', 'back', 'groin', 'knees', 'wrist', 'elbow', 'tricep', 'hip', 'neck'];

export function blankSession(): Session {
  return { id: newId(), date: todayISO(), order: Date.now(), createdAt: new Date().toISOString(), tags: [], exercises: [], source: 'app' };
}

export function programSession(lift: Lift, st: ProgramState, table: PercentTable, loading: LoadingSettings): Session {
  const sets: SetEntry[] = prescribe(table, st.max, st.wave, st.week, loading.increment, loading.bar).map((p) => ({
    weight: p.weight,
    reps: p.amrap ? undefined : p.reps,
    amrap: p.amrap || undefined,
  }));
  const tags = st.week === 3 ? ['TEST'] : st.week === 4 ? ['DELOAD'] : [];
  return {
    ...blankSession(),
    title: lift === 'bench' ? 'Bench day' : 'Strict day',
    tags,
    program: { lift, wave: st.wave, week: st.week, max: st.max },
    exercises: [{ name: LIFT_NAMES[lift], kind: 'main', lift, sets }],
  };
}

/** Percent of max and the unrounded weight for each prescribed set. */
export function programHints(s: Session, table: PercentTable, loading: LoadingSettings): { pct: number; exact: number }[] {
  if (!s.program) return [];
  return prescribe(table, s.program.max, s.program.wave, s.program.week, loading.increment, loading.bar).map((p) => ({ pct: p.pct, exact: p.exact }));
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
    if (e.kind === 'main') continue;
    e.sets = e.sets.filter((x) => x.reps !== undefined || x.seconds !== undefined || x.note);
    for (const x of e.sets) if (!x.amrap) delete x.target;
  }
  out.exercises = out.exercises.filter((e) => e.kind === 'main' || e.kind === 'cardio' || e.skipped || (e.name.trim() && e.sets.length));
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

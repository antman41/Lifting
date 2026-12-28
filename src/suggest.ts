/**
 * Rules-based accessory suggestions. No AI: picks from a library by muscle slot, your equipment,
 * your usual split, recent volume, stalls and recent injuries, then progresses from last time.
 */
import { accessorySeries, DAY, exerciseKey, toTime } from './analysis';
import type { Lift, Session, SetEntry, Week } from './types';

export type Slot =
  | 'triceps' | 'chest' | 'upper-back' | 'lats' | 'biceps' | 'forearms' | 'knee' | 'hinge' | 'shoulders' | 'traps' | 'core';

export const SLOT_NAMES: Record<Slot, string> = {
  triceps: 'Triceps', chest: 'Chest', 'upper-back': 'Upper back / rear delts', lats: 'Lats', biceps: 'Biceps',
  forearms: 'Forearms', knee: 'Legs (squat)', hinge: 'Legs (hinge)', shoulders: 'Shoulders', traps: 'Traps', core: 'Core',
};

type Load = 'barbell' | 'dumbbell' | 'band' | 'bodyweight' | 'belt';

export interface LibraryExercise {
  name: string;
  slot: Slot;
  needs: string[];
  load: Load;
  reps: [number, number];
  sets: number;
  /** Body areas this exercise loads, to steer around recent tweaks. */
  stresses?: string[];
  /** Other names you've logged it under. */
  aliases?: string[];
}

export const LIBRARY: LibraryExercise[] = [
  // triceps
  { name: 'Skull crushers', slot: 'triceps', needs: ['ez-bar', 'flat-bench'], load: 'barbell', reps: [6, 10], sets: 3, stresses: ['elbow', 'tricep'], aliases: ['skull crusher'] },
  { name: 'Close grip bench', slot: 'triceps', needs: ['barbell', 'flat-bench'], load: 'barbell', reps: [6, 10], sets: 3, stresses: ['shoulder'] },
  { name: 'Tricep push downs', slot: 'triceps', needs: ['bands'], load: 'band', reps: [10, 15], sets: 4, aliases: ['push downs', 'band push downs', 'tricep bands', 'tricep pushdowns'] },
  { name: 'Overhead tricep', slot: 'triceps', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3, stresses: ['shoulder'] },
  { name: 'Tricep rolls', slot: 'triceps', needs: ['dumbbells', 'flat-bench'], load: 'dumbbell', reps: [10, 15], sets: 3, stresses: ['elbow'] },
  { name: 'Diamond push ups', slot: 'triceps', needs: [], load: 'bodyweight', reps: [10, 20], sets: 2, stresses: ['wrist'] },
  // chest
  { name: 'Incline bench', slot: 'chest', needs: ['barbell', 'incline-bench'], load: 'barbell', reps: [5, 8], sets: 3, stresses: ['shoulder'] },
  { name: '"Pec deck" with bands', slot: 'chest', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3, stresses: ['shoulder'] },
  { name: 'Push ups', slot: 'chest', needs: [], load: 'bodyweight', reps: [15, 25], sets: 2, stresses: ['wrist'] },
  // upper back
  { name: 'Dumbbell rows', slot: 'upper-back', needs: ['dumbbells'], load: 'dumbbell', reps: [8, 12], sets: 3, aliases: ['one arm rows'], stresses: ['back'] },
  { name: 'Band pull aparts', slot: 'upper-back', needs: ['bands'], load: 'band', reps: [12, 15], sets: 3 },
  { name: 'Face pulls', slot: 'upper-back', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3 },
  { name: 'Seal rows', slot: 'upper-back', needs: ['barbell', 'flat-bench'], load: 'barbell', reps: [8, 12], sets: 3 },
  { name: 'Ring rows', slot: 'upper-back', needs: ['rings'], load: 'bodyweight', reps: [8, 15], sets: 3, aliases: ['reverse pull ups', 'reverse pull straight leg'] },
  { name: 'Seated banded rows', slot: 'upper-back', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3, aliases: ['banded rows'] },
  // lats
  { name: 'Weighted pull ups', slot: 'lats', needs: ['pullup-bar', 'dip-belt'], load: 'belt', reps: [4, 8], sets: 4, aliases: ['pull ups vertical', 'vertical grip pull ups', 'pull ups vertical grip', 'pull ups', 'pull up'], stresses: ['elbow', 'shoulder'] },
  { name: 'Chin ups', slot: 'lats', needs: ['pullup-bar'], load: 'bodyweight', reps: [6, 12], sets: 3, stresses: ['elbow'] },
  { name: 'Band pull downs', slot: 'lats', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3, aliases: ['pull downs', 'band pull downs', 'banded pull downs'] },
  { name: 'Single arm lat pull downs', slot: 'lats', needs: ['bands'], load: 'band', reps: [10, 15], sets: 3, aliases: ['single arm lat pulldown', 'single arm pull down'] },
  // biceps
  { name: 'EZ bar curls', slot: 'biceps', needs: ['ez-bar'], load: 'barbell', reps: [8, 12], sets: 3, aliases: ['ez bar curls', 'curls', 'barbell curls', 'ez curls'], stresses: ['wrist', 'elbow'] },
  { name: 'Dumbbell curls', slot: 'biceps', needs: ['dumbbells'], load: 'dumbbell', reps: [8, 12], sets: 3, aliases: ['curls single arm seated'] },
  { name: 'Hammer curls', slot: 'biceps', needs: ['dumbbells'], load: 'dumbbell', reps: [8, 12], sets: 3 },
  { name: 'Austin curls', slot: 'biceps', needs: ['dumbbells'], load: 'dumbbell', reps: [7, 10], sets: 2 },
  { name: 'Band curls', slot: 'biceps', needs: ['bands'], load: 'band', reps: [12, 15], sets: 3, aliases: ['banded curls'] },
  // forearms
  { name: 'Hutch curls', slot: 'forearms', needs: ['barbell'], load: 'barbell', reps: [12, 20], sets: 3, aliases: ['hutch curls', 'hutch forearm workout', 'forearm curls'], stresses: ['wrist'] },
  { name: 'Reverse curls', slot: 'forearms', needs: ['ez-bar'], load: 'barbell', reps: [8, 12], sets: 2, aliases: ['reverse ez curls'], stresses: ['wrist'] },
  // knee
  { name: 'Bulgarian split squat', slot: 'knee', needs: ['dumbbells'], load: 'dumbbell', reps: [5, 8], sets: 5, stresses: ['knees', 'groin'] },
  { name: 'Goblet squat', slot: 'knee', needs: ['dumbbells'], load: 'dumbbell', reps: [8, 12], sets: 3, stresses: ['knees'] },
  { name: 'Front squat', slot: 'knee', needs: ['barbell'], load: 'barbell', reps: [5, 8], sets: 3, stresses: ['knees', 'back'] },
  { name: 'Reverse lunge', slot: 'knee', needs: ['dumbbells'], load: 'dumbbell', reps: [8, 10], sets: 3, stresses: ['knees', 'groin'] },
  // hinge
  { name: 'Hex bar deadlift', slot: 'hinge', needs: ['hex-bar'], load: 'barbell', reps: [5, 5], sets: 5, stresses: ['back', 'knees'] },
  { name: 'Barbell RDL', slot: 'hinge', needs: ['barbell'], load: 'barbell', reps: [5, 8], sets: 4, stresses: ['back'] },
  { name: 'Hex bar deadlift jumps', slot: 'hinge', needs: ['hex-bar'], load: 'barbell', reps: [5, 5], sets: 3, stresses: ['back', 'knees'] },
  // shoulders
  { name: 'Lateral raises', slot: 'shoulders', needs: ['dumbbells'], load: 'dumbbell', reps: [10, 15], sets: 3, stresses: ['shoulder'] },
  { name: 'Banded lateral raises', slot: 'shoulders', needs: ['bands'], load: 'band', reps: [12, 20], sets: 3, aliases: ['lateral raises bands below feet'], stresses: ['shoulder'] },
  { name: 'Rear delt raises', slot: 'shoulders', needs: ['dumbbells'], load: 'dumbbell', reps: [10, 15], sets: 3, aliases: ['rear/side delts'] },
  // traps
  { name: 'Shrugs', slot: 'traps', needs: ['barbell'], load: 'barbell', reps: [10, 12], sets: 3, stresses: ['back', 'neck'] },
  { name: 'Hex bar shrugs', slot: 'traps', needs: ['hex-bar'], load: 'barbell', reps: [8, 12], sets: 3, stresses: ['back'] },
  // core
  { name: 'Ab wheel', slot: 'core', needs: ['ab-wheel'], load: 'bodyweight', reps: [8, 12], sets: 3, stresses: ['back'] },
  { name: 'Knees to elbows', slot: 'core', needs: ['pullup-bar'], load: 'bodyweight', reps: [10, 15], sets: 2 },
  { name: 'Weighted sit ups', slot: 'core', needs: [], load: 'dumbbell', reps: [12, 20], sets: 3, aliases: ['sit ups'], stresses: ['back'] },
  { name: 'Dead bugs', slot: 'core', needs: [], load: 'bodyweight', reps: [10, 12], sets: 3 },
];

/** Your two-day split as logged in 2026. */
export const DAY_SLOTS: Record<Lift, Slot[]> = {
  bench: ['hinge', 'lats', 'triceps', 'biceps', 'forearms'],
  strict: ['knee', 'lats', 'biceps', 'traps', 'core'],
};

/** Weekly working-set targets per slot. Bench-goal slots (triceps, upper back, chest) get more. */
export const WEEKLY_TARGET: Record<Slot, number> = {
  triceps: 8, chest: 4, 'upper-back': 6, lats: 8, biceps: 6, forearms: 3, knee: 5, hinge: 4, shoulders: 3, traps: 3, core: 4,
};

export interface Suggestion {
  slot: Slot;
  exercise: string;
  sets: number;
  plan: string;
  /** Prefilled sets for logging. */
  prefill: SetEntry[];
  reason: string;
}

const keyOf = (ex: LibraryExercise) => [ex.name, ...(ex.aliases ?? [])].map(exerciseKey);

export function libraryMatch(name: string): LibraryExercise | undefined {
  const k = exerciseKey(name);
  return LIBRARY.find((e) => keyOf(e).includes(k));
}

/** Working sets per slot over the last `days` days. */
export function slotVolume(sessions: Session[], today: string, days = 28): Record<Slot, number> {
  const out = Object.fromEntries(Object.keys(SLOT_NAMES).map((k) => [k, 0])) as Record<Slot, number>;
  const from = toTime(today) - days * DAY;
  for (const s of sessions) {
    if (toTime(s.date) < from || s.date > today) continue;
    for (const e of s.exercises) {
      if (e.kind !== 'accessory' || e.skipped) continue;
      const lib = libraryMatch(e.name);
      if (lib) out[lib.slot] += e.sets.length;
    }
    // Main lifts count toward chest/shoulders/triceps a little.
    for (const e of s.exercises.filter((x) => x.kind === 'main' && !x.skipped)) {
      if (e.lift === 'bench') out.chest += e.sets.length * 0.5;
      if (e.lift === 'strict') out.shoulders += e.sets.length * 0.5;
      out.triceps += e.sets.length * 0.25;
    }
  }
  return out;
}

export function recentInjuries(sessions: Session[], today: string, days = 14): string[] {
  const from = toTime(today) - days * DAY;
  return [...new Set(sessions.filter((s) => toTime(s.date) >= from && s.date <= today).flatMap((s) => s.injuries ?? []))];
}

interface Last {
  date: string;
  sets: SetEntry[];
}

function lastTime(sessions: Session[], ex: LibraryExercise): Last | undefined {
  const keys = keyOf(ex);
  for (let i = sessions.length - 1; i >= 0; i--) {
    // Deload days aren't a fair "last time" to progress from.
    if (sessions[i].tags.includes('DELOAD') || sessions[i].program?.week === 4) continue;
    const e = sessions[i].exercises.find((x) => x.kind === 'accessory' && !x.skipped && keys.includes(exerciseKey(x.name)) && x.sets.some((y) => y.reps));
    if (e) return { date: sessions[i].date, sets: e.sets };
  }
  return undefined;
}

function stalled(sessions: Session[], ex: LibraryExercise): boolean {
  const byDate = new Map<string, number>();
  for (const k of new Set(keyOf(ex))) {
    for (const p of accessorySeries(sessions, k)) byDate.set(p.date, Math.max(byDate.get(p.date) ?? 0, p.value));
  }
  const ser = [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
  if (ser.length < 6) return false;
  return Math.max(...ser.slice(-3)) <= Math.max(...ser.slice(-6, -3));
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

/** Double progression: when every set hits the top of the rep range, add load; otherwise add a rep. */
export function progress(ex: LibraryExercise, last: Last | undefined, deload: boolean, dumbbellMax: number): { plan: string; prefill: SetEntry[]; note: string } {
  const [lo, hi] = ex.reps;
  const sets = deload ? Math.max(2, ex.sets - 1) : ex.sets;
  if (!last) {
    return { plan: `${sets} × ${lo}–${hi}`, prefill: Array.from({ length: sets }, () => ({ target: lo })), note: 'New for you: pick a weight you could do for a couple more reps.' };
  }
  const work = last.sets.filter((x) => x.reps !== undefined);
  const top = work.reduce((a, b) => ((b.weight ?? 0) > (a.weight ?? 0) ? b : a), work[0] ?? {});
  const w = top?.weight;
  const bands = top?.bands;
  const minReps = Math.min(...work.map((x) => x.reps ?? 0));
  const hitTop = work.length > 0 && minReps >= hi;
  const loadText = (wt?: number) =>
    bands?.length ? bands.join('+') + ' band' : wt ? `${wt} lb` : ex.load === 'band' ? 'same band' : 'bodyweight';

  if (deload) {
    const dw = w ? roundTo(w * 0.8, 5) : w;
    return { plan: `${sets} × ${lo} @ ${loadText(dw)}`, prefill: Array.from({ length: sets }, () => ({ weight: dw, bands, target: lo })), note: 'Deload: lighter and fewer sets.' };
  }
  if (hitTop) {
    if (ex.load === 'band') {
      return { plan: `${sets} × ${lo}–${hi}, move up a band`, prefill: Array.from({ length: sets }, () => ({ bands })), note: `Last time ${work.map((x) => x.reps).join('/')}${bands?.length ? ` with ${bands.join('+')}` : ''}: all at the top of the range.` };
    }
    if (ex.load === 'bodyweight') {
      return { plan: `${sets} × ${hi}+ or add weight`, prefill: Array.from({ length: sets }, () => ({ target: hi })), note: `Last time ${work.map((x) => x.reps).join('/')}: hit the top of the range.` };
    }
    const step = ex.load === 'dumbbell' ? 5 : ex.load === 'belt' ? 5 : 5;
    let nw = (w ?? 0) + step;
    if (ex.load === 'dumbbell' && nw > dumbbellMax) nw = dumbbellMax;
    return { plan: `${sets} × ${lo}–${hi} @ ${nw} lb`, prefill: Array.from({ length: sets }, () => ({ weight: nw, target: lo })), note: `Last time ${w} × ${work.map((x) => x.reps).join('/')}: all at ${hi}+, so add weight.` };
  }
  const goal = Math.min(hi, Math.max(lo, minReps + 1));
  return {
    plan: `${sets} × ${goal}+ @ ${loadText(w)}`,
    prefill: Array.from({ length: sets }, () => ({ weight: w, bands, target: goal })),
    note: `Last time ${loadText(w)} × ${work.map((x) => x.reps).join('/')}: beat it by a rep.`,
  };
}

/** An exercise from the shared list, with weights progressed from this person's own log. */
export function suggestPlanned(
  item: { name: string; sets: number; reps?: number }, { week, sessions, dumbbellMax }: Pick<SuggestInput, 'week' | 'sessions' | 'dumbbellMax'>,
): Suggestion {
  const lib = libraryMatch(item.name);
  const base: LibraryExercise = lib
    ? { ...lib, name: item.name, aliases: [lib.name, ...(lib.aliases ?? [])] }
    : { name: item.name, slot: 'core', needs: [], load: 'bodyweight', reps: [8, 12], sets: item.sets };
  const last = lastTime(sessions, base);
  if (!lib && last) base.load = last.sets.some((x) => x.weight) ? 'barbell' : last.sets.some((x) => x.bands?.length) ? 'band' : 'bodyweight';
  const p = progress({ ...base, sets: item.sets, reps: item.reps ? [item.reps, item.reps] : base.reps }, last, week === 4, dumbbellMax);
  return { slot: base.slot, exercise: item.name, sets: p.prefill.length, plan: p.plan.replace(/(\d+)–\1(?!\d)/, '$1'), prefill: p.prefill, reason: p.note };
}

export interface SuggestInput {
  lift: Lift;
  week: Week;
  sessions: Session[];
  have: Set<string>;
  dumbbellMax: number;
  today: string;
}

export function suggest({ lift, week, sessions, have, dumbbellMax, today }: SuggestInput): Suggestion[] {
  const vol = slotVolume(sessions, today);
  const injured = recentInjuries(sessions, today);
  const deload = week === 4;
  const slots = [...DAY_SLOTS[lift]];

  // Add the most lagging bench-goal slot not already planned for today.
  const lagging = (Object.keys(WEEKLY_TARGET) as Slot[])
    .filter((s) => !slots.includes(s))
    .map((s) => ({ s, ratio: vol[s] / (WEEKLY_TARGET[s] * 4) }))
    .sort((a, b) => a.ratio - b.ratio)[0];
  if (lagging && lagging.ratio < 0.5 && !deload) slots.push(lagging.s);

  const out: Suggestion[] = [];
  for (const slot of slots) {
    const options = LIBRARY.filter((e) => e.slot === slot && e.needs.every((n) => have.has(n)));
    const safe = options.filter((e) => !e.stresses?.some((a) => injured.includes(a)));
    const pool = safe.length ? safe : [];
    if (!pool.length) continue;
    // Prefer what you've been doing; swap to a variation when it's stalling.
    const withLast = pool.map((e) => ({ e, last: lastTime(sessions, e) }));
    withLast.sort((a, b) => (b.last?.date ?? '').localeCompare(a.last?.date ?? ''));
    let pick = withLast[0];
    let swapped = false;
    if (pick.last && stalled(sessions, pick.e)) {
      const alt = withLast.find((x) => x.e !== pick.e);
      if (alt) {
        pick = alt;
        swapped = true;
      }
    }
    const p = progress(pick.e, pick.last, deload, dumbbellMax);
    const ratio = vol[slot] / (WEEKLY_TARGET[slot] * 4);
    const reasons: string[] = [];
    if (slot === lagging?.s && !DAY_SLOTS[lift].includes(slot)) reasons.push(`${SLOT_NAMES[slot]} is lagging (${Math.round(vol[slot])} sets in 4 weeks)`);
    else if (ratio < 0.5) reasons.push(`${SLOT_NAMES[slot]} is low lately (${Math.round(vol[slot])} sets in 4 weeks)`);
    if (swapped) reasons.push('your usual pick has stalled, so try this variation');
    if (options.length !== safe.length) reasons.push(`avoids your recent ${injured.join('/')} tweak`);
    reasons.push(p.note);
    out.push({ slot, exercise: pick.e.name, sets: p.prefill.length, plan: p.plan, prefill: p.prefill, reason: reasons.join(' · ') });
  }
  return out;
}

import { type Lift, type Session, type SetEntry, type Week, type WaveId, WAVES, WAVE_TARGET } from './types';

export interface PctSet {
  pct: number;
  reps: number;
  sets: number;
  amrap?: boolean;
}
export type WeekTemplate = PctSet[];
export type PercentTable = Record<WaveId, Record<1 | 2 | 3, WeekTemplate>> & { deload: WeekTemplate };

const s = (pct: number, reps: number, sets = 1, amrap = false): PctSet => ({ pct, reps, sets, amrap });

/** Anthony's Juggernaut sheet (percent of true max). 8s week 2 last set is 7+ (sheet typo said 4+). */
export const DEFAULT_PERCENTS: PercentTable = {
  '10s': {
    1: [s(60, 10, 4), s(60, 10, 1, true)],
    2: [s(55, 5), s(62.5, 5), s(67.5, 10, 2), s(67.5, 10, 1, true)],
    3: [s(50, 5), s(60, 3), s(70, 1), s(75, 10, 1, true)],
  },
  '8s': {
    1: [s(65, 8, 4), s(65, 8, 1, true)],
    2: [s(60, 3), s(67.5, 3), s(72.5, 7, 3), s(72.5, 7, 1, true)],
    3: [s(50, 5), s(60, 3), s(70, 2), s(75, 1), s(80, 8, 1, true)],
  },
  '5s': {
    1: [s(70, 5, 5), s(70, 5, 1, true)],
    2: [s(65, 2), s(72.5, 3), s(77.5, 4, 4), s(77.5, 4, 1, true)],
    3: [s(50, 5), s(60, 3), s(70, 2), s(75, 1), s(80, 1), s(85, 5, 1, true)],
  },
  '3s': {
    1: [s(75, 3, 6), s(75, 3, 1, true)],
    2: [s(70, 1), s(77.5, 1), s(82.5, 3, 4), s(82.5, 3, 1, true)],
    3: [s(50, 5), s(60, 3), s(70, 2), s(75, 1), s(80, 1), s(85, 1), s(90, 3, 1, true)],
  },
  deload: [s(40, 5), s(50, 5), s(60, 5)],
};

export const AMRAP_GUIDE: Record<Week, string> = {
  1: 'Leave 2–3 reps in the tank on the + set',
  2: 'Leave 1–2 reps in the tank on the + set',
  3: 'Leave 0 reps in the tank on the + set',
  4: 'No + sets',
};

export function template(table: PercentTable, wave: WaveId, week: Week): WeekTemplate {
  return week === 4 ? table.deload : table[wave][week];
}

/** Rounds to the nearest loadable weight. Increment 5 = 2.5 lb plates on each side. */
export function roundLoad(lb: number, increment = 5, bar = 45): number {
  const r = Math.round(lb / increment) * increment;
  return Math.max(bar, r);
}

export interface PrescribedSet {
  weight: number;
  reps: number;
  amrap: boolean;
  pct: number;
  /** The unrounded weight (max × %), to one decimal. */
  exact: number;
}

export function prescribe(
  table: PercentTable,
  max: number,
  wave: WaveId,
  week: Week,
  increment = 5,
  bar = 45,
): PrescribedSet[] {
  const out: PrescribedSet[] = [];
  for (const row of template(table, wave, week)) {
    for (let i = 0; i < row.sets; i++) {
      const exact = Math.round(max * row.pct * 10 / 100) / 10;
      out.push({ weight: roundLoad((max * row.pct) / 100, increment, bar), reps: row.reps, amrap: !!row.amrap, pct: row.pct, exact });
    }
  }
  return out;
}

/** Plates per side, largest first. */
export function platesPerSide(weight: number, bar = 45, plates = [45, 35, 25, 10, 5, 2.5]): number[] {
  let left = (weight - bar) / 2;
  const out: number[] = [];
  if (left <= 0) return out;
  for (const p of plates) {
    while (left >= p - 1e-9) {
      out.push(p);
      left -= p;
    }
  }
  return out;
}

/**
 * Anthony's max rule: on test day, +2.5 lb per rep over the wave target.
 * Hitting the target exactly or missing it leaves the max unchanged.
 */
export function applyMaxRule(max: number, wave: WaveId, reps: number): number {
  const over = Math.max(0, reps - WAVE_TARGET[wave]);
  return round1(max + over * 2.5);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface Position {
  wave: WaveId;
  week: Week;
}

export function nextPosition(p: Position): Position {
  if (p.week < 4) return { wave: p.wave, week: (p.week + 1) as Week };
  const i = WAVES.indexOf(p.wave);
  return { wave: WAVES[(i + 1) % WAVES.length], week: 1 };
}

/** Starting point for a lift. Program sessions created after `setAt` advance from here. */
export interface ProgramSeed extends Position {
  lift: Lift;
  max: number;
  setAt: string;
}

export interface MaxPoint {
  lift: Lift;
  date: string;
  max: number;
  source: 'logged' | 'test' | 'manual' | 'estimated';
  note?: string;
}

export interface ProgramState extends Position {
  lift: Lift;
  max: number;
  /** Test results computed from app-logged sessions. */
  maxHistory: MaxPoint[];
}

export function programSessions(sessions: Session[], seed: ProgramSeed): Session[] {
  return sessions
    .filter((x) => x.program?.lift === seed.lift && x.createdAt > seed.setAt)
    .sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));
}

/**
 * Current position and max, derived by replaying program sessions after the seed.
 * Deriving (instead of storing) means editing or deleting a session fixes everything after it.
 * Missed weeks don't exist here: the program only moves when you log a program session.
 */
export function deriveState(seed: ProgramSeed, sessions: Session[]): ProgramState {
  let pos: Position = { wave: seed.wave, week: seed.week };
  let max = seed.max;
  const maxHistory: MaxPoint[] = [];
  for (const x of programSessions(sessions, seed)) {
    const mark = x.program!;
    // The session records which week it was; trust it so a manual re-mark is respected.
    pos = { wave: mark.wave, week: mark.week };
    if (mark.week === 3 && mark.amrapReps !== undefined) {
      const next = applyMaxRule(max, mark.wave, mark.amrapReps);
      maxHistory.push({ lift: seed.lift, date: x.date, max: next, source: 'test' });
      max = next;
    }
    pos = nextPosition(pos);
  }
  return { lift: seed.lift, ...pos, max, maxHistory };
}

/** Test-day AMRAP percentage by wave target (his sheet): 10s 75%, 8s 80%, 5s 85%, 3s 90%. */
const TEST_PCT: Record<number, number> = { 10: 0.75, 8: 0.8, 5: 0.85, 3: 0.9 };

/**
 * A build-up to one heavy set: at least 4 working sets, each heavier than the last,
 * reps going down on the way up (e.g. 5, 3, 2, 1), and the top weight done once.
 * Deloads (3 sets of 5) don't match.
 */
export function isBuildUp(sets: SetEntry[]): boolean {
  const w = sets.filter((x) => x.weight && x.reps !== undefined && !x.flags?.includes('warmup'));
  if (w.length < 4) return false;
  for (let i = 1; i < w.length; i++) if (w[i].weight! <= w[i - 1].weight!) return false;
  const ramp = w.slice(0, -1).map((x) => x.reps!);
  let fell = false;
  for (let i = 1; i < ramp.length; i++) {
    if (ramp[i] > ramp[i - 1]) return false;
    if (ramp[i] < ramp[i - 1]) fell = true;
  }
  return fell;
}

/** 1-rep max from one heavy set: Juggernaut test math when the set has a wave target, otherwise Epley. */
function estimateFromTopSet(top: SetEntry): { max: number; how: string } {
  const pct = top.target ? TEST_PCT[top.target] : undefined;
  const raw = pct
    ? top.weight! / pct + 2.5 * Math.max(0, top.reps! - top.target!)
    : top.reps! <= 1 ? top.weight! : top.weight! * (1 + top.reps! / 30);
  return { max: Math.round(raw * 10) / 10, how: `${top.weight} x ${top.reps}${top.target ? ` on a ${top.target}+` : ''} build-up` };
}

/**
 * Maxes found in imported notes:
 * - a "new max 287" written on a set counts as logged;
 * - otherwise, before the first logged max, a test day or any day that built up to
 *   one heavy set is turned into an estimated max.
 */
export function maxesFromSessions(sessions: Session[], lift: Lift, firstLogged?: string): MaxPoint[] {
  const out: MaxPoint[] = [];
  for (const s of sessions) {
    const ex = s.exercises.find((e) => e.kind === 'main' && e.lift === lift && !e.skipped);
    if (!ex) continue;
    const written = ex.sets.map((x) => x.note?.match(/new max(?: is)?\s*(\d+(?:\.\d+)?)/i)).find(Boolean);
    if (written) {
      out.push({ lift, date: s.date, max: Number(written[1]), source: 'logged' });
      continue;
    }
    if (s.program || (firstLogged && s.date >= firstLogged)) continue;
    const buildUp = isBuildUp(ex.sets);
    const top = buildUp
      ? ex.sets.filter((x) => x.weight && x.reps !== undefined).at(-1)
      : s.tags.includes('TEST') ? ex.sets.filter((x) => x.amrap && x.weight && x.reps !== undefined && x.target).at(-1) : undefined;
    if (!top || !top.reps) continue;
    const { max, how } = estimateFromTopSet(top);
    out.push({ lift, date: s.date, max, source: 'estimated', note: how });
  }
  return out;
}

/** Maxes Anthony logged (11/23/26 strict corrected from 168 to 169). Used only by legacy.ts. */
export const LOGGED_MAXES: MaxPoint[] = [
  { lift: 'bench', date: '2026-05-21', max: 279.4, source: 'logged' },
  { lift: 'bench', date: '2026-06-17', max: 279.4, source: 'logged' },
  { lift: 'bench', date: '2026-07-28', max: 284.4, source: 'logged' },
  { lift: 'bench', date: '2026-08-26', max: 287, source: 'logged' },
  { lift: 'bench', date: '2026-09-24', max: 287, source: 'logged' },
  { lift: 'bench', date: '2026-10-28', max: 289.5, source: 'logged' },
  { lift: 'bench', date: '2026-11-25', max: 294.5, source: 'logged' },
  { lift: 'strict', date: '2026-05-19', max: 156.5, source: 'logged' },
  { lift: 'strict', date: '2026-07-26', max: 161.5, source: 'logged' },
  { lift: 'strict', date: '2026-08-31', max: 164, source: 'logged' },
  { lift: 'strict', date: '2026-09-28', max: 166.5, source: 'logged' },
  { lift: 'strict', date: '2026-10-26', max: 166.5, source: 'logged' },
  { lift: 'strict', date: '2026-11-23', max: 169, source: 'logged', note: 'Written as 168; corrected to 169 by the rule' },
];

/** Used only to fill in data from version 1 (see legacy.ts). Both lifts finished 8s intensification on 12/14 and 12/16/26; next is the 8s test. */
export const DEFAULT_SEEDS: Record<Lift, ProgramSeed> = {
  bench: { lift: 'bench', max: 294.5, wave: '8s', week: 3, setAt: '2026-12-18T00:00:00.000Z' },
  strict: { lift: 'strict', max: 169, wave: '8s', week: 3, setAt: '2026-12-18T00:00:00.000Z' },
};

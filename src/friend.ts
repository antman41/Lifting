import { amrapPoints, mainSets } from './analysis';
import { type PlanItem, readPlan } from './plan';
import type { MaxPoint, ProgramState } from './program';
import { type Lift, LIFTS, type Session, type Week, WAVES, type WaveId } from './types';

/** What a linked friend can see. Lifts only: no bodyweight, injuries, ratings or notes. */
export interface Snapshot {
  v: 1;
  lifts: Record<Lift, { max: number; wave: WaveId; week: Week; history: SharedMax[]; tests: SharedTest[] }>;
  recent: SharedSession[];
  /** The strict day list both phones edit. */
  plan: PlanItem[];
}
export interface SharedMax { date: string; max: number }
export interface SharedTest { date: string; weight?: number; reps: number; target: number }
export interface SharedSet { weight?: number; reps?: number; plus?: boolean }
export interface SharedSession { date: string; lift: Lift; wave?: WaveId; week?: Week; sets: SharedSet[] }

const RECENT_PER_LIFT = 6;
const TESTS_PER_LIFT = 6;

export function buildSnapshot(
  sessions: Session[], states: Record<Lift, ProgramState>, history: Record<Lift, MaxPoint[]>, today: string, plan: PlanItem[] = [],
): Snapshot {
  const tests = amrapPoints(sessions).filter((p) => p.test);
  const lifts = {} as Snapshot['lifts'];
  const recent: SharedSession[] = [];
  for (const lift of LIFTS) {
    const { max, wave, week } = states[lift];
    // Estimates from old notes are too rough to compare two people with.
    const points = history[lift].filter((p) => p.source !== 'estimated').map((p) => ({ date: p.date, max: p.max }));
    if (points.at(-1)?.max !== max) points.push({ date: today, max });
    lifts[lift] = {
      max, wave, week, history: points,
      tests: tests.filter((t) => t.lift === lift).slice(-TESTS_PER_LIFT).map(({ date, weight, reps, target }) => ({ date, weight, reps, target })),
    };
    const done = sessions
      .map((s) => ({
        date: s.date, lift, wave: s.program?.wave, week: s.program?.week,
        sets: mainSets(s, lift)
          .filter((x) => x.reps !== undefined && !x.flags?.includes('warmup'))
          .map((x) => ({ weight: x.weight, reps: x.reps, plus: x.amrap })),
      }))
      .filter((s) => s.sets.length)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    recent.push(...done.slice(-RECENT_PER_LIFT));
  }
  return { v: 1, lifts, recent, plan };
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const wave = (v: unknown) => WAVES.find((w) => w === v);
const week = (v: unknown) => ([1, 2, 3, 4] as Week[]).find((w) => w === v);

/** Reads the friend's data defensively, since it comes from another phone. Null when unusable. */
export function readSnapshot(raw: unknown): Snapshot | null {
  const s = raw as Partial<Snapshot> | null;
  if (!s || typeof s !== 'object' || !s.lifts) return null;
  const lifts = {} as Snapshot['lifts'];
  for (const lift of LIFTS) {
    const l = s.lifts[lift];
    const max = num(l?.max);
    if (max === undefined) return null;
    lifts[lift] = {
      max, wave: wave(l.wave) ?? '10s', week: week(l.week) ?? 1,
      history: list(l.history).flatMap((p) => (isDate(p.date) && num(p.max) ? [{ date: p.date, max: num(p.max)! }] : [])),
      tests: list(l.tests).flatMap((t) =>
        isDate(t.date) && num(t.reps) !== undefined && num(t.target) !== undefined
          ? [{ date: t.date, weight: num(t.weight), reps: num(t.reps)!, target: num(t.target)! }] : []),
    };
  }
  const recent = list(s.recent).flatMap((r) => {
    const lift = LIFTS.find((l) => l === r.lift);
    if (!lift || !isDate(r.date)) return [];
    return [{ date: r.date, lift, wave: wave(r.wave), week: week(r.week), sets: list(r.sets).map((x) => ({ weight: num(x.weight), reps: num(x.reps), plus: x.plus === true })) }];
  });
  return { v: 1, lifts, recent, plan: readPlan(s.plan) };
}

export interface GainLine { pct: number; points: { date: string; pct: number; max: number }[] }

/**
 * Percent gained by each person since the first date they all have a max for,
 * so a longer history doesn't count as an advantage.
 */
export function compareGains(histories: SharedMax[][], today: string): { start: string; lines: GainLine[] } | null {
  if (!histories.length || histories.some((h) => !h.length)) return null;
  const start = histories.map((h) => h[0].date).reduce((a, b) => (a > b ? a : b));
  const line = (h: SharedMax[]): GainLine => {
    const base = h.filter((p) => p.date <= start).at(-1)!.max;
    const pct = (max: number) => Math.round((max / base - 1) * 1000) / 10;
    const points = [{ date: start, pct: 0, max: base }, ...h.filter((p) => p.date > start).map((p) => ({ date: p.date, pct: pct(p.max), max: p.max }))];
    const last = points.at(-1)!;
    if (last.date < today) points.push({ ...last, date: today });
    return { pct: last.pct, points };
  };
  return { start, lines: histories.map(line) };
}

/** "Sam", "Sam and Cy", "Sam, Cy and Di". */
export const listNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

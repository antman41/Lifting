/**
 * Bodyweight trend and lean-gain macro targets.
 * Defaults follow the off-season bodybuilding review by Iraki et al. (2019):
 * gain about 0.25–0.5% of bodyweight per week, protein 1.6–2.2 g/kg, fat 0.5–1.5 g/kg, carbs the rest.
 * General guidance, not medical advice.
 */
import type { BodyweightEntry } from './db';
import { DAY, toTime } from './analysis';

export type Sex = 'male' | 'female';

export interface Profile {
  sex?: Sex;
  age?: number;
  heightIn?: number;
  /** Activity multiplier on BMR. */
  activity: number;
  /** Target gain, percent of bodyweight per week. */
  ratePct: number;
  proteinPerLb: number;
  fatPerLb: number;
}

export const DEFAULT_PROFILE: Profile = { activity: 1.55, ratePct: 0.35, proteinPerLb: 0.9, fatPerLb: 0.4 };

export const ACTIVITY_LEVELS: { value: number; label: string }[] = [
  { value: 1.4, label: 'Light: lifting 2x/week, desk job' },
  { value: 1.55, label: 'Moderate: lifting plus some sport or an active job' },
  { value: 1.7, label: 'High: lifting plus football/running most days' },
  { value: 1.85, label: 'Very high: physical job plus training' },
];

const LB_PER_KG = 2.20462;

/** Mifflin–St Jeor resting energy. */
export function bmr(p: Required<Pick<Profile, 'sex' | 'age' | 'heightIn'>>, weightLb: number): number {
  const kg = weightLb / LB_PER_KG;
  const cm = p.heightIn * 2.54;
  return 10 * kg + 6.25 * cm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

export interface Trend {
  /** 7-day average of the latest week of weigh-ins. */
  avg7?: number;
  /** Slope over the last 21 days, lb per week (needs 6+ weigh-ins spanning 10+ days). */
  lbPerWeek?: number;
  points: { date: string; lb: number; avg7: number }[];
}

export function trend(entries: BodyweightEntry[], today?: string): Trend {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : 1));
  const points = sorted.map((e) => {
    const t = toTime(e.date);
    const win = sorted.filter((x) => toTime(x.date) <= t && toTime(x.date) > t - 7 * DAY);
    return { date: e.date, lb: e.lb, avg7: round1(win.reduce((a, b) => a + b.lb, 0) / win.length) };
  });
  const end = today ?? sorted.at(-1)?.date;
  if (!end) return { points };
  const recent = sorted.filter((x) => toTime(x.date) > toTime(end) - 21 * DAY);
  let lbPerWeek: number | undefined;
  if (recent.length >= 6 && toTime(recent.at(-1)!.date) - toTime(recent[0].date) >= 10 * DAY) {
    const xs = recent.map((r) => toTime(r.date) / (7 * DAY));
    const ys = recent.map((r) => r.lb);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
    const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    lbPerWeek = den ? Math.round((num / den) * 100) / 100 : undefined;
  }
  return { avg7: points.at(-1)?.avg7, lbPerWeek, points };
}

export interface MacroPlan {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  goalLbPerWeek: number;
  maintenance: number;
  adjustment: number;
  adjustmentNote?: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round50 = (n: number) => Math.round(n / 50) * 50;

/** Returns null until sex, age and height are filled in. */
export function macroPlan(p: Profile, weightLb: number, observedLbPerWeek?: number): MacroPlan | null {
  if (!p.sex || !p.age || !p.heightIn || !weightLb) return null;
  const maintenance = bmr({ sex: p.sex, age: p.age, heightIn: p.heightIn }, weightLb) * p.activity;
  const goalLbPerWeek = Math.round(weightLb * p.ratePct) / 100;
  const surplus = (goalLbPerWeek * 3500) / 7;
  let adjustment = 0;
  let adjustmentNote: string | undefined;
  if (observedLbPerWeek !== undefined) {
    const diff = goalLbPerWeek - observedLbPerWeek;
    if (Math.abs(diff) >= 0.15) {
      adjustment = Math.max(-250, Math.min(250, round50((diff * 3500) / 7)));
      adjustmentNote =
        diff > 0
          ? `You're gaining ${observedLbPerWeek} lb/week, under the ${goalLbPerWeek} goal, so +${adjustment} kcal.`
          : `You're gaining ${observedLbPerWeek} lb/week, faster than the ${goalLbPerWeek} goal, so ${adjustment} kcal.`;
    } else {
      adjustmentNote = `You're gaining ${observedLbPerWeek} lb/week, right on the ${goalLbPerWeek} goal.`;
    }
  }
  const calories = round50(maintenance + surplus + adjustment);
  const protein = Math.round(weightLb * p.proteinPerLb);
  const fat = Math.round(weightLb * p.fatPerLb);
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { calories, protein, fat, carbs, goalLbPerWeek, maintenance: Math.round(maintenance), adjustment, adjustmentNote };
}

import { describe, expect, it } from 'vitest';
import {
  applyMaxRule, DEFAULT_PERCENTS, maxesFromSessions, DEFAULT_SEEDS, deriveState, nextPosition, platesPerSide, prescribe, roundLoad,
} from './program';
import type { Session } from './types';

describe('max rule', () => {
  it('matches every logged test day', () => {
    expect(applyMaxRule(271.9, '5s', 8)).toBe(279.4); // 5/21/26 bench
    expect(applyMaxRule(279.4, '3s', 3)).toBe(279.4); // 6/17/26
    expect(applyMaxRule(279.4, '10s', 12)).toBe(284.4); // 7/28/26
    expect(applyMaxRule(287, '5s', 5)).toBe(287); // 9/24/26
    expect(applyMaxRule(287, '3s', 4)).toBe(289.5); // 10/28/26
    expect(applyMaxRule(289.5, '10s', 12)).toBe(294.5); // 11/25/26
    expect(applyMaxRule(156.5, '10s', 12)).toBe(161.5); // 7/26/26 strict
    expect(applyMaxRule(161.5, '8s', 9)).toBe(164);
    expect(applyMaxRule(164, '5s', 6)).toBe(166.5);
    expect(applyMaxRule(166.5, '10s', 11)).toBe(169); // 11/23/26 corrected
  });
  it('keeps the max when reps are short', () => {
    expect(applyMaxRule(294.5, '8s', 6)).toBe(294.5);
  });
});

describe('prescription', () => {
  it('gives next week 8s test weights', () => {
    const b = prescribe(DEFAULT_PERCENTS, 294.5, '8s', 3).map((x) => x.weight);
    expect(b).toEqual([145, 175, 205, 220, 235]);
    const st = prescribe(DEFAULT_PERCENTS, 169, '8s', 3).map((x) => x.weight);
    expect(st).toEqual([85, 100, 120, 125, 135]);
  });
  it('expands set counts and marks the + set', () => {
    const w1 = prescribe(DEFAULT_PERCENTS, 294.5, '10s', 1);
    expect(w1).toHaveLength(5);
    expect(w1.filter((x) => x.amrap)).toHaveLength(1);
    expect(w1[4].amrap).toBe(true);
  });
  it('8s intensification last set is 7+', () => {
    const w = prescribe(DEFAULT_PERCENTS, 294.5, '8s', 2);
    expect(w.at(-1)).toMatchObject({ reps: 7, amrap: true });
  });
  it('rounds to 5 lb and never below the bar', () => {
    expect(roundLoad(176.7)).toBe(175);
    expect(roundLoad(178)).toBe(180);
    expect(roundLoad(20)).toBe(45);
  });
  it('works out plates per side', () => {
    expect(platesPerSide(235)).toEqual([45, 45, 5]);
    expect(platesPerSide(135)).toEqual([45]);
    expect(platesPerSide(140)).toEqual([45, 2.5]);
  });
});

describe('program position', () => {
  it('cycles weeks and waves', () => {
    expect(nextPosition({ wave: '8s', week: 3 })).toEqual({ wave: '8s', week: 4 });
    expect(nextPosition({ wave: '8s', week: 4 })).toEqual({ wave: '5s', week: 1 });
    expect(nextPosition({ wave: '3s', week: 4 })).toEqual({ wave: '10s', week: 1 });
  });

  const mk = (date: string, week: 1 | 2 | 3 | 4, amrapReps?: number, wave: '8s' | '5s' = '8s'): Session => ({
    id: date, date, order: 0, createdAt: `${date}T12:00:00.000Z`, tags: [], exercises: [],
    program: { lift: 'bench', wave, week, max: 0, amrapReps },
  });

  it('starts at the 8s test with current maxes', () => {
    const st = deriveState(DEFAULT_SEEDS.bench, []);
    expect(st).toMatchObject({ wave: '8s', week: 3, max: 294.5 });
  });

  it('applies the test and advances; pauses when nothing is logged', () => {
    const st = deriveState(DEFAULT_SEEDS.bench, [mk('2026-12-21', 3, 10)]);
    expect(st).toMatchObject({ wave: '8s', week: 4, max: 299.5 });
    expect(st.maxHistory).toEqual([{ lift: 'bench', date: '2026-12-21', max: 299.5, source: 'test' }]);
    const st2 = deriveState(DEFAULT_SEEDS.bench, [mk('2026-12-21', 3, 10), mk('2026-12-28', 4)]);
    expect(st2).toMatchObject({ wave: '5s', week: 1, max: 299.5 });
  });

  it('ignores other lifts, extra sessions and sessions before the seed', () => {
    const extra: Session = { ...mk('2026-12-22', 3, 20), program: undefined };
    const old: Session = { ...mk('2026-12-01', 3, 20), createdAt: '2026-12-01T00:00:00.000Z' };
    const st = deriveState(DEFAULT_SEEDS.bench, [extra, old]);
    expect(st).toMatchObject({ wave: '8s', week: 3, max: 294.5 });
  });
});

describe('maxes from imported notes', () => {
  const mk = (date: string, tags: string[], sets: object[]): Session => ({
    id: date, date, order: 0, createdAt: '', tags,
    exercises: [{ name: 'Strict Press', kind: 'main', lift: 'strict', sets: sets as Session['exercises'][0]['sets'] }],
  });
  it('estimates old test days and reads written maxes', () => {
    const pts = maxesFromSessions([
      mk('2025-04-21', ['TEST'], [{ weight: 115, reps: 1 }, { weight: 130, reps: 4, amrap: true, target: 3 }]),
      mk('2025-05-01', [], [{ weight: 100, reps: 12, amrap: true, target: 10 }]),
      mk('2025-05-08', [], [{ weight: 70, reps: 5 }, { weight: 85, reps: 5 }, { weight: 100, reps: 5 }]),
      mk('2025-05-15', [], [{ weight: 70, reps: 5 }, { weight: 85, reps: 3 }, { weight: 100, reps: 2 }, { weight: 115, reps: 1 }, { weight: 135, reps: 3 }]),
      mk('2026-08-31', [], [{ weight: 130, reps: 9, amrap: true, target: 8, note: 'new max 164' }]),
      mk('2026-09-28', ['TEST'], [{ weight: 130, reps: 9, amrap: true, target: 8 }]),
    ], 'strict', '2026-05-19');
    expect(pts).toEqual([
      { lift: 'strict', date: '2025-04-21', max: 146.9, source: 'estimated', note: '130 x 4 on a 3+ build-up' },
      { lift: 'strict', date: '2025-05-15', max: 148.5, source: 'estimated', note: '135 x 3 build-up' },
      { lift: 'strict', date: '2026-08-31', max: 164, source: 'logged' },
    ]);
  });
});

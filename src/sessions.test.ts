import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PERCENTS, DEFAULT_SEEDS, deriveState } from './program';
import { exerciseTimes, finalize, leadingWarmups, programSession, restsAfter, sessionSummary, setOrder, setText } from './sessions';
import type { Session } from './types';
import { DEFAULT_LOADING } from './store';

describe('program sessions', () => {
  it('prefills the 8s test and records AMRAP reps on save', () => {
    const st = deriveState(DEFAULT_SEEDS.bench, []);
    const s = programSession('bench', st, DEFAULT_PERCENTS, DEFAULT_LOADING);
    expect(s.tags).toEqual(['TEST']);
    expect(s.exercises[0].sets.map((x) => x.weight)).toEqual([45, 90, 120, 145, 175, 205, 220, 235]);
    expect(leadingWarmups(s.exercises[0])).toBe(3);
    // Warm-up sets not done are left out of the log; done ones are written as WU.
    expect(finalize(s).exercises[0].sets.map((x) => x.weight)).toEqual([145, 175, 205, 220, 235]);
    s.exercises[0].sets[0].reps = 5;
    expect(finalize(s).exercises[0].sets[0]).toEqual({ weight: 45, reps: 5, flags: ['warmup'] });
    s.exercises[0].sets[7].reps = 10;
    const saved = finalize(s);
    expect(saved.program?.amrapReps).toBe(10);
    const next = deriveState(DEFAULT_SEEDS.bench, [saved]);
    expect(next).toMatchObject({ max: 299.5, wave: '8s', week: 4 });
  });

  it('copies his usual mobility warm-ups and drops the unchecked ones on save', () => {
    const old: Session = {
      id: 'o', date: '2025-02-26', order: 0, createdAt: '', tags: [],
      exercises: [
        { name: 'Spider 3x3', kind: 'warmup', sets: [] },
        { name: 'Bench WU 3x5', kind: 'warmup', lift: 'bench', sets: [] },
        { name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 225, reps: 4 }] },
      ],
    };
    const s = programSession('bench', deriveState(DEFAULT_SEEDS.bench, []), DEFAULT_PERCENTS, DEFAULT_LOADING, [old]);
    expect(s.exercises.map((e) => e.name)).toEqual(['Spider 3x3', 'Bench']);
    expect(finalize(s).exercises.map((e) => e.name)).toEqual(['Bench']);
    s.exercises[0].skipped = undefined;
    expect(finalize(s).exercises.map((e) => e.name)).toEqual(['Spider 3x3', 'Bench']);
  });

  it('orders sets with supersets alternating and times each exercise', () => {
    const exs: Session['exercises'] = [
      { name: 'Spider', kind: 'warmup', sets: [] },
      { name: 'Bench', kind: 'main', lift: 'bench', sets: [{}, {}] },
      { name: 'Skulls', kind: 'accessory', sets: [{}, {}] },
      { name: 'Curls', kind: 'accessory', superset: true, sets: [{}, {}, {}] },
    ];
    expect(setOrder(exs)).toEqual([
      { ex: 1, set: 0 }, { ex: 1, set: 1 },
      { ex: 2, set: 0 }, { ex: 3, set: 0 }, { ex: 2, set: 1 }, { ex: 3, set: 1 }, { ex: 3, set: 2 },
    ]);
    const t = exerciseTimes([{ ex: 1, at: 60_000 }, { ex: 1, at: 240_000 }, { ex: 2, at: 300_000 }], 0);
    expect([...t.entries()]).toEqual([[1, 240], [2, 60]]);
  });

  it('drops empty exercises and formats sets', () => {
    const st = deriveState(DEFAULT_SEEDS.strict, []);
    const s = programSession('strict', st, DEFAULT_PERCENTS, DEFAULT_LOADING);
    s.exercises.push({ name: '', kind: 'accessory', sets: [] });
    s.exercises.push({ name: 'Push downs', kind: 'accessory', sets: [{ bands: ['black', 'blue'], reps: 10, flags: ['cheat'] }] });
    const saved = finalize(s);
    expect(saved.exercises).toHaveLength(2);
    expect(setText(saved.exercises[1].sets[0])).toBe('black+blue×10 (cheat)');
    expect(sessionSummary(saved)).toContain('Push downs black+blue×10');
  });
});

describe('finalize cleanup', () => {
  it('drops untouched suggested accessories but keeps logged ones', () => {
    const st = deriveState(DEFAULT_SEEDS.bench, []);
    const s = programSession('bench', st, DEFAULT_PERCENTS, DEFAULT_LOADING);
    s.exercises.push({ name: 'Hutch curls', kind: 'accessory', sets: [{}, {}] });
    s.exercises.push({ name: 'Skull crushers', kind: 'accessory', sets: [{ weight: 95, reps: 8 }, { weight: 95 }] });
    const out = finalize(s);
    expect(out.exercises.map((e) => e.name)).toEqual(['Bench', 'Skull crushers']);
    expect(out.exercises[1].sets).toEqual([{ weight: 95, reps: 8 }]);
  });
});

describe('superset rest', () => {
  it('only starts the rest timer after the last exercise of each superset round', () => {
    const exs: Session['exercises'] = [
      { name: 'Bench', kind: 'main', lift: 'bench', sets: [{}, {}] },
      { name: 'Skulls', kind: 'accessory', sets: [{}, {}] },
      { name: 'Curls', kind: 'accessory', superset: true, sets: [{}, {}, {}] },
    ];
    const order = setOrder(exs);
    // Bench1 Bench2 | Skulls1 Curls1 | Skulls2 Curls2 | Curls3
    expect(order.map((_, i) => restsAfter(exs, order, i))).toEqual([true, true, false, true, false, true, true]);
  });
});

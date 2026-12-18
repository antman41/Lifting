import { describe, expect, it } from 'vitest';
import { DEFAULT_EQUIPMENT, haveSet } from './equipment';
import { LIBRARY, libraryMatch, progress, suggest } from './suggest';
import type { Session } from './types';

const s = (date: string, extra: Partial<Session> = {}): Session => ({ id: date, date, order: 0, createdAt: '', tags: [], exercises: [], ...extra });
const have = haveSet(DEFAULT_EQUIPMENT);

describe('suggestions', () => {
  it('matches logged names to the library', () => {
    expect(libraryMatch('Pull ups vertical')?.name).toBe('Weighted pull ups');
    expect(libraryMatch('Skull crusher')?.name).toBe('Skull crushers');
    expect(libraryMatch('Tricep push downs')?.slot).toBe('triceps');
  });
  it('uses only owned equipment', () => {
    const none = new Set<string>();
    const out = suggest({ lift: 'bench', week: 1, sessions: [], have: none, dumbbellMax: 55, today: '2026-12-18' });
    for (const x of out) expect(LIBRARY.find((e) => e.name === x.exercise)!.needs).toEqual([]);
  });
  it('follows the split and adds a lagging slot', () => {
    const out = suggest({ lift: 'bench', week: 1, sessions: [], have, dumbbellMax: 55, today: '2026-12-18' });
    expect(out.map((x) => x.slot).slice(0, 5)).toEqual(['hinge', 'lats', 'triceps', 'biceps', 'forearms']);
    expect(out.length).toBe(6);
  });
  it('avoids exercises that load a recent injury', () => {
    const sessions = [s('2026-12-14', { injuries: ['back'] })];
    const out = suggest({ lift: 'bench', week: 1, sessions, have, dumbbellMax: 55, today: '2026-12-18' });
    expect(out.find((x) => x.slot === 'hinge')).toBeUndefined();
  });
  it('double progression', () => {
    const ex = LIBRARY.find((e) => e.name === 'Skull crushers')!;
    const up = progress(ex, { date: 'x', sets: [{ weight: 95, reps: 10 }, { weight: 95, reps: 10 }] }, false, 55);
    expect(up.plan).toBe('3 × 6–10 @ 100 lb');
    const same = progress(ex, { date: 'x', sets: [{ weight: 95, reps: 8 }, { weight: 95, reps: 6 }] }, false, 55);
    expect(same.plan).toBe('3 × 7+ @ 95 lb');
    const dl = progress(ex, { date: 'x', sets: [{ weight: 95, reps: 8 }] }, true, 55);
    expect(dl.plan).toBe('2 × 6 @ 75 lb');
  });
  it('prefers what you have been doing', () => {
    const sessions = [s('2026-12-09', { exercises: [{ name: 'Skull crusher', kind: 'accessory', sets: [{ weight: 95, reps: 8 }] }] })];
    const out = suggest({ lift: 'bench', week: 1, sessions, have, dumbbellMax: 55, today: '2026-12-18' });
    expect(out.find((x) => x.slot === 'triceps')?.exercise).toBe('Skull crushers');
  });
});

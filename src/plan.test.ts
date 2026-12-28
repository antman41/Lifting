import { describe, expect, it } from 'vitest';
import { activeItems, applyEdit, mergePlans, type PlanEdit, type PlanItem, readPlan } from './plan';
import { suggestPlanned } from './suggest';
import type { Session } from './types';

const edit = (items: PlanItem[], now: number, by: string, ...edits: PlanEdit[]) => edits.reduce((p, e) => applyEdit(p, e, by, now), items);
const add = (name: string): PlanEdit => ({ type: 'add', name });
const names = (p: PlanItem[]) => activeItems(p).map((i) => i.name);
const start = edit([], 100, 'Al', add('Shrugs'), add('Ab wheel'), add('Pull ups'));

describe('shared strict day list', () => {
  it('keeps both people\'s offline changes, whichever phone merges first', () => {
    const al = edit(start, 200, 'Al', { type: 'change', id: 'shrug', sets: 5 }, add('Dips'));
    const bo = edit(start, 300, 'Bo', { type: 'remove', id: 'ab wheel' }, { type: 'change', id: 'pull up', reps: 8 });
    const m = mergePlans(al, bo);
    expect(m).toEqual(mergePlans(bo, al));
    expect(mergePlans(m, al)).toEqual(m);
    expect(names(m)).toEqual(['Shrugs', 'Pull ups', 'Dips']);
    expect(m.find((i) => i.id === 'shrug')!.sets).toBe(5);
    expect(m.find((i) => i.id === 'pull up')!.reps).toBe(8);
  });
  it('treats the same exercise added on both phones as one, and can bring one back', () => {
    expect(names(mergePlans(edit([], 1, 'Al', add('Pull ups')), edit([], 2, 'Bo', add('pull-up'))))).toEqual(['pull-up']);
    const gone = edit(start, 200, 'Al', { type: 'remove', id: 'shrug' });
    expect(names(edit(gone, 201, 'Al', add('Shrugs')))).toEqual(['Ab wheel', 'Pull ups', 'Shrugs']);
  });
  it('wins over an item stamped by a phone whose clock is ahead', () => {
    const ahead = edit(start, 9_000, 'Bo', { type: 'change', id: 'shrug', sets: 4 });
    expect(mergePlans(ahead, edit(ahead, 500, 'Al', { type: 'change', id: 'shrug', sets: 2 })).find((i) => i.id === 'shrug')!.sets).toBe(2);
  });
  it('moves, clears reps and empties', () => {
    expect(names(edit(start, 200, 'Al', { type: 'move', id: 'pull up', by: -1 }))).toEqual(['Shrugs', 'Pull ups', 'Ab wheel']);
    expect(edit(start, 200, 'Al', { type: 'move', id: 'shrug', by: -1 })).toBe(start);
    const reps = edit(start, 200, 'Al', { type: 'change', id: 'shrug', reps: 8 }, { type: 'change', id: 'shrug', reps: null });
    expect(activeItems(reps)[0]).not.toHaveProperty('reps');
    expect(names(edit(start, 200, 'Al', { type: 'clear' }))).toEqual([]);
  });
  it('reads back its own data exactly and drops junk', () => {
    const p = edit(start, 200, 'Bo', { type: 'remove', id: 'shrug' }, { type: 'change', id: 'pull up', reps: 8 });
    expect(JSON.stringify(readPlan(JSON.parse(JSON.stringify(p))))).toBe(JSON.stringify(p));
    expect(readPlan([null, 3, { name: 5 }, { name: 'x' }, { name: '', at: 1 }])).toEqual([]);
    expect(readPlan('no')).toEqual([]);
  });
});

describe('suggestPlanned', () => {
  const session = (name: string, sets: Session['exercises'][0]['sets']): Session =>
    ({ id: name, date: '2026-12-20', order: 1, createdAt: '', tags: [], exercises: [{ name, kind: 'accessory', sets }] });
  const input = (sessions: Session[]) => ({ week: 1 as const, sessions, dumbbellMax: 55 });
  it('uses the person\'s own last weight and never prefills reps', () => {
    const s = suggestPlanned({ name: 'Shrugs', sets: 4, reps: 12 }, input([session('Shrugs', [{ weight: 185, reps: 10 }])]));
    expect(s.prefill).toHaveLength(4);
    expect(s.prefill.every((x) => x.weight === 185 && x.reps === undefined)).toBe(true);
    expect(suggestPlanned({ name: 'Shrugs', sets: 4, reps: 12 }, input([])).plan).toBe('4 × 12');
  });
  it('handles exercises the app does not know', () => {
    expect(suggestPlanned({ name: 'Sled push', sets: 3 }, input([])).plan).toBe('3 × 8–12');
    const done = suggestPlanned({ name: 'Sled push', sets: 3 }, input([session('Sled push', [{ reps: 12 }])]));
    expect(done.prefill.every((x) => x.weight === undefined)).toBe(true);
  });
});

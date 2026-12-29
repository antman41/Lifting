import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { exportAll, importAll } from './backup';
import { getKV, LiftingDB, setKV } from './db';
import { buildSnapshot, compareGains, readSnapshot } from './friend';
import { clearProgram, fillLegacyDefaults } from './legacy';
import { DEFAULT_SEEDS, deriveState, LOGGED_MAXES } from './program';
import type { Session } from './types';

const states = { bench: deriveState(DEFAULT_SEEDS.bench, []), strict: deriveState(DEFAULT_SEEDS.strict, []) };
const byLift = (l: string) => LOGGED_MAXES.filter((m) => m.lift === l);
const history = { bench: byLift('bench'), strict: byLift('strict') };

describe('compareGains', () => {
  it('starts both people from the first date both have a max', () => {
    const g = compareGains([byLift('bench'), [{ date: '2026-08-01', max: 200 }, { date: '2026-09-01', max: 210 }]], '2026-12-21')!;
    expect(g.start).toBe('2026-08-01');
    expect(g.lines[0].pct).toBe(3.6); // 284.4 -> 294.5
    expect(g.lines[1].pct).toBe(5);
    expect(g.lines[1].points.at(-1)).toEqual({ date: '2026-12-21', pct: 5, max: 210 });
  });
  it('is zero for both on the day the second person joins', () => {
    const g = compareGains([byLift('bench'), [{ date: '2026-12-21', max: 185 }]], '2026-12-21')!;
    expect([g.lines[0].pct, g.lines[1].pct]).toEqual([0, 0]);
  });
  it('needs a max from everyone', () => expect(compareGains([[], [{ date: '2026-12-21', max: 1 }]], '2026-12-21')).toBeNull());
});

describe('snapshot', () => {
  const session: Session = {
    id: 'secret-id', date: '2026-12-18', order: 1, createdAt: '2026-12-18T12:00:00Z', tags: ['TEST'], notes: 'private note',
    injuries: ['shoulder'], rating: 2, program: { lift: 'bench', wave: '8s', week: 3, max: 294.5, amrapReps: 10 },
    exercises: [
      { name: 'Bench', kind: 'main', lift: 'bench', note: 'private note', sets: [
        { weight: 45, reps: 5, flags: ['warmup'] }, { weight: 235, reps: 10, amrap: true, note: 'private note' },
      ] },
      { name: 'Skull crushers', kind: 'accessory', sets: [{ weight: 80, reps: 10 }] },
    ],
  };
  it('shares lifts only', () => {
    const s = buildSnapshot([session], states, history, '2026-12-21');
    expect(JSON.stringify(s)).not.toMatch(/private|shoulder|rating|secret|Skull/);
    expect(s.recent).toEqual([{ date: '2026-12-18', lift: 'bench', wave: '8s', week: 3, sets: [{ weight: 235, reps: 10, plus: true }] }]);
    expect(s.lifts.bench.tests).toEqual([{ date: '2026-12-18', weight: 235, reps: 10, target: 8 }]);
  });
  it('leaves out estimated maxes', () => {
    const est = { ...history, bench: [{ lift: 'bench' as const, date: '2025-01-01', max: 250, source: 'estimated' as const }, ...history.bench] };
    expect(buildSnapshot([], states, est, '2026-12-21').lifts.bench.history[0].date).toBe('2026-05-21');
  });
  it('reads back its own output and survives junk', () => {
    const s = buildSnapshot([session], states, history, '2026-12-21');
    expect(readSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
    for (const junk of [null, 1, {}, { lifts: {} }, { lifts: { bench: { max: 'x' } } }]) expect(readSnapshot(junk)).toBeNull();
    const odd = readSnapshot({ lifts: { bench: { max: 1, history: [null, { date: 5 }] }, strict: { max: 1, wave: 'zz' } }, recent: [{ lift: 'squat' }, 3] })!;
    expect(odd.lifts.bench.history).toEqual([]);
    expect(odd.recent).toEqual([]);
  });
});

describe('data from version 1', () => {
  it('gets the built-in maxes on upgrade; a new install does not', async () => {
    const old = new Dexie('upgrade-me');
    old.version(1).stores({ sessions: 'id, date, order', kv: 'key', bodyweight: 'id, date' });
    const moved = { ...DEFAULT_SEEDS.bench, max: 300 };
    await old.table('kv').put({ key: 'seed.bench', value: moved });
    old.close();
    const up = new LiftingDB('upgrade-me');
    expect(await getKV(up, 'seed.bench')).toEqual(moved);
    expect(await getKV(up, 'seed.strict')).toEqual(DEFAULT_SEEDS.strict);
    expect(await getKV(up, 'maxes.logged')).toEqual(LOGGED_MAXES);
    expect(await new LiftingDB('brand-new').kv.count()).toBe(0);
  });
  it('is filled in when an old backup is restored', async () => {
    const d = new LiftingDB('restore');
    await importAll(d, { app: 'lifting-tracker', schemaVersion: 1, exportedAt: '', tables: { sessions: [], kv: [], bodyweight: [] } });
    expect(await getKV(d, 'maxes.logged')).toEqual(LOGGED_MAXES);
  });
});

it('keeps the link key out of backups and on this phone', async () => {
  const d = new LiftingDB('link-backup');
  await setKV(d, 'link.token', 'mine');
  await setKV(d, 'loading', { bar: 45 });
  const b = await exportAll(d);
  expect(JSON.stringify(b)).not.toContain('mine');
  b.tables.kv.push({ key: 'link.token', value: 'someone-else' });
  await importAll(d, b);
  expect(await getKV(d, 'link.token')).toBe('mine');
});

it('clears built-in numbers on a friend\'s phone and keeps every set logged', async () => {
  const d = new LiftingDB('not-anthony');
  await fillLegacyDefaults(d.kv);
  await setKV(d, 'percents.bench', 'kept');
  const base: Session = { id: 'x', date: '2026-12-21', order: 1, createdAt: '2026-12-21T20:00:00Z', tags: ['TEST'], exercises: [{ name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 185, reps: 8 }] }] };
  const program = { lift: 'bench' as const, wave: '8s' as const, week: 3 as const, max: 294.5, amrapReps: 8 };
  const own = { ...base, id: 'own', program: { ...program, max: 225 } };
  await d.sessions.bulkPut([{ ...base, program }, own]);
  await d.transaction('rw', d.sessions, d.kv, () => clearProgram(d));
  expect(await d.kv.toCollection().primaryKeys()).toEqual(['percents.bench']);
  expect(await d.sessions.get('x')).toEqual(base);
  expect(await d.sessions.get('own')).toEqual(own);
});

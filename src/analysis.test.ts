import { describe, expect, it } from 'vitest';
import { accessoryList, accessorySeries, amrapPoints, consistency, exerciseKey, findStalls, injuryEvents, restInsights, waveStats, weekStart, weeklyVolume } from './analysis';
import type { Session } from './types';

const s = (date: string, extra: Partial<Session> = {}): Session => ({ id: date, date, order: 0, createdAt: '', tags: [], exercises: [], ...extra });

describe('analysis', () => {
  const sessions: Session[] = [
    s('2026-11-25', { tags: ['TEST'], exercises: [{ name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 145, reps: 5 }, { weight: 215, reps: 12, amrap: true, target: 10 }] }] }),
    s('2026-12-09', { exercises: [{ name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 190, reps: 8 }, { weight: 190, reps: 14, amrap: true, target: 8 }] }], injuries: ['shoulder'], notes: 'shoulder bothered me' }),
    s('2026-12-16', { exercises: [{ name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 215, reps: 10, amrap: true, target: 7 }] }] }),
  ];
  it('collects AMRAP points and wave stats', () => {
    const pts = amrapPoints(sessions);
    expect(pts.map((p) => p.over)).toEqual([2, 6, 3]);
    expect(waveStats(pts, 'bench').find((w) => w.wave === '10s')).toMatchObject({ avgOver: 2, testAvgOver: 2 });
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-18')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
  });
  it('sums main-lift volume per week', () => {
    expect(weeklyVolume(sessions).find((w) => w.week === '2026-12-07')!.bench).toBe(190 * 8 + 190 * 14);
  });
  it('groups accessory spellings and finds stalls', () => {
    expect(exerciseKey('Pull ups')).toBe(exerciseKey('Pull up'));
    const curls = ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05'].map((d, i) =>
      s(d, { exercises: [{ name: 'Curls', kind: 'accessory', sets: [{ weight: 95, reps: [8, 8, 9, 8, 8, 7][i] }] }] }));
    expect(accessoryList(curls)[0]).toMatchObject({ name: 'Curls', sessions: 6, weighted: true });
    expect(accessorySeries(curls, 'curl').map((p) => p.topReps)).toEqual([8, 8, 9, 8, 8, 7]);
    expect(findStalls(curls, '2026-12-18')).toHaveLength(1);
  });
  it('consistency and injuries', () => {
    const c = consistency(sessions, '2026-12-18', 4);
    expect(c.missedWeeks).toEqual(['2026-11-30']);
    expect(c.longestGapDays).toBe(14);
    expect(injuryEvents(sessions)[0]).toMatchObject({ area: 'shoulder', date: '2026-12-09' });
  });
});

describe('rest vs performance', () => {
  it('buckets + sets and same-weight sets by rest time', () => {
    const mk = (i: number, sets: object[]): import('./types').Session => ({
      id: String(i), date: `2026-12-${10 + i}`, order: i, createdAt: '', tags: [],
      exercises: [{ name: 'Curls', kind: 'accessory', sets: sets as import('./types').SetEntry[] }],
    });
    const sessions = [0, 1, 2].flatMap((i) => [
      mk(i, [{ weight: 30, reps: 10 }, { weight: 30, reps: 8, restSec: 80 }, { weight: 30, reps: 10, restSec: 200 }]),
      mk(i + 3, [{ weight: 200, reps: 3, restSec: 190, amrap: true, target: 3 }, { weight: 200, reps: 6, restSec: 220, amrap: true, target: 3 }]),
    ]);
    const r = restInsights(sessions);
    expect(r.accessories[0]).toMatchObject({ n: 3, value: 80 });
    expect(r.accessories[2]).toMatchObject({ n: 3, value: 125 });
    expect(r.bestAccessories).toBe('2:30–3:30');
    expect(r.bestPlus).toBe('3:30–4:30');
  });

  it('leaves out forgotten and accidental taps', () => {
    const s: import('./types').Session = {
      id: 'x', date: '2026-12-20', order: 0, createdAt: '', tags: [],
      exercises: [{ name: 'Curls', kind: 'accessory', sets: [
        { weight: 30, reps: 10 }, { weight: 30, reps: 10, restSec: 180 }, { weight: 30, reps: 10, restSec: 170 },
        { weight: 30, reps: 10, restSec: 5 }, { weight: 30, reps: 9, restSec: 1500 }, { weight: 30, reps: 9, restSec: 190 },
      ] }],
    };
    const r = restInsights([s]);
    expect(r.ignored).toBe(2);
    expect(r.timed).toBe(3);
  });
});

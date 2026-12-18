import { existsSync, readFileSync } from 'node:fs';
import { describe as describeAll, expect, it } from 'vitest';
import { injuriesIn, parseLog, parseScheme } from './parse';
import type { Session } from '../types';

// The fixture is an excerpt of real training notes, kept out of the public repo (see .gitignore).
const fixtureUrl = new URL('./fixture.txt', import.meta.url);
const hasFixture = existsSync(fixtureUrl);
const describe = hasFixture ? describeAll : describeAll.skip;
const text = hasFixture ? readFileSync(fixtureUrl, 'utf8') : '';
const parsed = parseLog(text, '2026-12-18T00:00:00.000Z', 2026);
const byDate = (d: string, nth = 0) => parsed.filter((p) => p.session.date === d)[nth];
const main = (s: Session) => s.exercises.find((e) => e.kind === 'main')!;
const ex = (s: Session, name: string) => s.exercises.find((e) => e.name.toLowerCase().startsWith(name.toLowerCase()))!;
const w = (s: Session) => main(s).sets.map((x) => [x.weight, x.reps, x.amrap ? x.target : undefined]);

describe('dates', () => {
  it('uses the header year when the date has none', () => {
    expect(byDate('2025-03-10')).toBeDefined();
  });
  it('keeps file order and flags out-of-order and duplicate dates', () => {
    const i = parsed.findIndex((p) => p.session.date === '2025-04-21' && p.session.order > 4);
    expect(parsed[i].session.importFlags?.join()).toMatch(/out of order/);
    expect(parsed[i].session.importFlags?.join()).toMatch(/duplicated/);
    expect(byDate('2026-03-23', 1).session.importFlags?.join()).toMatch(/duplicated/);
    expect(byDate('2026-08-26').session.importFlags?.join()).toMatch(/out of order/);
  });
  it('reads tags and splits', () => {
    expect(byDate('2026-02-01').session.tags).toEqual(['TEST']);
    expect(byDate('2026-02-01').session.title).toBe("Chest and Tri's");
    expect(byDate('2025-04-30').session.tags).toEqual(['DELOAD']);
  });
});

describe('main lifts', () => {
  it('header-only AMRAP', () => {
    expect(w(byDate('2025-02-19').session).at(-1)).toEqual([215, 4, 3]);
    expect(main(byDate('2025-02-19').session).sets).toHaveLength(5);
    expect(w(byDate('2026-09-14').session).at(-1)).toEqual([115, 9, 5]);
    expect(w(byDate('2025-07-01').session).at(-1)).toEqual([110, 9, 4]);
  });
  it('reps-then-weight lines', () => {
    expect(w(byDate('2025-02-26').session)[0]).toEqual([135, 5, undefined]);
    expect(w(byDate('2025-06-10').session)).toEqual([[70, 5, undefined], [80, 3, undefined], [95, 2, undefined], [100, 1, undefined], [110, 9, 8]]);
  });
  it('test day ramps', () => {
    expect(w(byDate('2025-04-21').session).at(-1)).toEqual([130, 4, 3]);
    expect(byDate('2025-04-21').session.tags).toContain('TEST');
    expect(w(byDate('2026-03-23').session).at(-1)).toEqual([240, 3, 3]);
    expect(w(byDate('2026-08-31').session).at(-1)).toEqual([130, 9, 8]);
  });
  it('reps list header then weights', () => {
    const s = byDate('2026-02-01').session;
    expect(w(s).map((x) => x[0])).toEqual([135, 165, 195, 210, 225, 235]);
    expect(w(s).at(-1)).toEqual([235, 5, 5]);
  });
  it('intensification formats', () => {
    expect(w(byDate('2026-12-16').session)).toEqual([[175, 3, undefined], [200, 3, undefined], [215, 7, undefined], [215, 7, undefined], [215, 7, undefined], [215, 10, 7]]);
    expect(w(byDate('2026-12-14').session).map((x) => x[0])).toEqual([100, 115, 120, 120, 120, 120]);
    expect(w(byDate('2026-12-14').session).at(-1)).toEqual([120, 10, 7]);
    expect(w(byDate('2026-08-24').session).at(-1)).toEqual([115, 9, 7]);
    expect(main(byDate('2026-08-24').session).sets).toHaveLength(6);
    expect(w(byDate('2026-03-19').session).at(-1)).toEqual([125, 7, 3]);
  });
  it('rep list under header', () => {
    expect(main(byDate('2026-11-09').session).sets.map((x) => x.reps)).toEqual([10, 10, 10, 8, 8]);
  });
  it('weights list under header', () => {
    expect(main(byDate('2026-12-01').session).sets.map((x) => x.weight)).toEqual([65, 85, 100]);
    expect(main(byDate('2025-10-26').session).sets.map((x) => [x.weight, x.reps])).toEqual([[135, 8], [145, 8], [155, 8]]);
  });
  it('warmup bench line before the real one', () => {
    const s = byDate('2026-04-06').session;
    expect(s.exercises.filter((e) => e.kind === 'main')).toHaveLength(1);
  });
  it('flags missing AMRAP reps for review', () => {
    expect(byDate('2026-08-17').review.map((r) => r.reason).join()).toMatch(/no reps/);
    expect(byDate('2026-02-19').review.map((r) => r.reason).join()).toMatch(/no reps/);
  });
});

describe('accessories', () => {
  it('dumbbells written as 25s', () => {
    expect(ex(byDate('2025-02-19').session, 'Curls').sets).toEqual([
      { weight: 25, reps: 12 }, { weight: 25, reps: 12 }, { weight: 25, reps: 12 },
    ]);
  });
  it('weighted pull-ups with reps on one line', () => {
    expect(ex(byDate('2025-06-10').session, 'Pull up').sets.map((x) => [x.weight, x.reps])).toEqual([[25, 6], [25, 5], [25, 4], [25, 3], [25, 2]]);
    expect(ex(byDate('2026-10-19').session, 'Pull ups').sets.at(-1)).toEqual({ weight: 90, reps: 0.8 });
    expect(ex(byDate('2026-03-24').session, 'Pull ups').sets.at(-1)).toEqual({ weight: 25, reps: 7.5 });
  });
  it('bands by colour and abbreviation', () => {
    const s = byDate('2025-11-18').session;
    const bands = ex(s, 'Band pull downs').sets;
    expect(bands[1]).toEqual({ bands: ['black', 'blue'], reps: 13 });
    expect(ex(byDate('2026-02-01').session, 'Push downs').sets[1]).toEqual({ bands: ['green', 'blue', 'red'], reps: 10 });
    expect(ex(byDate('2026-12-16').session, 'Tricep push aways').sets[0]).toMatchObject({ bands: ['green'], reps: 12 });
  });
  it('flags cheat/help/failed', () => {
    const c = ex(byDate('2025-11-18').session, 'Curls').sets;
    expect(c[1].flags).toContain('cheat');
    expect(c[0].weight).toBe(85);
  });
  it('skipped exercises are kept but marked', () => {
    const s = byDate('2026-02-19').session;
    expect(ex(s, 'Adductor').skipped).toBe(true);
    expect(ex(s, 'Green band punches').skipped).toBe(true);
    expect(ex(byDate('2026-10-19').session, 'Ez bar curls').skipped).toBe(true);
  });
  it('count-first header', () => {
    expect(ex(byDate('2026-09-14').session, 'shrugs').sets.map((x) => x.weight)).toEqual([135, 185, 185]);
  });
  it('keeps Austin curls, drops other people and Putin taps', () => {
    expect(ex(byDate('2026-09-28').session, 'Austin curls')).toBeDefined();
    expect(byDate('2025-05-20').excluded).toEqual(['Sydney 50 2']);
    expect(byDate('2026-09-14').excluded[0]).toMatch(/Putin/);
    expect(ex(byDate('2025-05-20').session, 'Curls').sets.map((x) => [x.weight, x.reps])).toEqual([[45, 15], [65, 8], [65, 8]]);
  });
  it('warmups are not working sets', () => {
    const s = byDate('2025-02-19').session;
    expect(s.exercises.filter((e) => e.kind === 'warmup').map((e) => e.name)).toEqual(['Spider 3x3', 'Hip Car 3x2', 'Side Hip 3x10', 'Bench WU 3x5']);
  });
});

describe('session extras', () => {
  it('ratings, injuries, cardio, bodyweight', () => {
    expect(byDate('2025-08-26').session).toMatchObject({ rating: 4, injuries: ['groin'] });
    expect(byDate('2026-12-01').session).toMatchObject({ rating: 1 });
    expect(byDate('2026-12-01').session.injuries).toContain('back');
    expect(byDate('2025-06-26').session.injuries).toContain('shoulder');
    expect(byDate('2026-02-13').session.exercises[0]).toMatchObject({ kind: 'cardio', cardio: { miles: 1, seconds: 570 } });
    expect(byDate('2025-10-26').bodyweight).toBe(186.8);
    expect(byDate('2026-02-01').session.rating).toBe(5);
    expect(byDate('2026-02-01').session.ratingNote).toMatch(/watched Sam/);
  });
});

describeAll('injury words', () => {
  it('does not read split names or warmups as injuries', () => {
    expect(injuriesIn("Back and Bi's")).toEqual([]);
    expect(injuriesIn('Shoulder cars x2')).toEqual([]);
    expect(injuriesIn('Push ups 20 25 on back')).toEqual([]);
    expect(injuriesIn('Tricep push downs 1x tricep bothered me')).toEqual(['tricep']);
    expect(injuriesIn('Hex bar deadlift 3x5 not today knees')).toEqual(['knees']);
  });
  (hasFixture ? it : it.skip)('uncertain values go to review', () => {
    expect(byDate('2026-03-24').review.map((r) => r.line)).toContain('28? blue wrapped seated first 10 squeeze');
  });
});

describeAll('scheme', () => {
  it('reads common headers', () => {
    expect(parseScheme('3x 8 95 lb', 'Squat', false).slots[0]).toMatchObject({ weight: 95, reps: 8 });
    expect(parseScheme('4x 8+ 95lb 12', 'Strict press', true).slots.at(-1)).toMatchObject({ weight: 95, reps: 12, plus: true });
    expect(parseScheme('3x 8 8 10 135', 'Bench', true).slots.map((s) => [s.weight, s.reps])).toEqual([[135, 8], [135, 8], [135, 10]]);
    expect(parseScheme('3x75', 'Skull crushers', false).slots[0]).toMatchObject({ weight: 75 });
    expect(parseScheme('4x 10 orange band', 'Rear delts', false)).toMatchObject({ bands: ['orange'] });
  });
});

import { describe, expect, it } from 'vitest';
import { parseLog } from './import/parse';
import { sessionToText, shortcutUrl } from './notes-text';
import type { Session } from './types';

describe('notes text', () => {
  const s: Session = {
    id: 'x', date: '2026-12-16', order: 0, createdAt: '', tags: ['TEST'], title: 'Bench day', rating: 5, ratingNote: 'Felt good watched Sam',
    exercises: [
      { name: 'Bench', kind: 'main', lift: 'bench', sets: [{ weight: 175, reps: 3 }, { weight: 215, reps: 10, amrap: true, target: 7 }] },
      { name: 'Push downs', kind: 'accessory', sets: [{ bands: ['black', 'blue'], reps: 10, flags: ['cheat'] }] },
      { name: 'Hutch curls', kind: 'accessory', skipped: true, sets: [] },
    ],
  };
  it('writes my format', () => {
    expect(sessionToText(s)).toBe(
      '12/16/26 Bench day TEST\n\nBench\n175 3\n215 7+ got 10\n\nPush downs\nBlack blue 10 cheat\n\nHutch curls not today\nFelt good watched Sam 5/5',
    );
  });
  it('round-trips through the importer', () => {
    const back = parseLog(`Lifting 2026\n${sessionToText(s)}`, 'now', 2026)[0].session;
    expect(back.exercises.find((e) => e.kind === 'main')!.sets.at(-1)).toMatchObject({ weight: 215, reps: 10, amrap: true, target: 7 });
    expect(back.exercises.find((e) => e.name === 'Push downs')!.sets[0]).toMatchObject({ bands: ['black', 'blue'], reps: 10, flags: ['cheat'] });
    expect(back.exercises.find((e) => e.name.startsWith('Hutch'))!.skipped).toBe(true);
    expect(back.rating).toBe(5);
  });
});

describe('supersets', () => {
  const s: Session = {
    id: 'y', date: '2026-12-18', order: 0, createdAt: '', tags: [],
    exercises: [
      { name: 'Skull crushers', kind: 'accessory', sets: [{ weight: 60, reps: 12 }] },
      { name: 'Hammer curls', kind: 'accessory', superset: true, sets: [{ weight: 35, reps: 10 }] },
      { name: 'Push ups', kind: 'accessory', sets: [{ reps: 20 }] },
    ],
  };
  it('writes supersets right under each other and separate exercises one line apart', () => {
    expect(sessionToText(s)).toBe('12/18/26\n\nSkull crushers\n60 12\nHammer curls\n35 10\n\nPush ups\n20');
  });
  it('reads supersets back from the notes', () => {
    const back = parseLog(`Lifting 2026\n${sessionToText(s)}`, 'now', 2026)[0].session;
    expect(back.exercises.map((e) => [e.name, !!e.superset])).toEqual([
      ['Skull crushers', false], ['Hammer curls', true], ['Push ups', false],
    ]);
  });
});

describe('shortcut url', () => {
  it('encodes name and text', () => {
    expect(shortcutUrl('Lifting Log', '12/16/26 Bench\n215 got 10')).toBe(
      'shortcuts://run-shortcut?name=Lifting%20Log&input=text&text=12%2F16%2F26%20Bench%0A215%20got%2010',
    );
  });
});

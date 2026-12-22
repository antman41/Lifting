import type { KeyValue, LiftingDB } from './db';
import { DEFAULT_SEEDS, LOGGED_MAXES } from './program';
import { LIFTS } from './types';

interface KVTable {
  get(key: string): PromiseLike<KeyValue | undefined>;
  put(row: KeyValue): PromiseLike<unknown>;
}

/**
 * Early versions had Anthony's maxes, program position and goal built in as defaults.
 * They now live in the stored data, so a new install starts blank. This copies them into data
 * made by those versions (his phone, or a backup from it) and never replaces a saved value.
 */
export async function fillLegacyDefaults(kv: KVTable): Promise<void> {
  const rows: KeyValue[] = [
    ...LIFTS.map((l) => ({ key: `seed.${l}`, value: DEFAULT_SEEDS[l] })),
    { key: 'maxes.logged', value: LOGGED_MAXES },
    { key: 'goal.bench', value: 315 },
  ];
  for (const row of rows) if (!(await kv.get(row.key))) await kv.put(row);
}

/**
 * Undoes fillLegacyDefaults on a phone that isn't Anthony's: drops the maxes, program position and
 * goal that came with the app. Every session stays, but one planned from a built-in max becomes an
 * extra day, since its wave and week weren't this person's.
 * Call inside a read-write transaction on sessions and kv, and save new seeds in the same one.
 */
export async function clearProgram(d: LiftingDB): Promise<void> {
  await d.kv.bulkDelete([...LIFTS.map((l) => `seed.${l}`), 'maxes.logged', 'maxes.manual', 'goal.bench']);
  await d.sessions.toCollection().modify((s) => {
    if (s.program && s.program.max === DEFAULT_SEEDS[s.program.lift].max) delete s.program;
  });
}

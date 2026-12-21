import type { KeyValue } from './db';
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

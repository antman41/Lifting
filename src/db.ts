import Dexie, { type Table } from 'dexie';

/** One training day. Exercises are stored inside the session (filled in by later steps). */
export interface Session {
  id: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
  /** Position in the original log, so file order is kept even when dates are out of order. */
  order: number;
  tags: string[];
  notes?: string;
  rating?: number;
  exercises: unknown[];
}

export interface KeyValue {
  key: string;
  value: unknown;
}

export interface BodyweightEntry {
  id: string;
  date: string;
  lb: number;
}

export class LiftingDB extends Dexie {
  sessions!: Table<Session, string>;
  kv!: Table<KeyValue, string>;
  bodyweight!: Table<BodyweightEntry, string>;

  constructor(name = 'lifting') {
    super(name);
    this.version(1).stores({
      sessions: 'id, date, order',
      kv: 'key',
      bodyweight: 'id, date',
    });
  }
}

export const TABLES = ['sessions', 'kv', 'bodyweight'] as const;
export type TableName = (typeof TABLES)[number];

export const db = new LiftingDB();

export function newId(): string {
  return crypto.randomUUID();
}

export async function getKV<T>(d: LiftingDB, key: string): Promise<T | undefined> {
  const row = await d.kv.get(key);
  return row?.value as T | undefined;
}

export async function setKV(d: LiftingDB, key: string, value: unknown): Promise<void> {
  await d.kv.put({ key, value });
}

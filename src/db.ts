import Dexie, { type Table } from 'dexie';
import { fillLegacyDefaults } from './legacy';
import type { Session } from './types';

export type { Session };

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
    // Runs only on databases made by version 1, never on a new install.
    this.version(2).upgrade((tx) => fillLegacyDefaults(tx.table<KeyValue, string>('kv')));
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

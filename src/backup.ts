import { fillLegacyDefaults } from './legacy';
import { type KeyValue, type LiftingDB, TABLES, type TableName, getKV, setKV } from './db';

export const APP_ID = 'lifting-tracker';
export const SCHEMA_VERSION = 2;
/** The friend link belongs to this phone: its key never goes into a backup file or comes out of one. */
const isLinkRow = (row: unknown) => String((row as KeyValue).key ?? '').startsWith('link.');
export const LAST_EXPORT_KEY = 'meta.lastExportAt';
export const BACKUP_REMINDER_DAYS = 14;

export interface Backup {
  app: typeof APP_ID;
  schemaVersion: number;
  exportedAt: string;
  tables: Record<TableName, unknown[]>;
}

export async function exportAll(d: LiftingDB, now = new Date()): Promise<Backup> {
  const tables = {} as Record<TableName, unknown[]>;
  await d.transaction('r', TABLES.map((t) => d.table(t)), async () => {
    for (const t of TABLES) tables[t] = await d.table(t).toArray();
    tables.kv = tables.kv.filter((r) => !isLinkRow(r));
  });
  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), tables };
}

export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `lifting-backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

/** Checks a parsed backup file and returns a readable error, or null if it looks valid. */
export function validateBackup(data: unknown): string | null {
  if (!data || typeof data !== 'object') return 'That file is not a backup (not JSON data).';
  const b = data as Partial<Backup>;
  if (b.app !== APP_ID) return 'That file is not a Lifting Tracker backup.';
  if (typeof b.schemaVersion !== 'number') return 'The backup has no version number.';
  if (b.schemaVersion > SCHEMA_VERSION)
    return 'This backup came from a newer version of the app. Update the app first.';
  if (!b.tables || typeof b.tables !== 'object') return 'The backup has no data tables.';
  for (const t of TABLES) {
    const rows = (b.tables as Record<string, unknown>)[t];
    if (rows !== undefined && !Array.isArray(rows)) return `The "${t}" table in the backup is damaged.`;
  }
  return null;
}

export interface ImportSummary {
  counts: Record<TableName, number>;
}

/** Replaces ALL data in the app with the backup's contents, in one transaction. */
export async function importAll(d: LiftingDB, data: unknown): Promise<ImportSummary> {
  const err = validateBackup(data);
  if (err) throw new Error(err);
  const b = data as Backup;
  const counts = {} as Record<TableName, number>;
  await d.transaction('rw', TABLES.map((t) => d.table(t)), async () => {
    const link = (await d.kv.toArray()).filter(isLinkRow);
    for (const t of TABLES) {
      const rows = ((b.tables[t] ?? []) as object[]).filter((r) => t !== 'kv' || !isLinkRow(r));
      await d.table(t).clear();
      await d.table(t).bulkPut(rows);
      counts[t] = rows.length;
    }
    await d.kv.bulkPut(link);
    if (b.schemaVersion < 2) await fillLegacyDefaults(d.kv);
  });
  return { counts };
}

export async function markExported(d: LiftingDB, now = new Date()): Promise<void> {
  await setKV(d, LAST_EXPORT_KEY, now.toISOString());
}

/** True when there is training data and no export in the last BACKUP_REMINDER_DAYS days. */
export async function backupIsDue(d: LiftingDB, now = new Date()): Promise<boolean> {
  const sessions = await d.sessions.count();
  if (sessions === 0) return false;
  const last = await getKV<string>(d, LAST_EXPORT_KEY);
  if (!last) return true;
  const days = (now.getTime() - new Date(last).getTime()) / 86_400_000;
  return days >= BACKUP_REMINDER_DAYS;
}

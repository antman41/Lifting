import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LiftingDB, setKV } from './db';
import { APP_ID, backupFileName, backupIsDue, exportAll, importAll, markExported, validateBackup } from './backup';

let d: LiftingDB;
let n = 0;

beforeEach(async () => {
  d = new LiftingDB(`test-${n++}`);
  await d.open();
});

const session = (id: string, date: string) => ({ id, date, order: 0, createdAt: date, tags: ['TEST'], exercises: [] });

describe('backup', () => {
  it('round-trips all tables', async () => {
    await d.sessions.bulkPut([session('a', '2026-12-14'), session('b', '2026-12-16')]);
    await d.bodyweight.put({ id: 'w1', date: '2026-12-18', lb: 195 });
    await setKV(d, 'max.bench', 294.5);
    const backup = JSON.parse(JSON.stringify(await exportAll(d)));

    const other = new LiftingDB(`test-${n++}`);
    await other.sessions.put(session('old', '2020-01-01'));
    const summary = await importAll(other, backup);

    expect(summary.counts).toEqual({ sessions: 2, kv: 1, bodyweight: 1 });
    expect((await other.sessions.toArray()).map((s) => s.id).sort()).toEqual(['a', 'b']);
    expect((await other.kv.get('max.bench'))?.value).toBe(294.5);
  });

  it('rejects files that are not backups', () => {
    expect(validateBackup(null)).toMatch(/not a backup/);
    expect(validateBackup({ app: 'other' })).toMatch(/not a Lifting Tracker/);
    expect(validateBackup({ app: APP_ID, schemaVersion: 99, tables: {} })).toMatch(/newer version/);
    expect(validateBackup({ app: APP_ID, schemaVersion: 1, tables: { sessions: 'x' } })).toMatch(/damaged/);
    expect(validateBackup({ app: APP_ID, schemaVersion: 1, tables: {} })).toBeNull();
  });

  it('leaves data untouched when the file is invalid', async () => {
    await d.sessions.put(session('keep', '2026-12-16'));
    await expect(importAll(d, { app: 'nope' })).rejects.toThrow();
    expect(await d.sessions.count()).toBe(1);
  });

  it('reminds about backups after 14 days', async () => {
    const now = new Date('2026-12-18T12:00:00Z');
    expect(await backupIsDue(d, now)).toBe(false); // no data yet
    await d.sessions.put(session('a', '2026-12-16'));
    expect(await backupIsDue(d, now)).toBe(true); // never exported
    await markExported(d, new Date('2026-12-10T12:00:00Z'));
    expect(await backupIsDue(d, now)).toBe(false);
    await markExported(d, new Date('2026-12-01T12:00:00Z'));
    expect(await backupIsDue(d, now)).toBe(true);
  });

  it('names files by date', () => {
    expect(backupFileName(new Date(2026, 11, 18))).toBe('lifting-backup-2026-12-18.json');
  });
});

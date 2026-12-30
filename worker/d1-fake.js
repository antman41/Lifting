import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** The parts of Cloudflare's D1 that the worker uses, on Node's built-in SQLite. For tests only. */
export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return {
    prepare: (sql) => prepare(sql),
    batch: async (list) => {
      const out = [];
      db.exec('BEGIN');
      for (const s of list) out.push(await s.run());
      db.exec('COMMIT');
      return out;
    },
  };
}

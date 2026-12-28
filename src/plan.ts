import { exerciseKey } from './analysis';
import { db, getKV, setKV } from './db';
import { notifyChange } from './store';
import type { Suggestion } from './suggest';

/**
 * The strict day exercise list that two linked phones share. Either phone can edit it, even offline.
 * Each exercise carries the time of its last change, and merging keeps the newer version of each one,
 * so both phones end up with the same list whichever order the changes arrive in.
 */
export interface PlanItem {
  /** exerciseKey(name), so the same exercise added on both phones is one item. */
  id: string;
  name: string;
  sets: number;
  /** Target reps. Without it, each person gets the app's usual range. */
  reps?: number;
  pos: number;
  /** When it last changed (ms) and who changed it. */
  at: number;
  by?: string;
  /** Kept as a marker so the other phone removes it too. */
  removed?: boolean;
}

const KEY = 'plan.strict';
const MAX_ITEMS = 200;

export const activeItems = (items: PlanItem[]) =>
  items.filter((i) => !i.removed).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1));

const newer = (a: PlanItem, b: PlanItem) => (a.at !== b.at ? a.at > b.at : JSON.stringify(a) >= JSON.stringify(b));

export function mergePlans(a: PlanItem[], b: PlanItem[]): PlanItem[] {
  const out = new Map<string, PlanItem>();
  for (const i of [...a, ...b]) {
    const had = out.get(i.id);
    if (!had || newer(i, had)) out.set(i.id, i);
  }
  return [...out.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
}

const whole = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : undefined;

/** Reads a list that came from the other phone, dropping anything malformed. */
export function readPlan(raw: unknown): PlanItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ITEMS).flatMap((r) => {
    const name = typeof r?.name === 'string' ? r.name.trim().slice(0, 40) : '';
    const id = exerciseKey(name);
    const at = whole(r?.at, 0, Number.MAX_SAFE_INTEGER);
    if (!id || at === undefined) return [];
    return [makeItem({ id, name, sets: whole(r.sets, 1, 10) ?? 3, reps: whole(r.reps, 1, 100), pos: whole(r.pos, 0, 1000) ?? 0, at, by: typeof r.by === 'string' ? r.by.slice(0, 20) : undefined, removed: r.removed === true })];
  });
}

/** One key order and no empty fields, so equal items always have equal JSON on both phones. */
function makeItem({ id, name, sets, reps, pos, at, by, removed }: PlanItem): PlanItem {
  return { id, name, sets, ...(reps !== undefined && { reps }), pos, at, ...(by && { by }), ...(removed && { removed }) };
}

export type PlanEdit =
  | { type: 'add'; name: string; sets?: number }
  | { type: 'change'; id: string; sets?: number; reps?: number | null }
  | { type: 'move'; id: string; by: -1 | 1 }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

export function applyEdit(items: PlanItem[], edit: PlanEdit, by: string | undefined, now: number): PlanItem[] {
  const active = activeItems(items);
  // Always later than what it replaces, even if the other phone's clock runs ahead.
  const stamp = (i: PlanItem, p: Partial<PlanItem>) => makeItem({ ...i, ...p, by, at: Math.max(now, i.at + 1) });
  let changed: PlanItem[] = [];
  if (edit.type === 'add') {
    const name = edit.name.trim().slice(0, 40);
    const id = exerciseKey(name);
    if (!id || active.some((i) => i.id === id)) return items;
    const old = items.find((i) => i.id === id);
    const pos = (active.at(-1)?.pos ?? -1) + 1;
    changed = [stamp({ id, name, sets: 3, pos, at: old?.at ?? 0 }, { sets: whole(edit.sets, 1, 10) ?? 3 })];
  } else if (edit.type === 'clear') {
    changed = active.map((i) => stamp(i, { removed: true }));
  } else {
    const k = active.findIndex((i) => i.id === edit.id);
    if (k < 0) return items;
    if (edit.type === 'remove') changed = [stamp(active[k], { removed: true })];
    else if (edit.type === 'change') {
      changed = [stamp(active[k], {
        sets: whole(edit.sets, 1, 10) ?? active[k].sets,
        reps: edit.reps === null ? undefined : whole(edit.reps, 1, 100) ?? active[k].reps,
      })];
    } else {
      const to = k + edit.by;
      if (to < 0 || to >= active.length) return items;
      const order = active.slice();
      [order[k], order[to]] = [order[to], order[k]];
      changed = order.flatMap((i, pos) => (i.pos === pos ? [] : [stamp(i, { pos })]));
    }
  }
  return mergePlans(items, changed);
}

export async function getPlan(): Promise<PlanItem[]> {
  return (await getKV<PlanItem[]>(db, KEY)) ?? [];
}

export async function editPlan(...edits: PlanEdit[]) {
  await db.transaction('rw', db.kv, async () => {
    const by = await getKV<string>(db, 'me.name');
    let items = await getPlan();
    for (const e of edits) items = applyEdit(items, e, by, Date.now());
    await setKV(db, KEY, items);
  });
  notifyChange();
}

/** Starts the shared list from the app's current suggestions. */
export const planFromSuggestions = (list: Suggestion[]) =>
  editPlan(...list.map((s): PlanEdit => ({ type: 'add', name: s.exercise, sets: s.sets })));

/** Adds the other phone's changes to this one. */
export async function mergeIn(theirs: PlanItem[]) {
  const changed = await db.transaction('rw', db.kv, async () => {
    const mine = await getPlan();
    const merged = mergePlans(mine, theirs);
    if (JSON.stringify(merged) === JSON.stringify(mine)) return false;
    await setKV(db, KEY, merged);
    return true;
  });
  if (changed) notifyChange();
}

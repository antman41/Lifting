import { DEFAULT_NOTES_SETTINGS, type NotesSettings } from './notes-text';
import { DEFAULT_EQUIPMENT, type EquipmentSettings } from './equipment';
import { useEffect, useState } from 'preact/hooks';
import { db, getKV, setKV } from './db';
import {
  DEFAULT_PERCENTS, deriveState, maxesFromSessions, type MaxPoint, type PercentTable,
  type ProgramSeed, type ProgramState,
} from './program';
import { type Lift, LIFTS, type Session } from './types';

const CHANGE = 'lifting-db-change';

/** Call after any write so screens that read data refresh. */
export function notifyChange() {
  dispatchEvent(new Event(CHANGE));
}

/** Calls `fn` after every write. */
export function onDataChange(fn: () => void) {
  addEventListener(CHANGE, fn);
}

/** Runs an async loader now and again whenever data changes. */
export function useData<T>(load: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let alive = true;
    const run = () => load().then((v) => alive && setValue(() => v));
    run();
    addEventListener(CHANGE, run);
    return () => {
      alive = false;
      removeEventListener(CHANGE, run);
    };
  }, deps);
  return value;
}

export interface LoadingSettings {
  increment: number;
  bar: number;
}
export const DEFAULT_LOADING: LoadingSettings = { increment: 5, bar: 45 };

export async function getPercents(lift: Lift): Promise<PercentTable> {
  return (await getKV<PercentTable>(db, `percents.${lift}`)) ?? structuredClone(DEFAULT_PERCENTS);
}
export async function savePercents(lift: Lift, table: PercentTable) {
  await setKV(db, `percents.${lift}`, table);
  notifyChange();
}

export async function getSeed(lift: Lift): Promise<ProgramSeed> {
  return (await getKV<ProgramSeed>(db, `seed.${lift}`)) ?? { lift, max: 0, wave: '10s', week: 1, setAt: '' };
}
/** True on a new install, before the maxes are entered. */
export async function needsSetup(): Promise<boolean> {
  for (const lift of LIFTS) if (!(await getKV(db, `seed.${lift}`))) return true;
  return false;
}
export async function saveSeed(seed: ProgramSeed) {
  await setKV(db, `seed.${seed.lift}`, seed);
  notifyChange();
}

export async function getLoading(): Promise<LoadingSettings> {
  return (await getKV<LoadingSettings>(db, 'loading')) ?? DEFAULT_LOADING;
}
export async function saveLoading(l: LoadingSettings) {
  await setKV(db, 'loading', l);
  notifyChange();
}

export async function allSessions(): Promise<Session[]> {
  const rows = await db.sessions.toArray();
  return rows.sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));
}

export async function programStates(): Promise<Record<Lift, ProgramState>> {
  const sessions = await db.sessions.toArray();
  const out = {} as Record<Lift, ProgramState>;
  for (const lift of LIFTS) out[lift] = deriveState(await getSeed(lift), sessions);
  return out;
}

/** Logged maxes, manual changes, and test results from the app, by date. */
export async function maxHistory(lift: Lift): Promise<MaxPoint[]> {
  const manual = (await getKV<MaxPoint[]>(db, 'maxes.manual')) ?? [];
  const sessions = await db.sessions.toArray();
  const state = deriveState(await getSeed(lift), sessions);
  const logged = ((await getKV<MaxPoint[]>(db, 'maxes.logged')) ?? []).filter((m) => m.lift === lift);
  const all = [...logged, ...manual, ...state.maxHistory, ...maxesFromSessions(sessions, lift, logged[0]?.date)].filter((m) => m.lift === lift);
  // One point per date; the logged list wins over what the notes say.
  const byDate = new Map<string, MaxPoint>();
  for (const m of all) if (!byDate.has(m.date)) byDate.set(m.date, m);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export async function addManualMax(point: MaxPoint) {
  // A second change on the same day corrects the first one.
  const manual = ((await getKV<MaxPoint[]>(db, 'maxes.manual')) ?? []).filter((m) => m.lift !== point.lift || m.date !== point.date);
  manual.push(point);
  await setKV(db, 'maxes.manual', manual);
}

export function todayISO(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}


export async function getEquipment(): Promise<EquipmentSettings> {
  const saved = await getKV<EquipmentSettings>(db, 'equipment');
  return saved ?? structuredClone(DEFAULT_EQUIPMENT);
}
export async function saveEquipment(e: EquipmentSettings) {
  await setKV(db, 'equipment', e);
  notifyChange();
}


export async function getNotesSettings(): Promise<NotesSettings> {
  return { ...DEFAULT_NOTES_SETTINGS, ...((await getKV<Partial<NotesSettings>>(db, 'notes')) ?? {}) };
}
export async function saveNotesSettings(n: NotesSettings) {
  await setKV(db, 'notes', n);
  notifyChange();
}

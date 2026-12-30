import { db, getKV, setKV } from './db';
import { buildSnapshot, readSnapshot, type Snapshot } from './friend';
import { getPlan, mergeIn } from './plan';
import { allSessions, maxHistory, notifyChange, onDataChange, programStates, todayISO } from './store';

/** The friend link's address. VITE_LINK_API points tests at a local copy. */
const API = import.meta.env.VITE_LINK_API ?? 'https://lifting-link.pages.dev';

export interface Invite { code: string; expiresAt: number }
export interface FriendData { id: string; name: string; snapshot: Snapshot | null; updatedAt?: number }
export interface LinkState {
  name: string;
  invite?: Invite;
  friends: FriendData[];
  /** The others left, so the link is over. */
  ended: boolean;
}

class LinkError extends Error {
  constructor(readonly code: string) {
    super(MESSAGES[code] ?? 'Something went wrong. Try again in a minute.');
  }
}
const MESSAGES: Record<string, string> = {
  offline: "Couldn't connect. Check your signal and try again.",
  name_needed: 'Enter your name first.',
  bad_code: "That code didn't work. It may have been used or be over a day old. Ask for a new one.",
  own_code: "That's your own code. Your friend enters it on their phone.",
  already_linked: "You're already linked. Unlink first, or have them join you with a code from your phone.",
  group_full: 'Four people is the most that can be linked.',
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getKV<string>(db, 'link.token');
  let res: Response;
  let data: { error?: string };
  try {
    res = await fetch(API + path, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    data = await res.json();
  } catch {
    throw new LinkError('offline');
  }
  if (!res.ok) throw new LinkError(data.error ?? 'server');
  return data as T;
}

const LINK_KEYS = ['link.token', 'link.invite', 'link.friend', 'link.friends', 'link.pushed', 'link.ended'];

async function forget() {
  await db.kv.bulkDelete(LINK_KEYS);
}

/** What was last fetched. Versions before groups saved one friend, without an id. */
async function savedFriends(): Promise<FriendData[]> {
  const one = await getKV<Omit<FriendData, 'id'>>(db, 'link.friend');
  return (await getKV<FriendData[]>(db, 'link.friends')) ?? (one ? [{ ...one, id: '' }] : []);
}

export async function linkState(): Promise<LinkState> {
  const invite = await getKV<Invite>(db, 'link.invite');
  return {
    name: (await getKV<string>(db, 'me.name')) ?? '',
    invite: invite && invite.expiresAt > Date.now() ? invite : undefined,
    friends: await savedFriends(),
    ended: !!(await getKV(db, 'link.ended')),
  };
}

/** Joins with a stored key if there is one; if the server has forgotten that key, starts over without it. */
async function join<T>(path: string, body: unknown): Promise<T> {
  try {
    return await call<T>('POST', path, body);
  } catch (e) {
    if (!(e instanceof LinkError) || e.code !== 'unknown_key') throw e;
    await forget();
    return call<T>('POST', path, body);
  }
}

export async function createInvite(name: string) {
  await setKV(db, 'me.name', name.trim());
  const r = await join<Invite & { token?: string }>('/invite', { name });
  if (r.token) await setKV(db, 'link.token', r.token);
  await setKV(db, 'link.invite', { code: r.code, expiresAt: r.expiresAt });
  await db.kv.delete('link.ended');
  notifyChange();
}

export async function enterCode(code: string, name: string) {
  await setKV(db, 'me.name', name.trim());
  const r = await join<{ token?: string }>('/link', { code, name });
  if (r.token) await setKV(db, 'link.token', r.token);
  await db.kv.bulkDelete(['link.ended', 'link.invite']);
  await sync();
}

/** Withdraws my code without touching anyone already linked. */
export async function cancelInvite() {
  try {
    await call('DELETE', '/invite');
  } catch (e) {
    if (!(e instanceof LinkError) || e.code !== 'unknown_key') throw e;
  }
  if ((await savedFriends()).length) await db.kv.delete('link.invite');
  else await forget();
  notifyChange();
}

export async function unlink() {
  try {
    await call('DELETE', '/me');
  } catch (e) {
    if (!(e instanceof LinkError) || e.code !== 'unknown_key') throw e;
  }
  await forget();
  notifyChange();
}

export async function mySnapshot(): Promise<Snapshot> {
  const history = { bench: await maxHistory('bench'), strict: await maxHistory('strict') };
  return buildSnapshot(await allSessions(), await programStates(), history, todayISO(), await getPlan());
}

async function syncOnce() {
  if (!(await getKV(db, 'link.token'))) return;
  try {
    const { friends } = await call<{ friends: { id: unknown; name: unknown; snapshot: unknown; updatedAt?: number }[] }>('GET', '/friends');
    // Nothing is uploaded until someone is linked.
    if (!friends.length) return;
    const next = friends.map((f): FriendData => ({ id: String(f.id), name: String(f.name), snapshot: readSnapshot(f.snapshot), updatedAt: f.updatedAt }));
    for (const f of next) if (f.snapshot) await mergeIn(f.snapshot.plan);
    const mine = await mySnapshot();
    const text = JSON.stringify(mine);
    if (text !== (await getKV(db, 'link.pushed'))) {
      await call('PUT', '/me', { snapshot: mine });
      await setKV(db, 'link.pushed', text);
    }
    const before = await savedFriends();
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      await setKV(db, 'link.friends', next);
      await db.kv.delete('link.friend');
      // Someone joined, so the code has been used.
      if (next.length > before.length) await db.kv.delete('link.invite');
      notifyChange();
    }
  } catch (e) {
    if (!(e instanceof LinkError) || e.code !== 'unknown_key') throw e;
    const wasLinked = (await savedFriends()).length > 0;
    await forget();
    if (wasLinked) await setKV(db, 'link.ended', true);
    notifyChange();
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Sends my latest numbers and fetches my friend's. Overlapping calls share one run, then run once more. */
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })().finally(() => (running = null));
  return running;
}

/** Keeps the link fresh: at launch, when the app comes back to the front, when signal returns, and after changes. */
export function startSync() {
  // Offline is normal here; the next trigger tries again.
  const quiet = () => void sync().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout>;
  onDataChange(() => {
    clearTimeout(timer);
    timer = setTimeout(quiet, 300);
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && quiet());
  addEventListener('online', quiet);
  quiet();
}

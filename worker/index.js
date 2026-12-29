/**
 * Friend link: stores the latest shared numbers for a small group of linked phones (see README, "Friend link").
 * Each phone has a random key; only its hash is stored. A phone can read only the people in its own group.
 */
const DAY = 86_400_000;
const INVITE_TTL = DAY;
const UNLINKED_TTL = 7 * DAY;
const MAX_BODY = 64 * 1024;
const MAX_UNLINKED = 500;
const MAX_GROUP = 4;
/** No 0/O or 1/I/L, so a code can be read out loud. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
};

class Refusal extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

const json = (data, status = 200) => Response.json(data, { status, headers: CORS });

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode() {
  let out = '';
  while (out.length < 8) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    // Skip the uneven tail so every character is equally likely.
    if (b < 256 - (256 % ALPHABET.length)) out += ALPHABET[b % ALPHABET.length];
  }
  return out;
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refusal(413, 'too_large');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Refusal(400, 'bad_json');
  }
  if (!body || typeof body !== 'object') throw new Refusal(400, 'bad_json');
  return body;
}

function cleanName(v) {
  const name = typeof v === 'string' ? v.trim().slice(0, 20) : '';
  if (!name) throw new Refusal(400, 'name_needed');
  return name;
}

/** The caller's row. Throws 401 when a key is given but unknown (the link was ended). */
async function caller(request, db, required) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!token && !required) return null;
  const user = token && (await db.prepare('SELECT * FROM users WHERE token_hash = ?').bind(await sha256(token)).first());
  if (!user) throw new Refusal(401, 'unknown_key');
  return user;
}

async function createUser(db, name, now) {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE group_id IS NULL').first();
  if (n >= MAX_UNLINKED) throw new Refusal(503, 'busy');
  const id = crypto.randomUUID();
  const token = randomToken();
  await db.prepare('INSERT INTO users (id, token_hash, name, created_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(token), name, now).run();
  return { id, token };
}

const groupSize = async (db, groupId) => (groupId ? (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE group_id = ?').bind(groupId).first()).n : 1);

/** Makes a one-time code. Anyone in a group can invite the next person into it. */
async function invite(request, db, now) {
  const me = await caller(request, db, false);
  const name = cleanName((await readBody(request)).name);
  if ((await groupSize(db, me?.group_id)) >= MAX_GROUP) throw new Refusal(409, 'group_full');
  await db.batch([
    db.prepare('DELETE FROM invites WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM users WHERE group_id IS NULL AND created_at < ? AND id != ? AND id NOT IN (SELECT user_id FROM invites)').bind(now - UNLINKED_TTL, me?.id ?? ''),
  ]);
  const user = me ?? (await createUser(db, name, now));
  const code = randomCode();
  const expiresAt = now + INVITE_TTL;
  await db.batch([
    db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id),
    db.prepare('INSERT OR REPLACE INTO invites (code_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(code), user.id, expiresAt),
  ]);
  return json({ code, expiresAt, token: user.token });
}

/** Withdraws my code. */
async function cancelInvite(request, db) {
  const me = await caller(request, db, true);
  await db.batch([
    db.prepare('DELETE FROM invites WHERE user_id = ?').bind(me.id),
    db.prepare('DELETE FROM users WHERE id = ? AND group_id IS NULL').bind(me.id),
  ]);
  return json({ ok: true });
}

/** Joins the group of whoever made the code. */
async function link(request, db, now) {
  const me = await caller(request, db, false);
  if (me?.group_id) throw new Refusal(409, 'already_linked');
  const body = await readBody(request);
  const name = cleanName(body.name);
  const codeHash = await sha256(String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const host = await db.prepare('SELECT users.id, users.group_id FROM invites JOIN users ON users.id = invites.user_id WHERE code_hash = ? AND expires_at > ?').bind(codeHash, now).first();
  if (!host) throw new Refusal(404, 'bad_code');
  if (host.id === me?.id) throw new Refusal(400, 'own_code');
  if ((await groupSize(db, host.group_id)) >= MAX_GROUP) throw new Refusal(409, 'group_full');
  // Deleting is what claims the code, so two phones can't both use it.
  const claimed = await db.prepare('DELETE FROM invites WHERE code_hash = ? RETURNING user_id').bind(codeHash).first();
  if (!claimed) throw new Refusal(404, 'bad_code');
  const user = me ?? (await createUser(db, name, now));
  const [, joined] = await db.batch([
    db.prepare('UPDATE users SET group_id = COALESCE(group_id, id) WHERE id = ?').bind(host.id),
    db.prepare('UPDATE users SET name = ?1, group_id = (SELECT group_id FROM users WHERE id = ?2) WHERE id = ?3 AND group_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE id = ?2)').bind(name, host.id, user.id),
    db.prepare('DELETE FROM invites WHERE user_id = ?').bind(user.id),
  ]);
  if (!joined.meta.changes) throw new Refusal(404, 'bad_code');
  return json({ token: user.token });
}

/** Everyone else in my group, in the order they started. */
async function others(db, me) {
  if (!me.group_id) return [];
  const { results } = await db.prepare('SELECT id, name, snapshot, updated_at FROM users WHERE group_id = ? AND id != ? ORDER BY created_at, id').bind(me.group_id, me.id).all();
  return results.map((f) => ({ id: f.id, name: f.name, snapshot: f.snapshot ? JSON.parse(f.snapshot) : null, updatedAt: f.updated_at }));
}

async function friends(request, db) {
  return json({ friends: await others(db, await caller(request, db, true)) });
}

/** For app versions from before groups, which show one friend. */
async function firstFriend(request, db) {
  const [f] = await others(db, await caller(request, db, true));
  return json({ friend: f ?? null });
}

async function save(request, db, now) {
  const me = await caller(request, db, true);
  if (!me.group_id) throw new Refusal(409, 'not_linked');
  const { snapshot } = await readBody(request);
  if (!snapshot || typeof snapshot !== 'object') throw new Refusal(400, 'bad_snapshot');
  await db.prepare('UPDATE users SET snapshot = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(snapshot), now, me.id).run();
  return json({ ok: true });
}

/** Leaves the group and deletes what I shared. A group needs two people, so the last one left is removed too. */
async function leave(request, db) {
  const me = await caller(request, db, true);
  await db.batch([
    db.prepare('DELETE FROM users WHERE id = ?').bind(me.id),
    db.prepare('DELETE FROM users WHERE group_id = ?1 AND (SELECT COUNT(*) FROM users WHERE group_id = ?1) = 1').bind(me.group_id),
    db.prepare('DELETE FROM invites WHERE user_id NOT IN (SELECT id FROM users)'),
  ]);
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const now = Date.now();
    try {
      switch (request.method + ' ' + new URL(request.url).pathname) {
        case 'GET /health': return json({ ok: true });
        case 'POST /invite': return await invite(request, env.DB, now);
        case 'POST /link': return await link(request, env.DB, now);
        case 'DELETE /invite': return await cancelInvite(request, env.DB);
        case 'GET /friends': return await friends(request, env.DB);
        case 'GET /friend': return await firstFriend(request, env.DB);
        case 'PUT /me': return await save(request, env.DB, now);
        case 'DELETE /me': return await leave(request, env.DB);
        default: throw new Refusal(404, 'not_found');
      }
    } catch (e) {
      if (e instanceof Refusal) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};

/**
 * Friend link: stores the latest shared numbers for two linked phones (see README, "Friend link").
 * Each phone has a random key; only its hash is stored. A phone can read only the friend it is linked to.
 */
const DAY = 86_400_000;
const INVITE_TTL = DAY;
const UNLINKED_TTL = 7 * DAY;
const MAX_BODY = 64 * 1024;
const MAX_UNLINKED = 500;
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
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE friend_id IS NULL').first();
  if (n >= MAX_UNLINKED) throw new Refusal(503, 'busy');
  const id = crypto.randomUUID();
  const token = randomToken();
  await db.prepare('INSERT INTO users (id, token_hash, name, created_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(token), name, now).run();
  return { id, token };
}

async function invite(request, db, now) {
  const me = await caller(request, db, false);
  if (me?.friend_id) throw new Refusal(409, 'already_linked');
  const name = cleanName((await readBody(request)).name);
  await db.batch([
    db.prepare('DELETE FROM invites WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM users WHERE friend_id IS NULL AND created_at < ? AND id != ? AND id NOT IN (SELECT user_id FROM invites)').bind(now - UNLINKED_TTL, me?.id ?? ''),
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

async function link(request, db, now) {
  const me = await caller(request, db, false);
  if (me?.friend_id) throw new Refusal(409, 'already_linked');
  const body = await readBody(request);
  const name = cleanName(body.name);
  const codeHash = await sha256(String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const found = await db.prepare('SELECT user_id FROM invites WHERE code_hash = ? AND expires_at > ?').bind(codeHash, now).first();
  if (!found) throw new Refusal(404, 'bad_code');
  if (found.user_id === me?.id) throw new Refusal(400, 'own_code');
  // Deleting is what claims the code, so two phones can't both use it.
  const claimed = await db.prepare('DELETE FROM invites WHERE code_hash = ? RETURNING user_id').bind(codeHash).first();
  if (!claimed) throw new Refusal(404, 'bad_code');
  const user = me ?? (await createUser(db, name, now));
  const [, joined] = await db.batch([
    db.prepare('UPDATE users SET friend_id = ? WHERE id = ? AND friend_id IS NULL').bind(user.id, claimed.user_id),
    db.prepare('UPDATE users SET friend_id = ?1, name = ?2 WHERE id = ?3 AND friend_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND friend_id = ?3)').bind(claimed.user_id, name, user.id),
    db.prepare('DELETE FROM invites WHERE user_id = ?').bind(user.id),
  ]);
  if (!joined.meta.changes) {
    await db.prepare('UPDATE users SET friend_id = NULL WHERE id = ? AND friend_id = ?').bind(claimed.user_id, user.id).run();
    throw new Refusal(409, 'already_linked');
  }
  return json({ token: user.token });
}

async function friend(request, db) {
  const me = await caller(request, db, true);
  if (!me.friend_id) return json({ friend: null });
  const f = await db.prepare('SELECT name, snapshot, updated_at FROM users WHERE id = ?').bind(me.friend_id).first();
  return json({ friend: f && { name: f.name, snapshot: f.snapshot ? JSON.parse(f.snapshot) : null, updatedAt: f.updated_at } });
}

async function save(request, db, now) {
  const me = await caller(request, db, true);
  if (!me.friend_id) throw new Refusal(409, 'not_linked');
  const { snapshot } = await readBody(request);
  if (!snapshot || typeof snapshot !== 'object') throw new Refusal(400, 'bad_snapshot');
  await db.prepare('UPDATE users SET snapshot = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(snapshot), now, me.id).run();
  return json({ ok: true });
}

/** Ends the link and deletes what both phones shared. */
async function unlink(request, db) {
  const me = await caller(request, db, true);
  await db.batch([
    db.prepare('DELETE FROM invites WHERE user_id = ?').bind(me.id),
    db.prepare('DELETE FROM users WHERE id = ?1 OR friend_id = ?1').bind(me.id),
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
        case 'GET /friend': return await friend(request, env.DB);
        case 'PUT /me': return await save(request, env.DB, now);
        case 'DELETE /me': return await unlink(request, env.DB);
        default: throw new Refusal(404, 'not_found');
      }
    } catch (e) {
      if (e instanceof Refusal) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};

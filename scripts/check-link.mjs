/** Runs three pretend phones through the live friend link, then deletes them. */
import assert from 'node:assert/strict';

const API = process.env.LINK_API ?? 'https://lifting-link.pages.dev';
async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), ...(await res.json()) };
}

const preflight = await fetch(`${API}/me`, { method: 'OPTIONS' });
assert.equal(preflight.status, 204);
assert.match(preflight.headers.get('access-control-allow-methods'), /PUT/);

const a = await call('POST', '/invite', null, { name: 'Check A' });
assert.equal(a.status, 200, a.error);
assert.equal(a.cors, '*');
try {
  assert.equal((await call('GET', '/friend', a.token)).friend, null);
  const b = await call('POST', '/link', null, { name: 'Check B', code: a.code });
  assert.equal(b.status, 200, b.error);
  assert.equal((await call('POST', '/link', null, { name: 'Check C', code: a.code })).error, 'bad_code');
  assert.equal((await call('PUT', '/me', b.token, { snapshot: { hello: 1 } })).status, 200);
  const seen = await call('GET', '/friend', a.token);
  assert.equal(seen.friend.name, 'Check B');
  assert.deepEqual(seen.friend.snapshot, { hello: 1 });
  assert.equal((await call('GET', '/friend')).status, 401);
  const more = await call('POST', '/invite', b.token, { name: 'Check B' });
  const c = await call('POST', '/link', null, { name: 'Check C', code: more.code });
  assert.equal(c.status, 200, c.error);
  assert.deepEqual((await call('GET', '/friends', c.token)).friends.map((f) => f.name).sort(), ['Check A', 'Check B']);
  assert.equal((await call('DELETE', '/me', c.token)).status, 200);
} finally {
  assert.equal((await call('DELETE', '/me', a.token)).status, 200);
}
assert.equal((await call('GET', '/friend', a.token)).status, 401);
console.log('Friend link is working.');

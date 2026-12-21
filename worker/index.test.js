import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeD1 } from './d1-fake.js';
import worker from './index.js';

let env;
beforeEach(() => { env = { DB: fakeD1() }; });
afterEach(() => { vi.useRealTimers(); });

async function call(method, path, { token, body } = {}) {
  const res = await worker.fetch(new Request(`https://x${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  return { status: res.status, ...(await res.json()) };
}

async function pair() {
  const a = await call('POST', '/invite', { body: { name: 'Al' } });
  const b = await call('POST', '/link', { body: { name: 'Bo', code: a.code } });
  return { a: a.token, b: b.token, code: a.code };
}

describe('friend link server', () => {
  it('links two phones and shows each only the other', async () => {
    const { a, b } = await pair();
    expect((await call('PUT', '/me', { token: a, body: { snapshot: { who: 'a' } } })).status).toBe(200);
    await call('PUT', '/me', { token: b, body: { snapshot: { who: 'b' } } });
    expect((await call('GET', '/friend', { token: a })).friend).toMatchObject({ name: 'Bo', snapshot: { who: 'b' } });
    expect((await call('GET', '/friend', { token: b })).friend).toMatchObject({ name: 'Al', snapshot: { who: 'a' } });
  });

  it('accepts a code typed with a dash and lower case, only once', async () => {
    const { code } = await call('POST', '/invite', { body: { name: 'Al' } });
    const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
    expect((await call('POST', '/link', { body: { name: 'Bo', code: typed } })).status).toBe(200);
    expect(await call('POST', '/link', { body: { name: 'Cy', code } })).toMatchObject({ status: 404, error: 'bad_code' });
  });

  it('lets only one of two phones claim the same code at once', async () => {
    const { code } = await call('POST', '/invite', { body: { name: 'Al' } });
    const r = await Promise.all(['Bo', 'Cy'].map((name) => call('POST', '/link', { body: { name, code } })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 404]);
  });

  it('expires codes after a day', async () => {
    const { code } = await call('POST', '/invite', { body: { name: 'Al' } });
    vi.useFakeTimers({ now: Date.now() + 86_400_001 });
    expect((await call('POST', '/link', { body: { name: 'Bo', code } })).error).toBe('bad_code');
  });

  it('refuses unknown keys, own codes and a second link', async () => {
    expect((await call('GET', '/friend')).status).toBe(401);
    expect((await call('GET', '/friend', { token: 'nope' })).status).toBe(401);
    const c = await call('POST', '/invite', { body: { name: 'Cy' } });
    expect((await call('POST', '/link', { token: c.token, body: { name: 'Cy', code: c.code } })).error).toBe('own_code');
    const { a } = await pair();
    expect((await call('POST', '/invite', { token: a, body: { name: 'Al' } })).error).toBe('already_linked');
    expect((await call('POST', '/link', { token: a, body: { name: 'Al', code: c.code } })).error).toBe('already_linked');
    // The refused attempt must not use up the code.
    expect((await call('POST', '/link', { body: { name: 'Di', code: c.code } })).status).toBe(200);
  });

  it('stores nothing before linking and deletes both copies on unlink', async () => {
    const lone = await call('POST', '/invite', { body: { name: 'Cy' } });
    expect((await call('PUT', '/me', { token: lone.token, body: { snapshot: {} } })).error).toBe('not_linked');
    const { a, b } = await pair();
    await call('DELETE', '/me', { token: a });
    expect((await call('GET', '/friend', { token: a })).status).toBe(401);
    expect((await call('GET', '/friend', { token: b })).status).toBe(401);
    expect((await call('GET', '/friend', { token: lone.token })).status).toBe(200);
  });

  it('refuses oversized data', async () => {
    const { a } = await pair();
    expect((await call('PUT', '/me', { token: a, body: { snapshot: { x: 'y'.repeat(70_000) } } })).status).toBe(413);
  });
});

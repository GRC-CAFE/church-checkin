import test from 'node:test';
import assert from 'node:assert/strict';
import { login, startServer, withCookie } from './helpers.js';

test('GET /admin without a session redirects to login', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(`${base}/admin`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
});

test('login page is reachable without a session', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(`${base}/admin/login`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /管理員登入/);
});

test('wrong password returns 401', async (t) => {
  const { base } = await startServer(t);
  const { res, cookie } = await login(base, 'admin', 'wrong');
  assert.equal(res.status, 401);
  assert.equal(cookie, '');
});

test('unknown username returns 401', async (t) => {
  const { base } = await startServer(t);
  const { res } = await login(base, 'nobody', 'test-password');
  assert.equal(res.status, 401);
});

test('successful login sets an HttpOnly session cookie and opens the dashboard', async (t) => {
  const { base } = await startServer(t);
  const { res, cookie } = await login(base);

  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin');

  const setCookie = res.headers.getSetCookie()[0];
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Max-Age=43200/);

  const dashboard = await fetch(`${base}/admin`, withCookie(cookie));
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /後台首頁/);
});

test('tampered cookie is rejected', async (t) => {
  const { base } = await startServer(t);
  const { cookie } = await login(base);
  const tampered = `${cookie.slice(0, -1)}x`;

  const res = await fetch(`${base}/admin`, { redirect: 'manual', headers: { cookie: tampered } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
});

test('cookie is Secure only when the request arrives over https', async (t) => {
  const { base } = await startServer(t);

  const plain = await fetch(`${base}/admin/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'admin', password: 'test-password' }),
  });
  assert.doesNotMatch(plain.headers.getSetCookie()[0], /Secure/);

  const secure = await fetch(`${base}/admin/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-proto': 'https',
    },
    body: new URLSearchParams({ username: 'admin', password: 'test-password' }),
  });
  assert.match(secure.headers.getSetCookie()[0], /Secure/);
});

test('logout clears the cookie', async (t) => {
  const { base } = await startServer(t);
  const { cookie } = await login(base);

  const res = await fetch(`${base}/admin/logout`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie },
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
  assert.match(res.headers.getSetCookie()[0], /Max-Age=0/);
});

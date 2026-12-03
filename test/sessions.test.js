import test from 'node:test';
import assert from 'node:assert/strict';
import { login, postForm, startServer, withCookie } from './helpers.js';

async function createSession(base, cookie, data = {}) {
  const res = await postForm(base, '/admin/sessions', cookie, {
    type: 'worship',
    title: '主日崇拜',
    service_date: '2026-12-06',
    ...data,
  });
  const location = res.headers.get('location') ?? '';
  const id = Number(location.split('/').pop());
  return { res, id };
}

test('creating a session generates a six character code', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const { res, id } = await createSession(base, cookie);
  assert.equal(res.status, 303);
  assert.ok(id > 0);

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  assert.equal(session.status, 'draft');
  assert.match(session.code, /^[A-HJ-NP-Z2-9]{6}$/);
});

test('opening a session shows the QR code and public URL', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);
  const { id } = await createSession(base, cookie);

  const open = await postForm(base, `/admin/sessions/${id}/open`, cookie, {});
  assert.equal(open.status, 303);

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  assert.equal(session.status, 'open');

  const html = await (await fetch(`${base}/admin/sessions/${id}`, withCookie(cookie))).text();
  assert.match(html, /<svg/);
  assert.match(html, new RegExp(`/c/${session.code}`));
});

test('opening a second session closes the first', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const first = await createSession(base, cookie, { title: '第一場' });
  const second = await createSession(base, cookie, { title: '第二場' });

  await postForm(base, `/admin/sessions/${first.id}/open`, cookie, {});
  await postForm(base, `/admin/sessions/${second.id}/open`, cookie, {});

  assert.equal(db.prepare('SELECT status FROM sessions WHERE id = ?').get(first.id).status, 'closed');
  assert.equal(db.prepare('SELECT status FROM sessions WHERE id = ?').get(second.id).status, 'open');
});

test('closing a session makes it final', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);
  const { id } = await createSession(base, cookie);

  await postForm(base, `/admin/sessions/${id}/open`, cookie, {});
  const closed = await postForm(base, `/admin/sessions/${id}/close`, cookie, {});
  assert.equal(closed.status, 303);
  assert.equal(db.prepare('SELECT status FROM sessions WHERE id = ?').get(id).status, 'closed');

  const reopen = await postForm(base, `/admin/sessions/${id}/open`, cookie, {});
  assert.equal(reopen.status, 400);
  assert.equal(db.prepare('SELECT status FROM sessions WHERE id = ?').get(id).status, 'closed');
});

test('invalid service date is rejected', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const res = await postForm(base, '/admin/sessions', cookie, {
    type: 'worship',
    service_date: '06/12/2026',
  });

  assert.equal(res.status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

test('unauthenticated session creation is blocked', async (t) => {
  const { base, db } = await startServer(t);

  const res = await fetch(`${base}/admin/sessions`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ type: 'worship', service_date: '2026-12-06' }),
  });

  assert.equal(res.status, 303);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

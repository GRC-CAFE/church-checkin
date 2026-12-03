import test from 'node:test';
import assert from 'node:assert/strict';
import { resetAll } from '../src/ratelimit.js';
import { login, postForm, startServer, withCookie } from './helpers.js';

async function setup(t) {
  resetAll();
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  db.prepare(
    "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '主日崇拜', '2026-12-06', 'open', 'ABC234')",
  ).run();
  const memberId = Number(
    db
      .prepare("INSERT INTO members (name, phone, birthday_mmdd) VALUES ('陳大文', '91234567', '0512')")
      .run().lastInsertRowid,
  );

  return { base, db, cookie, memberId };
}

test('responses carry security headers', async (t) => {
  const { base, cookie } = await setup(t);

  const publicRes = await fetch(`${base}/c/ABC234`);
  assert.equal(publicRes.headers.get('x-frame-options'), 'DENY');
  assert.match(publicRes.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(publicRes.headers.get('x-content-type-options'), 'nosniff');

  const adminRes = await fetch(`${base}/admin`, withCookie(cookie));
  assert.equal(adminRes.headers.get('x-frame-options'), 'DENY');
});

test('verification is rate limited per IP', async (t) => {
  const { base, memberId } = await setup(t);

  let last;
  for (let i = 0; i < 21; i += 1) {
    last = await postForm(base, '/c/ABC234/verify', '', {
      member_id: memberId,
      primary: '4567',
      secondary: '0512',
    });
  }

  assert.equal(last.status, 429);
});

test('admin actions are written to the audit log', async (t) => {
  const { base, db, cookie } = await setup(t);

  await postForm(base, '/admin/members', cookie, { name: '李小明' });

  const actions = db.prepare('SELECT action FROM audit_log ORDER BY id').all().map((r) => r.action);
  assert.ok(actions.includes('admin.login'), 'missing admin.login');
  assert.ok(actions.includes('member.create'), 'missing member.create');
});

test('public-only app exposes check-in routes but no admin surface', async (t) => {
  const { base, db } = await startServer(t, {}, { publicOnly: true });
  db.prepare(
    "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '主日崇拜', '2026-12-06', 'open', 'ABC234')",
  ).run();
  db.prepare("INSERT INTO members (name) VALUES ('陳大文')").run();

  assert.equal((await fetch(`${base}/c/ABC234`)).status, 200);
  assert.equal((await fetch(`${base}/admin`)).status, 404);
  assert.equal((await fetch(`${base}/admin/login`)).status, 404);
  assert.equal((await fetch(`${base}/health`)).status, 404);
});

test('revoking a device invalidates its cookie', async (t) => {
  const { base, db, cookie, memberId } = await setup(t);

  const verified = await postForm(base, '/c/ABC234/verify', '', {
    member_id: memberId,
    primary: '4567',
    secondary: '0512',
  });
  const deviceCookie = verified.headers.getSetCookie()[0].split(';')[0];
  const deviceId = db.prepare('SELECT id FROM devices LIMIT 1').get().id;

  const revoke = await postForm(base, `/admin/devices/${deviceId}/revoke`, cookie, {});
  assert.equal(revoke.status, 303);

  const after = await postForm(base, '/c/ABC234/quick', '', deviceCookie);
  assert.equal(after.status, 403);
  assert.ok(db.prepare('SELECT action FROM audit_log WHERE action = ?').get('device.revoke'));
});

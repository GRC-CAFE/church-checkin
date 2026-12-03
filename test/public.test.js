import test from 'node:test';
import assert from 'node:assert/strict';
import { resetAll } from '../src/ratelimit.js';
import { startServer } from './helpers.js';

function setup(t) {
  resetAll();
  return startServer(t).then(({ base, db }) => {
    db.prepare(
      "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '主日崇拜', '2026-12-06', 'open', 'ABC234')",
    ).run();

    const first = Number(
      db
        .prepare("INSERT INTO members (name, phone, birthday_mmdd) VALUES ('陳大文', '91234567', '0512')")
        .run().lastInsertRowid,
    );
    const second = Number(
      db.prepare("INSERT INTO members (name, phone) VALUES ('李小明', '98765432')").run().lastInsertRowid,
    );
    const noFactors = Number(
      db.prepare("INSERT INTO members (name) VALUES ('王太')").run().lastInsertRowid,
    );

    return { base, db, first, second, noFactors };
  });
}

function post(base, path, data, cookie = '') {
  return fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(data),
  });
}

test('invalid session code shows a generic refusal without names', async (t) => {
  const { base } = await setup(t);

  const res = await fetch(`${base}/c/ZZZZZZ`);
  assert.equal(res.status, 403);
  const html = await res.text();
  assert.match(html, /QR code 無效或已過期/);
  assert.doesNotMatch(html, /陳大文/);
});

test('closed session refuses check-in', async (t) => {
  const { base, db } = await setup(t);
  db.prepare("UPDATE sessions SET status = 'closed' WHERE code = 'ABC234'").run();

  const res = await fetch(`${base}/c/ABC234`);
  assert.equal(res.status, 403);
});

test('valid session lists active members', async (t) => {
  const { base } = await setup(t);

  const res = await fetch(`${base}/c/ABC234`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /陳大文/);
  assert.match(html, /李小明/);
});

test('member without verification factors is told to contact staff', async (t) => {
  const { base, noFactors } = await setup(t);

  const res = await fetch(`${base}/c/ABC234/m/${noFactors}`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /請聯絡幹事/);
});

test('wrong verification factors are rejected and nothing is bound', async (t) => {
  resetAll();
  const { base, db, first } = await setup(t);

  const res = await post(base, '/c/ABC234/verify', {
    member_id: first,
    primary: '0000',
    secondary: '0101',
  });

  assert.equal(res.status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM device_members').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 0);
});

test('correct verification binds the device and records attendance', async (t) => {
  const { base, db, first } = await setup(t);

  const res = await post(base, '/c/ABC234/verify', {
    member_id: first,
    primary: '4567',
    secondary: '0512',
  });

  assert.equal(res.status, 200);
  assert.match(await res.text(), /點名成功/);

  const setCookie = res.headers.getSetCookie()[0];
  assert.match(setCookie, /ck_device=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Max-Age=15552000/);

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM device_members').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 1);
});

test('a bound device checks in with one tap and does not duplicate', async (t) => {
  const { base, db, first } = await setup(t);

  const verified = await post(base, '/c/ABC234/verify', {
    member_id: first,
    primary: '4567',
    secondary: '0512',
  });
  const cookie = verified.headers.getSetCookie()[0].split(';')[0];

  const quick = await post(base, '/c/ABC234/quick', {}, cookie);
  assert.equal(quick.status, 200);
  assert.match(await quick.text(), /已經點名/);

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 1);
});

test('member with only a phone number verifies with the last four digits', async (t) => {
  const { base, second } = await setup(t);

  const res = await post(base, '/c/ABC234/verify', {
    member_id: second,
    primary: '5432',
  });

  assert.equal(res.status, 200);
});

test('five failed attempts lock the member for a while', async (t) => {
  resetAll();
  const { base, first } = await setup(t);

  for (let i = 0; i < 5; i += 1) {
    await post(base, '/c/ABC234/verify', { member_id: first, primary: '0000', secondary: '0000' });
  }

  const locked = await post(base, '/c/ABC234/verify', {
    member_id: first,
    primary: '4567',
    secondary: '0512',
  });
  assert.equal(locked.status, 429);
});

test('quick check-in without a device cookie is refused', async (t) => {
  const { base } = await setup(t);
  const res = await post(base, '/c/ABC234/quick', {});
  assert.equal(res.status, 403);
});

test('check-in for an unbound member is refused', async (t) => {
  const { base, db, first, second } = await setup(t);

  const verified = await post(base, '/c/ABC234/verify', {
    member_id: first,
    primary: '4567',
    secondary: '0512',
  });
  const cookie = verified.headers.getSetCookie()[0].split(';')[0];

  const res = await post(base, '/c/ABC234/checkin', { member_id: second }, cookie);
  assert.equal(res.status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 1);
});

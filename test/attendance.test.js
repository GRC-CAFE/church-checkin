import test from 'node:test';
import assert from 'node:assert/strict';
import { login, postForm, startServer, withCookie } from './helpers.js';

async function setup(t) {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const sessionId = Number(
    db
      .prepare(
        "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '主日崇拜', '2026-12-06', 'open', 'ABC234')",
      )
      .run().lastInsertRowid,
  );

  const first = Number(
    db.prepare("INSERT INTO members (name, phone) VALUES ('陳大文', '91234567')").run().lastInsertRowid,
  );
  const second = Number(
    db.prepare("INSERT INTO members (name, phone) VALUES ('李小明', '98765432')").run().lastInsertRowid,
  );
  const inactive = Number(
    db
      .prepare("INSERT INTO members (name, status) VALUES ('王太', 'inactive')")
      .run().lastInsertRowid,
  );

  return { base, db, cookie, sessionId, first, second, inactive };
}

test('counter mode records a counter check-in', async (t) => {
  const { base, db, cookie, sessionId, first } = await setup(t);

  const res = await postForm(base, `/admin/sessions/${sessionId}/counter`, cookie, {
    member_id: first,
    name: '陳大文',
  });

  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /done=/);

  const row = db.prepare('SELECT * FROM attendance WHERE session_id = ?').get(sessionId);
  assert.equal(row.member_id, first);
  assert.equal(row.method, 'counter');
});

test('counter mode does not duplicate an existing check-in', async (t) => {
  const { base, db, cookie, sessionId, first } = await setup(t);

  await postForm(base, `/admin/sessions/${sessionId}/counter`, cookie, { member_id: first, name: 'A' });
  await postForm(base, `/admin/sessions/${sessionId}/counter`, cookie, { member_id: first, name: 'A' });

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 1);
});

test('attendance page shows count, attendees and absentees', async (t) => {
  const { base, db, cookie, sessionId, first } = await setup(t);

  db.prepare("INSERT INTO attendance (session_id, member_id, method) VALUES (?, ?, 'self')").run(
    sessionId,
    first,
  );

  const html = await (await fetch(`${base}/admin/sessions/${sessionId}/attendance`, withCookie(cookie))).text();

  assert.match(html, /已點名：<strong class="big">1<\/strong>/);
  assert.match(html, /陳大文/);
  assert.match(html, /李小明/);
  assert.doesNotMatch(html, /王太/);
});

test('inactive members are excluded from the absentee list', async (t) => {
  const { base, db, cookie, sessionId, first, second, inactive } = await setup(t);

  db.prepare("INSERT INTO attendance (session_id, member_id) VALUES (?, ?)").run(sessionId, first);
  db.prepare("INSERT INTO attendance (session_id, member_id) VALUES (?, ?)").run(sessionId, second);
  db.prepare("INSERT INTO attendance (session_id, member_id) VALUES (?, ?)").run(sessionId, inactive);

  const html = await (await fetch(`${base}/admin/sessions/${sessionId}/attendance`, withCookie(cookie))).text();
  assert.match(html, /缺席：<strong>0<\/strong>/);
});

test('unauthenticated counter mode is blocked', async (t) => {
  const { base, db, sessionId, first } = await setup(t);

  const res = await fetch(`${base}/admin/sessions/${sessionId}/counter`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ member_id: String(first) }),
  });

  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n, 0);
});

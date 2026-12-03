import test from 'node:test';
import assert from 'node:assert/strict';
import { login, startServer, withCookie } from './helpers.js';

async function setup(t) {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const first = Number(
    db.prepare("INSERT INTO members (name) VALUES ('陳大文')").run().lastInsertRowid,
  );
  const second = Number(
    db.prepare("INSERT INTO members (name) VALUES ('李小明')").run().lastInsertRowid,
  );

  const november = Number(
    db
      .prepare(
        "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '十一月崇拜', '2026-11-01', 'closed', 'NOV111')",
      )
      .run().lastInsertRowid,
  );
  const december = Number(
    db
      .prepare(
        "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('prayer', '十二月祈禱會', '2026-12-06', 'open', 'DEC222')",
      )
      .run().lastInsertRowid,
  );

  db.prepare('INSERT INTO attendance (session_id, member_id) VALUES (?, ?)').run(november, first);
  db.prepare('INSERT INTO attendance (session_id, member_id) VALUES (?, ?)').run(december, first);

  return { base, db, cookie, first, second };
}

test('personal history lists attended and missed sessions', async (t) => {
  const { base, cookie, first, second } = await setup(t);

  const attended = await (await fetch(`${base}/admin/members/${first}/history`, withCookie(cookie))).text();
  assert.match(attended, /出席率 <strong>100%<\/strong>/);
  assert.match(attended, /十一月崇拜/);
  assert.match(attended, /十二月祈禱會/);

  const missed = await (await fetch(`${base}/admin/members/${second}/history`, withCookie(cookie))).text();
  assert.match(missed, /出席率 <strong>0%<\/strong>/);
  assert.match(missed, /缺席/);
});

test('history for an unknown member returns 404', async (t) => {
  const { base, cookie } = await setup(t);
  const res = await fetch(`${base}/admin/members/9999/history`, withCookie(cookie));
  assert.equal(res.status, 404);
});

test('stats page aggregates by month and type', async (t) => {
  const { base, cookie } = await setup(t);

  const html = await (await fetch(`${base}/admin/stats`, withCookie(cookie))).text();
  assert.match(html, /2026-11/);
  assert.match(html, /2026-12/);
  assert.match(html, /主日崇拜/);
  assert.match(html, /祈禱會/);
  assert.match(html, /50%/);
});

test('stats export returns a BOM CSV', async (t) => {
  const { base, cookie } = await setup(t);

  const res = await fetch(`${base}/admin/stats/export.csv`, withCookie(cookie));
  assert.equal(res.status, 200);

  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);

  const text = bytes.subarray(3).toString('utf8');
  assert.match(text, /^month,sessions,checkins,members,rate/);
  assert.match(text, /2026-12,1,1,1,50/);
});

test('unauthenticated stats access is blocked', async (t) => {
  const { base } = await setup(t);
  const res = await fetch(`${base}/admin/stats`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
});

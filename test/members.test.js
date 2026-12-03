import test from 'node:test';
import assert from 'node:assert/strict';
import { login, postForm, startServer, withCookie } from './helpers.js';

test('creating a member stores it and creates its group', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const res = await postForm(base, '/admin/members', cookie, {
    name: '陳大文',
    english_name: 'Tai Man Chan',
    phone: '91234567',
    birthday_mmdd: '0512',
    group: '以馬內利團',
    status: 'active',
  });

  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/members');

  const member = db.prepare('SELECT * FROM members WHERE name = ?').get('陳大文');
  assert.equal(member.birthday_mmdd, '0512');
  assert.equal(member.phone, '91234567');

  const group = db.prepare('SELECT name FROM groups WHERE id = ?').get(member.group_id);
  assert.equal(group.name, '以馬內利團');
});

test('member list shows names and search filters them', async (t) => {
  const { base } = await startServer(t);
  const { cookie } = await login(base);

  await postForm(base, '/admin/members', cookie, { name: '陳大文' });
  await postForm(base, '/admin/members', cookie, { name: '李小明', english_name: 'Ming' });

  const all = await (await fetch(`${base}/admin/members`, withCookie(cookie))).text();
  assert.match(all, /陳大文/);
  assert.match(all, /李小明/);

  const filtered = await (await fetch(`${base}/admin/members?q=Ming`, withCookie(cookie))).text();
  assert.match(filtered, /李小明/);
  assert.doesNotMatch(filtered, /陳大文/);
});

test('missing name is rejected with 400', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const res = await postForm(base, '/admin/members', cookie, { name: '   ' });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /姓名必填/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 0);
});

test('invalid birthday format is rejected', async (t) => {
  const { base } = await startServer(t);
  const { cookie } = await login(base);

  const res = await postForm(base, '/admin/members', cookie, { name: '王太', birthday_mmdd: '12/25' });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /生日必須是 4 位數字/);
});

test('editing a member updates the record', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  await postForm(base, '/admin/members', cookie, { name: '陳大文', phone: '91111111' });
  const { id } = db.prepare('SELECT id FROM members WHERE name = ?').get('陳大文');

  const res = await postForm(base, `/admin/members/${id}`, cookie, {
    name: '陳大文',
    phone: '92222222',
    birthday_mmdd: '0101',
    status: 'active',
  });
  assert.equal(res.status, 303);

  const updated = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
  assert.equal(updated.phone, '92222222');
  assert.equal(updated.birthday_mmdd, '0101');
});

test('deactivating a member sets status to inactive', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  await postForm(base, '/admin/members', cookie, { name: '陳大文' });
  const { id } = db.prepare('SELECT id FROM members WHERE name = ?').get('陳大文');

  const res = await postForm(base, `/admin/members/${id}/deactivate`, cookie, {});
  assert.equal(res.status, 303);
  assert.equal(db.prepare('SELECT status FROM members WHERE id = ?').get(id).status, 'inactive');
});

test('unauthenticated member creation is blocked', async (t) => {
  const { base, db } = await startServer(t);

  const res = await fetch(`${base}/admin/members`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name: 'Hacker' }),
  });

  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 0);
});

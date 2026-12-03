import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/csv.js';
import { login, postForm, startServer, withCookie } from './helpers.js';

test('parseCsv handles BOM, quotes and CRLF', () => {
  const text = '\uFEFFname,note\r\n"陳大文","有, 逗號"\r\n"李小明","引號""測試"\r\n';
  const rows = parseCsv(text);

  assert.equal(rows.length, 3);
  assert.equal(rows[0][0], 'name');
  assert.equal(rows[1][0], '陳大文');
  assert.equal(rows[1][1], '有, 逗號');
  assert.equal(rows[2][1], '引號"測試');
});

test('preview reports inserts, updates and errors', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  db.prepare("INSERT INTO members (name, phone) VALUES ('陳大文', '91234567')").run();

  const csv = [
    'name,phone,birthday_mmdd',
    '陳大文,91234567,0512',
    '李小明,98765432,1231',
    '王太,90000000,13/40',
  ].join('\n');

  const res = await postForm(base, '/admin/members/import/preview', cookie, { csv });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /新增 1/);
  assert.match(html, /更新 1/);
  assert.match(html, /錯誤 1/);
});

test('confirm writes members to the database', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);

  const csv = 'name,phone,birthday_mmdd,group\n陳大文,91234567,0512,以馬內利團\n李小明,98765432,,\n';
  const res = await postForm(base, '/admin/members/import/confirm', cookie, { csv });

  assert.equal(res.status, 200);
  assert.match(await res.text(), /新增 2/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 2);

  const member = db.prepare('SELECT * FROM members WHERE name = ?').get('陳大文');
  assert.equal(member.birthday_mmdd, '0512');
  assert.equal(member.phone, '91234567');
});

test('export returns UTF-8 BOM CSV with a header row', async (t) => {
  const { base, db } = await startServer(t);
  const { cookie } = await login(base);
  db.prepare("INSERT INTO members (name, phone) VALUES ('陳大文', '91234567')").run();

  const res = await fetch(`${base}/admin/members/export.csv`, withCookie(cookie));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);

  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'missing UTF-8 BOM');

  const text = bytes.subarray(3).toString('utf8');
  assert.match(text, /name,english_name,gender,phone,birthday_mmdd,group,status,note/);
  assert.match(text, /陳大文/);
});

test('unauthenticated export is blocked', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(`${base}/admin/members/export.csv`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
});

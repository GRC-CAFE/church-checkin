import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runBackup } from '../src/backup.js';
import { login, startServer, withCookie } from './helpers.js';

test('runBackup creates a readable copy of the database', async (t) => {
  const { db, config } = await startServer(t);
  db.prepare("INSERT INTO members (name) VALUES ('陳大文')").run();

  const result = runBackup(db, config.backupDir, new Date('2026-12-03T10:00:00Z'));
  assert.equal(result.created, true);
  assert.equal(result.file, 'church-20261203.db');

  const copy = new DatabaseSync(path.join(config.backupDir, result.file));
  try {
    assert.equal(copy.prepare('SELECT name FROM members').get().name, '陳大文');
  } finally {
    copy.close();
  }
});

test('a second backup on the same day is skipped', async (t) => {
  const { db, config } = await startServer(t);
  const date = new Date('2026-12-03T10:00:00Z');

  const first = runBackup(db, config.backupDir, date);
  const second = runBackup(db, config.backupDir, date);

  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(fs.readdirSync(config.backupDir).filter((f) => f.endsWith('.db')).length, 1);
});

test('backups older than 30 days are pruned', async (t) => {
  const { db, config } = await startServer(t);
  fs.mkdirSync(config.backupDir, { recursive: true });

  const oldFile = path.join(config.backupDir, 'church-20200101.db');
  fs.writeFileSync(oldFile, 'old');
  const oldTime = new Date('2020-01-01T00:00:00Z');
  fs.utimesSync(oldFile, oldTime, oldTime);

  runBackup(db, config.backupDir, new Date('2026-12-03T10:00:00Z'));
  assert.equal(fs.existsSync(oldFile), false);
});

test('admin can download the latest backup', async (t) => {
  const { base, db, config } = await startServer(t);
  const { cookie } = await login(base);

  runBackup(db, config.backupDir, new Date('2026-12-03T10:00:00Z'));

  const res = await fetch(`${base}/admin/backup`, withCookie(cookie));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /church-20261203\.db/);

  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(bytes.subarray(0, 15).toString('utf8'), 'SQLite format 3');
});

test('backup download requires admin login', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(`${base}/admin/backup`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/admin/login');
});

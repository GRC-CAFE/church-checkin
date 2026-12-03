import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'church-http-'));
  const dbPath = path.join(dir, 'test.db');
  const db = openDb(dbPath);
  const config = {
    dbPath,
    backupDir: path.join(dir, 'backups'),
    port: 0,
    adminUsername: 'admin',
    adminPassword: 'test-password',
    adminSecret: 'test-secret',
    secureCookies: false,
  };
  const server = createApp({ db, config });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return { base: `http://127.0.0.1:${port}`, db, dir };
}

test('GET /health returns 200 and reports a healthy database', async (t) => {
  const { base } = await startServer(t);

  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);

  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.db, 'ok');
  assert.equal(body.activeSession, null);
  assert.equal(body.lastBackup, null);
  assert.ok(body.disk.freeBytes > 0);
});

test('GET /health reflects an open session', async (t) => {
  const { base, db } = await startServer(t);

  db.prepare(
    "INSERT INTO sessions (type, title, service_date, status, code) VALUES ('worship', '主日崇拜', '2026-12-06', 'open', 'ABC234')",
  ).run();

  const body = await (await fetch(`${base}/health`)).json();
  assert.equal(body.activeSession.code, 'ABC234');
  assert.equal(body.activeSession.title, '主日崇拜');
});

test('unknown route returns 404 JSON', async (t) => {
  const { base } = await startServer(t);

  const res = await fetch(`${base}/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});

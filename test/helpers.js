import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

export function baseConfig(dir, overrides = {}) {
  return {
    nodeEnv: 'test',
    port: 0,
    dbPath: path.join(dir, 'test.db'),
    backupDir: path.join(dir, 'backups'),
    publicBaseUrl: 'http://localhost',
    adminUsername: 'admin',
    adminPassword: 'test-password',
    adminSecret: 'test-secret',
    secureCookies: false,
    ...overrides,
  };
}

export async function startServer(t, overrides = {}, appOptions = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'church-test-'));
  const config = baseConfig(dir, overrides);
  const db = openDb(config.dbPath);
  const server = createApp({ db, config, ...appOptions });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return { base: `http://127.0.0.1:${port}`, db, config, dir, server };
}

export async function login(base, username = 'admin', password = 'test-password') {
  const res = await fetch(`${base}/admin/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }),
  });
  const cookie = res.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  return { res, cookie };
}

export function withCookie(cookie) {
  return { headers: { cookie } };
}

export function postForm(base, path, cookie, data) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie,
    },
    body: new URLSearchParams(data),
  });
}

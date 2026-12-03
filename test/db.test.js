import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, TABLES } from '../src/db.js';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'church-db-'));
  return { dir, file: path.join(dir, 'test.db') };
}

test('schema creates every table', () => {
  const { dir, file } = tempDbPath();
  const db = openDb(file);
  try {
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => r.name);
    for (const table of TABLES) {
      assert.ok(names.includes(table), `missing table: ${table}`);
    }
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migrate is idempotent on an existing database', () => {
  const { dir, file } = tempDbPath();
  const first = openDb(file);
  first.prepare("INSERT INTO groups (name) VALUES ('測試組')").run();
  first.close();

  const second = openDb(file);
  try {
    const row = second.prepare('SELECT name FROM groups').get();
    assert.equal(row.name, '測試組');
  } finally {
    second.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('foreign keys are enforced', () => {
  const { dir, file } = tempDbPath();
  const db = openDb(file);
  try {
    assert.throws(() =>
      db
        .prepare('INSERT INTO attendance (session_id, member_id) VALUES (?, ?)')
        .run(999, 999),
    );
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

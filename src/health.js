import fs from 'node:fs';
import path from 'node:path';

export function healthSnapshot(db, config) {
  const dbStatus = checkDb(db);
  return {
    ok: dbStatus === 'ok',
    db: dbStatus,
    disk: diskSpace(path.dirname(config.dbPath)),
    lastBackup: latestBackup(config.backupDir),
    activeSession: activeSession(db),
    time: new Date().toISOString(),
  };
}

function checkDb(db) {
  try {
    const row = db.prepare('PRAGMA quick_check').get();
    return row?.quick_check === 'ok' ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

function diskSpace(dir) {
  try {
    const s = fs.statfsSync(dir);
    return {
      freeBytes: Number(s.bavail) * Number(s.bsize),
      totalBytes: Number(s.blocks) * Number(s.bsize),
    };
  } catch {
    return null;
  }
}

function latestBackup(backupDir) {
  try {
    const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db'));
    if (files.length === 0) return null;
    let newest = null;
    for (const f of files) {
      const stat = fs.statSync(path.join(backupDir, f));
      if (!newest || stat.mtimeMs > newest.mtimeMs) {
        newest = { file: f, mtimeMs: stat.mtimeMs };
      }
    }
    return { file: newest.file, at: new Date(newest.mtimeMs).toISOString() };
  } catch {
    return null;
  }
}

function activeSession(db) {
  try {
    const row = db
      .prepare(
        "SELECT id, type, title, service_date, code FROM sessions WHERE status = 'open' LIMIT 1",
      )
      .get();
    return row ?? null;
  } catch {
    return null;
  }
}

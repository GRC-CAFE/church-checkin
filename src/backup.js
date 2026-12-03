import fs from 'node:fs';
import path from 'node:path';

const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function runBackup(db, backupDir, now = new Date()) {
  fs.mkdirSync(backupDir, { recursive: true });

  const name = `church-${formatDate(now)}.db`;
  const target = path.join(backupDir, name);
  if (fs.existsSync(target)) return { file: name, created: false };

  const quoted = target.replaceAll("'", "''");
  db.exec(`VACUUM INTO '${quoted}'`);
  prune(backupDir, now);

  return { file: name, created: true };
}

export function latestBackupFile(backupDir) {
  let files;
  try {
    files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db'));
  } catch {
    return null;
  }
  if (files.length === 0) return null;

  let newest = null;
  for (const file of files) {
    const fullPath = path.join(backupDir, file);
    const stat = fs.statSync(fullPath);
    if (!newest || stat.mtimeMs > newest.mtimeMs) {
      newest = { name: file, path: fullPath, mtimeMs: stat.mtimeMs };
    }
  }
  return newest;
}

export function startBackupScheduler(db, config, intervalMs = 60 * 60 * 1000) {
  const tick = () => {
    try {
      const result = runBackup(db, config.backupDir);
      if (result.created) console.log(`[backup] created ${result.file}`);
    } catch (err) {
      console.error('[backup] failed:', err);
    }
  };

  tick();
  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function prune(backupDir, now) {
  const cutoff = now.getTime() - KEEP_DAYS * DAY_MS;
  for (const file of fs.readdirSync(backupDir)) {
    if (!file.endsWith('.db')) continue;
    const fullPath = path.join(backupDir, file);
    try {
      if (fs.statSync(fullPath).mtimeMs < cutoff) fs.unlinkSync(fullPath);
    } catch {
      // ignore individual failures
    }
  }
}

function formatDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

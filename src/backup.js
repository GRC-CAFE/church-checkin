export function runBackup() {
  return { file: null, created: false, skipped: true };
}

export function latestBackupFile() {
  return null;
}

export function startBackupScheduler(_db, _config, intervalMs = 60 * 60 * 1000) {
  const timer = setInterval(() => {
    // 云端数据库无需本地 VACUUM INTO 备份
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

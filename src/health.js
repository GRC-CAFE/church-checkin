export async function healthSnapshot(db, _config) {
  const dbStatus = await checkDb(db);
  return {
    ok: dbStatus === 'ok',
    db: dbStatus,
    disk: null,
    lastBackup: null,
    activeSession: await activeSession(db),
    time: new Date().toISOString(),
  };
}

async function checkDb(db) {
  try {
    await db.execute('SELECT 1');
    return 'ok';
  } catch {
    return 'error';
  }
}

async function activeSession(db) {
  try {
    const res = await db.execute(
      "SELECT id, type, title, service_date, code FROM sessions WHERE status = 'open' LIMIT 1",
    );
    return res.rows?.[0] ?? null;
  } catch {
    return null;
  }
}

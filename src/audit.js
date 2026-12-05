export async function audit(db, actorType, actorId, action, detail = null) {
  await db.execute({
    sql: 'INSERT INTO audit_log (actor_type, actor_id, action, detail_json) VALUES (?, ?, ?, ?)',
    args: [actorType, actorId ?? null, action, detail ? JSON.stringify(detail) : null],
  });
}

export async function recentAudit(db, limit = 100) {
  const res = await db.execute({
    sql: 'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?',
    args: [limit],
  });
  return res.rows ?? [];
}

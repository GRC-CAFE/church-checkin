export function audit(db, actorType, actorId, action, detail = null) {
  db.prepare(
    'INSERT INTO audit_log (actor_type, actor_id, action, detail_json) VALUES (?, ?, ?, ?)',
  ).run(actorType, actorId ?? null, action, detail ? JSON.stringify(detail) : null);
}

export function recentAudit(db, limit = 100) {
  return db
    .prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(limit);
}

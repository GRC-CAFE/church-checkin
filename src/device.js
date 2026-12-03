import crypto from 'node:crypto';
import { parseCookies } from './http.js';

const COOKIE_NAME = 'ck_device';
const TTL_SECONDS = 180 * 24 * 60 * 60;

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function readDevice(req, db) {
  const raw = parseCookies(req)[COOKIE_NAME];
  if (!raw) return null;

  const separator = raw.indexOf('.');
  if (separator === -1) return null;

  const id = Number(raw.slice(0, separator));
  const token = raw.slice(separator + 1);
  if (!Number.isFinite(id) || !token) return null;

  const device = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  if (!device || device.revoked_at) return null;
  if (device.token_hash !== hashToken(token)) return null;

  db.prepare("UPDATE devices SET last_seen_at = datetime('now') WHERE id = ?").run(id);
  return device;
}

export function ensureDevice(req, res, db, secure) {
  const existing = readDevice(req, db);
  if (existing) return existing;

  const token = crypto.randomBytes(24).toString('base64url');
  const result = db.prepare('INSERT INTO devices (token_hash) VALUES (?)').run(hashToken(token));
  const id = Number(result.lastInsertRowid);

  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(`${id}.${token}`)}`,
    `Max-Age=${TTL_SECONDS}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');

  const existingHeaders = res.getHeader('set-cookie');
  const list = existingHeaders ? (Array.isArray(existingHeaders) ? existingHeaders : [existingHeaders]) : [];
  list.push(parts.join('; '));
  res.setHeader('set-cookie', list);

  return db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
}

export function isBound(db, deviceId, memberId) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM device_members WHERE device_id = ? AND member_id = ?')
      .get(deviceId, memberId),
  );
}

export function bindMember(db, deviceId, memberId) {
  db.prepare('INSERT OR IGNORE INTO device_members (device_id, member_id) VALUES (?, ?)').run(
    deviceId,
    memberId,
  );
}

export function boundMembers(db, deviceId) {
  return db
    .prepare(
      `SELECT m.id, m.name FROM device_members dm
       JOIN members m ON m.id = dm.member_id
       WHERE dm.device_id = ? AND m.status = 'active'
       ORDER BY dm.verified_at`,
    )
    .all(deviceId);
}

export const DEVICE_COOKIE = COOKIE_NAME;

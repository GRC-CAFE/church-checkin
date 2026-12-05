import crypto from 'node:crypto';
import { parseCookies } from '../http.js';

const COOKIE_NAME = 'ck_device';
const TTL_SECONDS = 180 * 24 * 60 * 60;

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function readDevice(req, db) {
  const raw = parseCookies(req)[COOKIE_NAME];
  if (!raw) return null;

  const separator = raw.indexOf('.');
  if (separator === -1) return null;

  const id = Number(raw.slice(0, separator));
  const token = raw.slice(separator + 1);
  if (!Number.isFinite(id) || !token) return null;

  const res = await db.execute({
    sql: 'SELECT * FROM devices WHERE id = ?',
    args: [id],
  });
  const device = res.rows?.[0] ?? null;
  if (!device || device.revoked_at) return null;
  if (device.token_hash !== hashToken(token)) return null;

  await db.execute({
    sql: "UPDATE devices SET last_seen_at = datetime('now') WHERE id = ?",
    args: [id],
  });
  return device;
}

export async function ensureDevice(req, res, db, secure) {
  const existing = await readDevice(req, db);
  if (existing) return existing;

  const token = crypto.randomBytes(24).toString('base64url');
  const result = await db.execute({
    sql: 'INSERT INTO devices (token_hash) VALUES (?)',
    args: [hashToken(token)],
  });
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

  const createdRes = await db.execute({
    sql: 'SELECT * FROM devices WHERE id = ?',
    args: [id],
  });
  return createdRes.rows?.[0] ?? null;
}

export async function isBound(db, deviceId, memberId) {
  const res = await db.execute({
    sql: 'SELECT 1 FROM device_members WHERE device_id = ? AND member_id = ?',
    args: [deviceId, memberId],
  });
  return Boolean(res.rows && res.rows.length > 0);
}

export async function bindMember(db, deviceId, memberId) {
  await db.execute({
    sql: 'INSERT OR IGNORE INTO device_members (device_id, member_id) VALUES (?, ?)',
    args: [deviceId, memberId],
  });
}

export async function boundMembers(db, deviceId) {
  const res = await db.execute({
    sql: `SELECT m.id, m.name FROM device_members dm
          JOIN members m ON m.id = dm.member_id
          WHERE dm.device_id = ? AND m.status = 'active'
          ORDER BY dm.verified_at`,
    args: [deviceId],
  });
  return res.rows ?? [];
}

export const DEVICE_COOKIE = COOKIE_NAME;

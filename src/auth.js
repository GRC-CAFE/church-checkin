import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COOKIE_NAME = 'ck_admin';
const TTL_MS = 12 * 60 * 60 * 1000;

export function loadSecret(config) {
  if (config.adminSecret) return config.adminSecret;

  const file = path.join(path.dirname(config.dbPath), 'secret.key');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    // generate below
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function ensureAdmin(db, config) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n;
  if (Number(count) > 0) return null;

  const username = config.adminUsername || 'admin';
  let password = config.adminPassword;
  let generated = false;

  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    generated = true;
  }

  db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(
    username,
    hashPassword(password),
  );

  if (generated) {
    console.log('─── 首次啟動：已建立管理員帳號 ───');
    console.log(`    帳號：${username}`);
    console.log(`    密碼：${password}`);
    console.log('    請立即登入並記錄，此密碼只會顯示一次。');
    console.log('──────────────────────────────');
  }

  return { username, password, generated };
}

export function signAdminCookie(adminId, secret, now = Date.now()) {
  const expires = now + TTL_MS;
  const payload = `${adminId}.${expires}`;
  const signature = hmac(payload, secret);
  return `${payload}.${signature}`;
}

export function verifyAdminCookie(value, secret, now = Date.now()) {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;

  const [id, expires, signature] = parts;
  const payload = `${id}.${expires}`;
  const expected = hmac(payload, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(expires) < now) return null;

  const adminId = Number(id);
  return Number.isFinite(adminId) ? adminId : null;
}

export function currentAdmin(req, db, secret) {
  const cookies = parseCookieHeader(req.headers.cookie);
  const adminId = verifyAdminCookie(cookies[COOKIE_NAME], secret);
  if (!adminId) return null;
  return db.prepare('SELECT id, username FROM admins WHERE id = ?').get(adminId) ?? null;
}

export function setAdminCookie(res, adminId, secret, secure) {
  const value = signAdminCookie(adminId, secret);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    `Max-Age=${Math.floor(TTL_MS / 1000)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

export function clearAdminCookie(res) {
  appendSetCookie(res, `${COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`);
}

function appendSetCookie(res, value) {
  const existing = res.getHeader('set-cookie');
  const list = existing ? (Array.isArray(existing) ? existing : [existing]) : [];
  list.push(value);
  res.setHeader('set-cookie', list);
}

function hmac(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function parseCookieHeader(header) {
  if (!header) return {};
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export const ADMIN_COOKIE_NAME = COOKIE_NAME;

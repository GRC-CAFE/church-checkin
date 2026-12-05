import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COOKIE_NAME = 'ck_admin';
const TTL_MS = 12 * 60 * 60 * 1000;
let memorySecret = null;

export function loadSecret(config) {
  if (process.env.ADMIN_SECRET) return process.env.ADMIN_SECRET;
  if (config?.adminSecret) return config.adminSecret;
  if (memorySecret) return memorySecret;

  const baseDir = config?.dbPath ? path.dirname(config.dbPath) : '/tmp';
  const file = path.join(baseDir, 'secret.key');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    // generate below
  }

  const secret = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, secret, { mode: 0o600 });
  } catch {
    // 云端不可写时回退到内存
  }
  memorySecret = secret;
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

export async function ensureAdmin(db, config) {
  const res = await db.execute('SELECT COUNT(*) AS n FROM admins');
  const count = Number(res.rows?.[0]?.n ?? 0);
  if (count > 0) return null;

  const username = process.env.ADMIN_USERNAME || config?.adminUsername || 'admin';
  let password = process.env.ADMIN_PASSWORD || config?.adminPassword;
  let generated = false;

  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    generated = true;
  }

  await db.execute({
    sql: 'INSERT INTO admins (username, password_hash) VALUES (?, ?)',
    args: [username, hashPassword(password)],
  });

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

export async function currentAdmin(req, db, secret) {
  const cookies = parseCookieHeader(req.headers.cookie);
  const adminId = verifyAdminCookie(cookies[COOKIE_NAME], secret);
  if (!adminId) return null;

  const res = await db.execute({
    sql: 'SELECT id, username FROM admins WHERE id = ?',
    args: [adminId],
  });
  return res.rows?.[0] ?? null;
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

import process from 'node:process';
import { hashPassword } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const username = process.argv[2] || 'admin';
const password = process.env.ADMIN_PASSWORD || process.argv[3];

if (!password) {
  console.error('缺少密碼（ADMIN_PASSWORD 或第二個參數）');
  process.exit(1);
}

const config = loadConfig();
const db = openDb(config.dbPath);
const hash = hashPassword(password);

const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
if (existing) {
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, existing.id);
} else {
  db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(username, hash);
}

db.close();
console.log(`管理員已設定：${username}`);

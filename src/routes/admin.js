import fs from 'node:fs';
import { audit } from '../audit.js';
import { latestBackupFile } from '../backup.js';
import {
  clearAdminCookie,
  currentAdmin,
  setAdminCookie,
  verifyPassword,
} from '../auth.js';
import { isSecureRequest, readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerAdminRoutes(router, ctx) {
  const { db, config, secret } = ctx;

  router.get('/admin/login', (req, res) => {
    if (currentAdmin(req, db, secret)) return redirect(res, '/admin');
    sendHtml(res, 200, loginPage());
  });

  router.post('/admin/login', async (req, res) => {
    const form = await readForm(req);
    const username = String(form.username ?? '').trim();
    const password = String(form.password ?? '');

    const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(username);
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return sendHtml(res, 401, loginPage('帳號或密碼不正確'));
    }

    db.prepare("UPDATE admins SET last_login_at = datetime('now') WHERE id = ?").run(admin.id);
    audit(db, 'admin', admin.id, 'admin.login', { username: admin.username });
    setAdminCookie(res, admin.id, secret, isSecureRequest(req) || config.secureCookies);
    redirect(res, '/admin');
  });

  router.post('/admin/logout', (req, res) => {
    clearAdminCookie(res);
    redirect(res, '/admin/login');
  });

  router.get('/admin/backup', (req, res) => {
    const file = latestBackupFile(config.backupDir);
    if (!file) {
      return sendHtml(
        res,
        404,
        layout({ title: '備份', body: '<h1>暫時未有備份</h1><p><a class="button" href="/admin">返回</a></p>', nav: adminNav() }),
      );
    }

    audit(db, 'admin', req.admin?.id ?? null, 'backup.download', { file: file.name });

    const data = fs.readFileSync(file.path);
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${file.name}"`,
      'content-length': data.length,
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  });

  router.get('/admin', (req, res) => {
    const members = db.prepare("SELECT COUNT(*) AS n FROM members WHERE status = 'active'").get().n;
    const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
    const open = db
      .prepare("SELECT id, title, type, service_date, code FROM sessions WHERE status = 'open' LIMIT 1")
      .get();

    const body = `
<h1>後台首頁</h1>
<div class="notice">
  在籍會員：<strong>${Number(members)}</strong>　|　聚會場次：<strong>${Number(sessions)}</strong>
</div>
${
  open
    ? `<p>進行中：<strong>${escapeHtml(open.title || open.type)}</strong>（${escapeHtml(open.service_date)}）</p>`
    : '<p class="muted">目前沒有開放的聚會。</p>'
}
<p><a class="button" href="/admin/members">管理會員</a></p>
<p><a class="button" href="/admin/sessions">聚會與點名</a></p>
<p><a class="button secondary" href="/admin/backup">下載資料庫備份</a></p>
`;
    sendHtml(res, 200, layout({ title: '後台', body, nav: adminNav() }));
  });
}

function loginPage(error = '') {
  const body = `
<h1>管理員登入</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="/admin/login">
  <label for="username">帳號</label>
  <input id="username" name="username" autocomplete="username" required>
  <label for="password">密碼</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">登入</button>
</form>
`;
  return layout({ title: '登入', body });
}

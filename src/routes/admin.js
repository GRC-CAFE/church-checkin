import fs from 'node:fs';
import { audit } from '../audit.js';
import { latestBackupFile } from '../backup.js';
import {
  clearAdminCookie,
  currentAdmin,
  setAdminCookie,
  verifyPassword,
} from '../auth.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { isSecureRequest, readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerAdminRoutes(router, ctx) {
  const { db, config, secret } = ctx;

  router.get('/admin/login', async (req, res, { lang = DEFAULT_LANG } = {}) => {
    if (await currentAdmin(req, db, secret)) return redirect(res, '/admin');
    sendHtml(res, 200, loginPage('', lang));
  });

  router.post('/admin/login', async (req, res, { lang = DEFAULT_LANG } = {}) => {
    const form = await readForm(req);
    const username = String(form.username ?? '').trim();
    const password = String(form.password ?? '');

    const adminRes = await db.execute({
      sql: 'SELECT * FROM admins WHERE username = ?',
      args: [username],
    });
    const admin = adminRes.rows?.[0] ?? null;
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return sendHtml(res, 401, loginPage(t(lang, 'invalidCredentials'), lang));
    }

    await db.execute({
      sql: "UPDATE admins SET last_login_at = datetime('now') WHERE id = ?",
      args: [admin.id],
    });
    await audit(db, 'admin', admin.id, 'admin.login', { username: admin.username });
    setAdminCookie(res, admin.id, secret, isSecureRequest(req) || config.secureCookies);
    redirect(res, '/admin');
  });

  router.post('/admin/logout', (req, res) => {
    clearAdminCookie(res);
    redirect(res, '/admin/login');
  });

  router.get('/admin/backup', async (req, res, { lang = DEFAULT_LANG } = {}) => {
    const file = latestBackupFile(config.backupDir);
    if (!file) {
      const title = lang === 'en' ? 'Backup' : '备份';
      const heading = lang === 'en' ? 'No backups available yet.' : '暂无备份。';
      const body = `<h1>${escapeHtml(heading)}</h1><p><a class="button" href="/admin">${escapeHtml(t(lang, 'back'))}</a></p>`;
      return sendHtml(res, 404, layout({ title, body, nav: adminNav(lang), lang }));
    }

    await audit(db, 'admin', req.admin?.id ?? null, 'backup.download', { file: file.name });

    const data = fs.readFileSync(file.path);
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${file.name}"`,
      'content-length': data.length,
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  });

  router.get('/admin', async (req, res, { lang = DEFAULT_LANG } = {}) => {
    const [membersRes, sessionsRes, openRes] = await Promise.all([
      db.execute("SELECT COUNT(*) AS n FROM members WHERE status = 'active'"),
      db.execute('SELECT COUNT(*) AS n FROM sessions'),
      db.execute("SELECT id, title, type, service_date, code FROM sessions WHERE status = 'open' LIMIT 1"),
    ]);

    const members = Number(membersRes.rows?.[0]?.n ?? 0);
    const sessions = Number(sessionsRes.rows?.[0]?.n ?? 0);
    const open = openRes.rows?.[0] ?? null;

    const isEn = lang === 'en';
    const pageTitle = isEn ? 'Admin Dashboard' : '后台首页';
    const statsLine = isEn
      ? `Active Members: <strong>${members}</strong> | Sessions: <strong>${sessions}</strong>`
      : `在籍会员：<strong>${members}</strong> | 聚会场次：<strong>${sessions}</strong>`;
    const activeLabel = isEn ? 'In progress' : '进行中';
    const noOpenText = isEn ? 'No open session right now.' : '目前没有开放的聚会。';
    const manageMembersText = isEn ? 'Manage Members' : '管理会员';
    const manageSessionsText = isEn ? 'Sessions & Check-in' : '聚会与点名';
    const downloadBackupText = isEn ? 'Download DB Backup' : '下载数据库备份';

    const body = `
<h1>${escapeHtml(pageTitle)}</h1>
<div class="notice">
  ${statsLine}
</div>
${
  open
    ? `<p>${escapeHtml(activeLabel)}：<strong>${escapeHtml(open.title || open.type)}</strong>（${escapeHtml(open.service_date)}）</p>`
    : `<p class="muted">${escapeHtml(noOpenText)}</p>`
}
<p><a class="button" href="/admin/members">${escapeHtml(manageMembersText)}</a></p>
<p><a class="button" href="/admin/sessions">${escapeHtml(manageSessionsText)}</a></p>
<p><a class="button secondary" href="/admin/backup">${escapeHtml(downloadBackupText)}</a></p>
`;
    sendHtml(res, 200, layout({ title: isEn ? 'Admin' : '后台', body, nav: adminNav(lang), lang }));
  });
}

function loginPage(error = '', lang = DEFAULT_LANG) {
  const body = `
<h1>${escapeHtml(t(lang, 'loginTitle'))}</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="/admin/login">
  <label for="username">${escapeHtml(t(lang, 'username'))}</label>
  <input id="username" name="username" autocomplete="username" required>
  <label for="password">${escapeHtml(t(lang, 'password'))}</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">${escapeHtml(t(lang, 'login'))}</button>
</form>
`;
  return layout({ title: t(lang, 'login'), body, lang });
}

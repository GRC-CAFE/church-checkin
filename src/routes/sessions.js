import crypto from 'node:crypto';
import { audit } from '../audit.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { readForm, redirect, sendHtml } from '../http.js';
import { qrSvg } from '../qr.js';
import { adminNav, escapeHtml, layout } from '../views.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TYPE_KEYS = {
  worship: 'sessionTypeWorship',
  prayer: 'sessionTypePrayer',
  bible_study: 'sessionTypeBibleStudy',
  other: 'sessionTypeOther',
};
const TYPE_VALUES = Object.keys(TYPE_KEYS);

export function registerSessionRoutes(router, ctx) {
  const { db, config } = ctx;

  router.get('/admin/sessions', async (req, res, { lang = DEFAULT_LANG }) => {
    const listRes = await db.execute('SELECT * FROM sessions ORDER BY service_date DESC, id DESC LIMIT 100');
    const rows = listRes.rows ?? [];

    const body = `
<h1>${escapeHtml(t(lang, 'sessionsTitle'))}</h1>
${
  rows.length === 0
    ? `<p class="notice">${escapeHtml(t(lang, 'noSessionsNotice'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'date'))}</th><th>${escapeHtml(t(lang, 'sessionCol'))}</th><th>${escapeHtml(t(lang, 'status'))}</th><th>${escapeHtml(t(lang, 'codeCol'))}</th><th></th></tr></thead>
<tbody>
${rows
  .map(
    (s) => `<tr>
  <td>${escapeHtml(s.service_date)}</td>
  <td>${escapeHtml(s.title || typeLabel(s.type, lang))}</td>
  <td>${statusBadge(s.status, lang)}</td>
  <td>${escapeHtml(s.code ?? '')}</td>
  <td><a href="/admin/sessions/${s.id}">${escapeHtml(t(lang, 'openAction'))}</a></td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<h2>${escapeHtml(t(lang, 'createSessionTitle'))}</h2>
<form method="post" action="/admin/sessions">
  <label for="type">${escapeHtml(t(lang, 'sessionTypeLabel'))}</label>
  <select id="type" name="type">
    ${TYPE_VALUES.map((val) => `<option value="${val}">${escapeHtml(typeLabel(val, lang))}</option>`).join('')}
  </select>
  <label for="title">${escapeHtml(t(lang, 'sessionTitleLabel'))}</label>
  <input id="title" name="title" placeholder="${escapeHtml(t(lang, 'sessionTitlePlaceholder'))}">
  <label for="service_date">${escapeHtml(t(lang, 'serviceDateLabel'))}</label>
  <input id="service_date" name="service_date" type="date" required value="${today()}">
  <button type="submit">${escapeHtml(t(lang, 'createSessionBtn'))}</button>
</form>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'sessionPageTitle'), body, nav: adminNav(lang), lang }));
  });

  router.post('/admin/sessions', async (req, res, { lang = DEFAULT_LANG }) => {
    const form = await readForm(req);
    const type = TYPE_VALUES.includes(form.type) ? form.type : 'worship';
    const title = String(form.title ?? '').trim() || null;
    const serviceDate = String(form.service_date ?? '').trim();

    if (!isValidDate(serviceDate)) {
      return sendHtml(
        res,
        400,
        layout({
          title: t(lang, 'sessionPageTitle'),
          body: `<h1>${escapeHtml(t(lang, 'invalidDateTitle'))}</h1><p><a class="button" href="/admin/sessions">${escapeHtml(t(lang, 'back'))}</a></p>`,
          nav: adminNav(lang),
          lang,
        }),
      );
    }

    const code = await generateCode(db);
    const result = await db.execute({
      sql: `INSERT INTO sessions (type, title, service_date, status, code)
            VALUES (?, ?, ?, 'draft', ?)`,
      args: [type, title, serviceDate, code],
    });
    const sessionId = Number(result.lastInsertRowid);

    await audit(db, 'admin', req.admin?.id ?? null, 'session.create', { id: sessionId, code });
    redirect(res, `/admin/sessions/${sessionId}`);
  });

  router.get('/admin/sessions/:id', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const sessionRes = await db.execute({
      sql: 'SELECT * FROM sessions WHERE id = ?',
      args: [Number(params.id)],
    });
    const session = sessionRes.rows?.[0] ?? null;
    if (!session) {
      return sendHtml(
        res,
        404,
        layout({
          title: t(lang, 'notFound'),
          body: `<h1>${escapeHtml(t(lang, 'sessionNotFound'))}</h1>`,
          nav: adminNav(lang),
          lang,
        }),
      );
    }

    const base = publicBaseUrl(req, config);
    const checkinUrl = session.code ? `${base}/c/${session.code}` : '';
    const attendedRes = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM attendance WHERE session_id = ?',
      args: [session.id],
    });
    const attended = Number(attendedRes.rows?.[0]?.n ?? 0);

    const sep = lang === 'en' ? ' | ' : ' | ';
    const colon = lang === 'en' ? ': ' : '：';

    const body = `
<h1>${escapeHtml(session.title || typeLabel(session.type, lang))}</h1>
<div class="notice">
  ${escapeHtml(t(lang, 'date'))}${colon}<strong>${escapeHtml(session.service_date)}</strong>${sep}${escapeHtml(t(lang, 'status'))}${colon}${statusBadge(session.status, lang)}
  ${session.code ? `${sep}${escapeHtml(t(lang, 'codeCol'))}${colon}<strong>${escapeHtml(session.code)}</strong>` : ''}
  ${session.status === 'open' ? `${sep}${escapeHtml(t(lang, 'checkinCount'))}${colon}<strong>${attended}</strong>` : ''}
</div>
${
  session.status === 'open' && checkinUrl
    ? `<h2>${escapeHtml(t(lang, 'scanTitle'))}</h2>
${qrSvg(checkinUrl)}
<p class="muted">${escapeHtml(t(lang, 'checkinUrlLabel'))}${colon}<code>${escapeHtml(checkinUrl)}</code></p>`
    : session.status === 'closed'
      ? `<p class="muted">${escapeHtml(t(lang, 'sessionClosedHint'))}</p>`
      : `<p class="muted">${escapeHtml(t(lang, 'sessionDraftHint'))}</p>`
}

<p>
${
  session.status === 'draft'
    ? `<form method="post" action="/admin/sessions/${session.id}/open" style="display:inline"><button type="submit">${escapeHtml(t(lang, 'openCheckinBtn'))}</button></form>`
    : ''
}
${
  session.status === 'open'
    ? `<form method="post" action="/admin/sessions/${session.id}/close" style="display:inline"><button class="danger" type="submit">${escapeHtml(t(lang, 'closeCheckinBtn'))}</button></form>`
    : ''
}
<a class="button secondary" href="/admin/sessions">${escapeHtml(t(lang, 'back'))}</a>
</p>
<p><a class="button" href="/admin/sessions/${session.id}/attendance">${escapeHtml(t(lang, 'attendanceListBtn'))}</a></p>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'sessionDetailTitle'), body, nav: adminNav(lang), lang }));
  });

  router.post('/admin/sessions/:id/open', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const sessionRes = await db.execute({
      sql: 'SELECT * FROM sessions WHERE id = ?',
      args: [Number(params.id)],
    });
    const session = sessionRes.rows?.[0] ?? null;
    if (!session) {
      return sendHtml(
        res,
        404,
        layout({
          title: t(lang, 'notFound'),
          body: `<h1>${escapeHtml(t(lang, 'sessionNotFound'))}</h1>`,
          nav: adminNav(lang),
          lang,
        }),
      );
    }
    if (session.status === 'closed') {
      return sendHtml(
        res,
        400,
        layout({
          title: t(lang, 'sessionDetailTitle'),
          body: `<h1>${escapeHtml(t(lang, 'cannotReopenClosed'))}</h1><p><a class="button" href="/admin/sessions">${escapeHtml(t(lang, 'back'))}</a></p>`,
          nav: adminNav(lang),
          lang,
        }),
      );
    }

    await db.execute("UPDATE sessions SET status = 'closed', closes_at = datetime('now') WHERE status = 'open'");
    await db.execute({
      sql: "UPDATE sessions SET status = 'open', opens_at = datetime('now') WHERE id = ?",
      args: [session.id],
    });

    await audit(db, 'admin', req.admin?.id ?? null, 'session.open', { id: session.id });
    redirect(res, `/admin/sessions/${session.id}`);
  });

  router.post('/admin/sessions/:id/close', async (req, res, { params }) => {
    const id = Number(params.id);
    await db.execute({
      sql: "UPDATE sessions SET status = 'closed', closes_at = datetime('now') WHERE id = ?",
      args: [id],
    });
    await audit(db, 'admin', req.admin?.id ?? null, 'session.close', { id });
    redirect(res, `/admin/sessions/${id}`);
  });
}

export async function generateCode(db) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    const existsRes = await db.execute({
      sql: 'SELECT 1 FROM sessions WHERE code = ?',
      args: [code],
    });
    if (!existsRes.rows || existsRes.rows.length === 0) return code;
  }
  throw new Error('unable to generate unique session code');
}

export function typeLabel(type, lang = DEFAULT_LANG) {
  const key = TYPE_KEYS[type];
  return key ? t(lang, key) : type;
}

function statusBadge(status, lang = DEFAULT_LANG) {
  if (status === 'open') return `<strong style="color:#1f6b3d">${escapeHtml(t(lang, 'statusOpen'))}</strong>`;
  if (status === 'closed') return `<span class="muted">${escapeHtml(t(lang, 'statusClosed'))}</span>`;
  return escapeHtml(t(lang, 'statusDraft'));
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime());
}

function today() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function publicBaseUrl(req, config) {
  if (config.publicBaseUrl) return config.publicBaseUrl.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] ?? 'http';
  const host = req.headers.host ?? 'localhost';
  return `${proto}://${host}`;
}

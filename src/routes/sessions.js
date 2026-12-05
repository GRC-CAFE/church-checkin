import crypto from 'node:crypto';
import { audit } from '../audit.js';
import { readForm, redirect, sendHtml } from '../http.js';
import { qrSvg } from '../qr.js';
import { adminNav, escapeHtml, layout } from '../views.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TYPES = [
  { value: 'worship', label: '主日崇拜' },
  { value: 'prayer', label: '祈禱會' },
  { value: 'bible_study', label: '查經班' },
  { value: 'other', label: '其他' },
];

export function registerSessionRoutes(router, ctx) {
  const { db, config } = ctx;

  router.get('/admin/sessions', async (req, res) => {
    const listRes = await db.execute('SELECT * FROM sessions ORDER BY service_date DESC, id DESC LIMIT 100');
    const rows = listRes.rows ?? [];

    const body = `
<h1>聚會與點名</h1>
${
  rows.length === 0
    ? '<p class="notice">未有聚會場次。</p>'
    : `<table>
<thead><tr><th>日期</th><th>聚會</th><th>狀態</th><th>Code</th><th></th></tr></thead>
<tbody>
${rows
  .map(
    (s) => `<tr>
  <td>${escapeHtml(s.service_date)}</td>
  <td>${escapeHtml(s.title || typeLabel(s.type))}</td>
  <td>${statusBadge(s.status)}</td>
  <td>${escapeHtml(s.code ?? '')}</td>
  <td><a href="/admin/sessions/${s.id}">開啟</a></td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<h2>建立新場次</h2>
<form method="post" action="/admin/sessions">
  <label for="type">聚會類型</label>
  <select id="type" name="type">
    ${TYPES.map((t) => `<option value="${t.value}">${t.label}</option>`).join('')}
  </select>
  <label for="title">名稱（可留空）</label>
  <input id="title" name="title" placeholder="例如：12 月第一個主日崇拜">
  <label for="service_date">日期</label>
  <input id="service_date" name="service_date" type="date" required value="${today()}">
  <button type="submit">建立場次</button>
</form>
`;
    sendHtml(res, 200, layout({ title: '聚會', body, nav: adminNav() }));
  });

  router.post('/admin/sessions', async (req, res) => {
    const form = await readForm(req);
    const type = TYPES.some((t) => t.value === form.type) ? form.type : 'worship';
    const title = String(form.title ?? '').trim() || null;
    const serviceDate = String(form.service_date ?? '').trim();

    if (!isValidDate(serviceDate)) {
      return sendHtml(
        res,
        400,
        layout({ title: '聚會', body: `<h1>日期不正確</h1><p><a class="button" href="/admin/sessions">返回</a></p>`, nav: adminNav() }),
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

  router.get('/admin/sessions/:id', async (req, res, { params }) => {
    const sessionRes = await db.execute({
      sql: 'SELECT * FROM sessions WHERE id = ?',
      args: [Number(params.id)],
    });
    const session = sessionRes.rows?.[0] ?? null;
    if (!session) {
      return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到場次</h1>', nav: adminNav() }));
    }

    const base = publicBaseUrl(req, config);
    const checkinUrl = session.code ? `${base}/c/${session.code}` : '';
    const attendedRes = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM attendance WHERE session_id = ?',
      args: [session.id],
    });
    const attended = Number(attendedRes.rows?.[0]?.n ?? 0);

    const body = `
<h1>${escapeHtml(session.title || typeLabel(session.type))}</h1>
<div class="notice">
  日期：<strong>${escapeHtml(session.service_date)}</strong> | 狀態：${statusBadge(session.status)}
  ${session.code ? ` | Code：<strong>${escapeHtml(session.code)}</strong>` : ''}
  ${session.status === 'open' ? ` | 已點名：<strong>${attended}</strong>` : ''}
</div>
${
  session.status === 'open' && checkinUrl
    ? `<h2>會眾掃描</h2>
${qrSvg(checkinUrl)}
<p class="muted">網址：<code>${escapeHtml(checkinUrl)}</code></p>`
    : session.status === 'closed'
      ? '<p class="muted">場次已結束，Code 已失效。</p>'
      : '<p class="muted">按「開放點名」後會顯示 QR code。</p>'
}

<p>
${
  session.status === 'draft'
    ? `<form method="post" action="/admin/sessions/${session.id}/open" style="display:inline"><button type="submit">開放點名</button></form>`
    : ''
}
${
  session.status === 'open'
    ? `<form method="post" action="/admin/sessions/${session.id}/close" style="display:inline"><button class="danger" type="submit">結束點名</button></form>`
    : ''
}
<a class="button secondary" href="/admin/sessions">返回</a>
</p>
<p><a class="button" href="/admin/sessions/${session.id}/attendance">出席名單</a></p>
`;
    sendHtml(res, 200, layout({ title: '場次', body, nav: adminNav() }));
  });

  router.post('/admin/sessions/:id/open', async (req, res, { params }) => {
    const sessionRes = await db.execute({
      sql: 'SELECT * FROM sessions WHERE id = ?',
      args: [Number(params.id)],
    });
    const session = sessionRes.rows?.[0] ?? null;
    if (!session) {
      return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到場次</h1>', nav: adminNav() }));
    }
    if (session.status === 'closed') {
      return sendHtml(
        res,
        400,
        layout({ title: '場次', body: '<h1>已結束的場次不能重新開放</h1><p><a class="button" href="/admin/sessions">返回</a></p>', nav: adminNav() }),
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

export function typeLabel(type) {
  return TYPES.find((t) => t.value === type)?.label ?? type;
}

function statusBadge(status) {
  if (status === 'open') return '<strong style="color:#1f6b3d">開放中</strong>';
  if (status === 'closed') return '<span class="muted">已結束</span>';
  return '草稿';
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

import { DEFAULT_LANG, t } from '../i18n.js';
import { readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerAttendanceRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/sessions/:id/counter', async (req, res, { params, url, lang = DEFAULT_LANG }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res, lang);

    const q = (url.searchParams.get('q') ?? '').trim();
    const done = url.searchParams.get('done');
    const like = `%${q}%`;

    const membersRes = q
      ? await db.execute({
          sql: `SELECT m.id, m.name, m.english_name,
                  EXISTS(SELECT 1 FROM attendance a WHERE a.session_id = ? AND a.member_id = m.id) AS attended
           FROM members m
           WHERE m.status = 'active' AND (m.name LIKE ? OR COALESCE(m.english_name,'') LIKE ?)
           ORDER BY m.name`,
          args: [session.id, like, like],
        })
      : await db.execute({
          sql: `SELECT m.id, m.name, m.english_name,
                  EXISTS(SELECT 1 FROM attendance a WHERE a.session_id = ? AND a.member_id = m.id) AS attended
           FROM members m WHERE m.status = 'active' ORDER BY m.name`,
          args: [session.id],
        });
    const members = membersRes.rows ?? [];

    const body = `
<h1>${escapeHtml(t(lang, 'counterTitle'))}</h1>
<p class="muted">${escapeHtml(session.service_date)} ${escapeHtml(session.title || session.type)}</p>
${done ? `<div class="notice">${escapeHtml(t(lang, 'checkedInFor', { name: done }))}</div>` : ''}
<form method="get" action="/admin/sessions/${session.id}/counter" class="search">
  <input name="q" value="${escapeHtml(q)}" placeholder="${escapeHtml(t(lang, 'searchNamePlaceholder'))}">
  <button type="submit">${escapeHtml(t(lang, 'search'))}</button>
</form>
${
  members.length === 0
    ? `<p class="notice">${escapeHtml(t(lang, 'noMatchingMembers'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'name'))}</th><th>${escapeHtml(t(lang, 'status'))}</th><th></th></tr></thead>
<tbody>
${members
  .map(
    (m) => `<tr>
  <td>${escapeHtml(m.name)}${m.english_name ? `<br><span class="muted">${escapeHtml(m.english_name)}</span>` : ''}</td>
  <td>${m.attended ? escapeHtml(t(lang, 'checkedInStatus')) : `<span class="muted">${escapeHtml(t(lang, 'notCheckedInStatus'))}</span>`}</td>
  <td>
    ${
      m.attended
        ? ''
        : `<form method="post" action="/admin/sessions/${session.id}/counter" style="margin:0">
      <input type="hidden" name="member_id" value="${m.id}">
      <input type="hidden" name="name" value="${escapeHtml(m.name)}">
      <button type="submit" style="margin:0">${escapeHtml(t(lang, 'checkInBtn'))}</button>
    </form>`
    }
  </td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin/sessions/${session.id}">${escapeHtml(t(lang, 'backToSession'))}</a></p>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'counterTitle'), body, nav: adminNav(lang), lang }));
  });

  router.post('/admin/sessions/:id/counter', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res, lang);

    const form = await readForm(req);
    const memberId = Number(form.member_id);

    await db.execute({
      sql: `INSERT OR IGNORE INTO attendance (session_id, member_id, method) VALUES (?, ?, 'counter')`,
      args: [session.id, memberId],
    });

    const name = String(form.name ?? '').trim();
    redirect(
      res,
      `/admin/sessions/${session.id}/counter${name ? `?done=${encodeURIComponent(name)}` : ''}`,
    );
  });

  router.get('/admin/sessions/:id/attendance', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res, lang);

    const [attendedRes, absentRes] = await Promise.all([
      db.execute({
        sql: `SELECT a.checked_at, a.method, m.name, m.english_name
              FROM attendance a JOIN members m ON m.id = a.member_id
              WHERE a.session_id = ? ORDER BY a.checked_at`,
        args: [session.id],
      }),
      db.execute({
        sql: `SELECT m.name, m.english_name FROM members m
              WHERE m.status = 'active'
                AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = ? AND a.member_id = m.id)
              ORDER BY m.name`,
        args: [session.id],
      }),
    ]);

    const attended = attendedRes.rows ?? [];
    const absent = absentRes.rows ?? [];
    const sep = lang === 'en' ? ', ' : '、';

    const body = `
<h1>${escapeHtml(t(lang, 'attendanceTitle'))}</h1>
<p class="muted">${escapeHtml(session.service_date)} ${escapeHtml(session.title || session.type)}</p>
<div class="notice">${t(lang, 'attendedCountSummary', { attended: attended.length, absent: absent.length })}</div>

<h2>${escapeHtml(t(lang, 'attendedHeading'))}</h2>
${
  attended.length === 0
    ? `<p class="muted">${escapeHtml(t(lang, 'noAttendedYet'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'name'))}</th><th>${escapeHtml(t(lang, 'timeCol'))}</th><th>${escapeHtml(t(lang, 'methodCol'))}</th></tr></thead>
<tbody>
${attended
  .map(
    (a) => `<tr>
  <td>${escapeHtml(a.name)}</td>
  <td>${escapeHtml(String(a.checked_at).replace('T', ' '))}</td>
  <td>${a.method === 'counter' ? escapeHtml(t(lang, 'methodCounter')) : escapeHtml(t(lang, 'methodSelf'))}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<h2>${escapeHtml(t(lang, 'absentHeading'))}</h2>
${
  absent.length === 0
    ? `<p class="muted">${escapeHtml(t(lang, 'allAttendedNotice'))}</p>`
    : `<p>${absent.map((m) => escapeHtml(m.name)).join(sep)}</p>`
}

<p>
  <a class="button secondary" href="/admin/sessions/${session.id}">${escapeHtml(t(lang, 'backToSession'))}</a>
  <a class="button" href="/admin/sessions/${session.id}/counter">${escapeHtml(t(lang, 'counterTitle'))}</a>
</p>
<script>setTimeout(function () { location.reload(); }, 30000);</script>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'attendanceTitle'), body, nav: adminNav(lang), lang }));
  });
}

async function findSession(db, id) {
  const res = await db.execute({
    sql: 'SELECT * FROM sessions WHERE id = ?',
    args: [Number(id)],
  });
  return res.rows?.[0] ?? null;
}

function notFound(res, lang = DEFAULT_LANG) {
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

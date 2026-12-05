import { readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerAttendanceRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/sessions/:id/counter', async (req, res, { params, url }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res);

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
<h1>櫃檯模式</h1>
<p class="muted">${escapeHtml(session.service_date)} ${escapeHtml(session.title || session.type)}</p>
${done ? `<div class="notice">已為 ${escapeHtml(done)} 點名。</div>` : ''}
<form method="get" action="/admin/sessions/${session.id}/counter" class="search">
  <input name="q" value="${escapeHtml(q)}" placeholder="搜尋姓名">
  <button type="submit">搜尋</button>
</form>
${
  members.length === 0
    ? '<p class="notice">沒有符合的會員。</p>'
    : `<table>
<thead><tr><th>姓名</th><th>狀態</th><th></th></tr></thead>
<tbody>
${members
  .map(
    (m) => `<tr>
  <td>${escapeHtml(m.name)}${m.english_name ? `<br><span class="muted">${escapeHtml(m.english_name)}</span>` : ''}</td>
  <td>${m.attended ? '已點名' : '<span class="muted">未點名</span>'}</td>
  <td>
    ${
      m.attended
        ? ''
        : `<form method="post" action="/admin/sessions/${session.id}/counter" style="margin:0">
      <input type="hidden" name="member_id" value="${m.id}">
      <input type="hidden" name="name" value="${escapeHtml(m.name)}">
      <button type="submit" style="margin:0">點名</button>
    </form>`
    }
  </td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin/sessions/${session.id}">返回場次</a></p>
`;
    sendHtml(res, 200, layout({ title: '櫃檯模式', body, nav: adminNav() }));
  });

  router.post('/admin/sessions/:id/counter', async (req, res, { params }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res);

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

  router.get('/admin/sessions/:id/attendance', async (req, res, { params }) => {
    const session = await findSession(db, params.id);
    if (!session) return notFound(res);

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

    const body = `
<h1>出席名單</h1>
<p class="muted">${escapeHtml(session.service_date)} ${escapeHtml(session.title || session.type)}</p>
<div class="notice">已點名：<strong class="big">${attended.length}</strong> 人 | 缺席：<strong>${absent.length}</strong> 人</div>

<h2>已出席</h2>
${
  attended.length === 0
    ? '<p class="muted">暫時未有。</p>'
    : `<table>
<thead><tr><th>姓名</th><th>時間</th><th>方式</th></tr></thead>
<tbody>
${attended
  .map(
    (a) => `<tr>
  <td>${escapeHtml(a.name)}</td>
  <td>${escapeHtml(String(a.checked_at).replace('T', ' '))}</td>
  <td>${a.method === 'counter' ? '櫃檯' : '自助'}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<h2>缺席</h2>
${
  absent.length === 0
    ? '<p class="muted">全部在籍會員都已點名。</p>'
    : `<p>${absent.map((m) => escapeHtml(m.name)).join('、')}</p>`
}

<p>
  <a class="button secondary" href="/admin/sessions/${session.id}">返回場次</a>
  <a class="button" href="/admin/sessions/${session.id}/counter">櫃檯模式</a>
</p>
<script>setTimeout(function () { location.reload(); }, 30000);</script>
`;
    sendHtml(res, 200, layout({ title: '出席名單', body, nav: adminNav() }));
  });
}

async function findSession(db, id) {
  const res = await db.execute({
    sql: 'SELECT * FROM sessions WHERE id = ?',
    args: [Number(id)],
  });
  return res.rows?.[0] ?? null;
}

function notFound(res) {
  return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到場次</h1>', nav: adminNav() }));
}

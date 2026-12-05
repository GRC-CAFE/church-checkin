import { toCsv } from '../csv.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

const MONTH_SQL = `
SELECT substr(s.service_date, 1, 7) AS month,
       COUNT(DISTINCT s.id) AS sessions,
       COUNT(a.id) AS checkins,
       COUNT(DISTINCT a.member_id) AS members
FROM sessions s
LEFT JOIN attendance a ON a.session_id = s.id
WHERE s.status IN ('open', 'closed')
GROUP BY month
ORDER BY month DESC
LIMIT 12`;

const TYPE_SQL = `
SELECT s.type,
       COUNT(DISTINCT s.id) AS sessions,
       COUNT(a.id) AS checkins
FROM sessions s
LEFT JOIN attendance a ON a.session_id = s.id
WHERE s.status IN ('open', 'closed')
GROUP BY s.type
ORDER BY checkins DESC`;

export function registerStatsRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/members/:id/history', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const memberRes = await db.execute({
      sql: 'SELECT * FROM members WHERE id = ?',
      args: [Number(params.id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) {
      return sendHtml(
        res,
        404,
        layout({
          title: t(lang, 'notFound'),
          body: `<h1>${escapeHtml(t(lang, 'memberNotFound'))}</h1>`,
          nav: adminNav(lang),
          lang,
        }),
      );
    }

    const historyRes = await db.execute({
      sql: `SELECT s.id, s.service_date, s.type, s.title, s.status,
              EXISTS(SELECT 1 FROM attendance a WHERE a.session_id = s.id AND a.member_id = ?) AS attended
       FROM sessions s
       WHERE s.status IN ('open', 'closed')
       ORDER BY s.service_date DESC, s.id DESC
       LIMIT 200`,
      args: [member.id],
    });
    const rows = historyRes.rows ?? [];

    const attendedCount = rows.filter((r) => Number(r.attended) === 1).length;
    const rate = rows.length > 0 ? Math.round((attendedCount / rows.length) * 1000) / 10 : 0;

    const body = `
<h1>${escapeHtml(t(lang, 'memberHistoryTitle', { name: member.name }))}</h1>
<div class="notice">
  ${t(lang, 'attendedSummary', { attended: attendedCount, total: rows.length, rate })}
</div>
${
  rows.length === 0
    ? `<p class="muted">${escapeHtml(t(lang, 'noAttendedSessions'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'date'))}</th><th>${escapeHtml(t(lang, 'sessionCol'))}</th><th>${escapeHtml(t(lang, 'status'))}</th></tr></thead>
<tbody>
${rows
  .map(
    (r) => `<tr>
  <td>${escapeHtml(r.service_date)}</td>
  <td>${escapeHtml(r.title || typeName(r.type, lang))}</td>
  <td>${Number(r.attended) === 1 ? escapeHtml(t(lang, 'attended')) : `<span class="muted">${escapeHtml(t(lang, 'absent'))}</span>`}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin/members">${escapeHtml(t(lang, 'backToMembers'))}</a></p>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'history'), body, nav: adminNav(lang), lang }));
  });

  router.get('/admin/stats', async (req, res, { lang = DEFAULT_LANG }) => {
    const [monthsRes, typesRes, activeRes] = await Promise.all([
      db.execute(MONTH_SQL),
      db.execute(TYPE_SQL),
      db.execute("SELECT COUNT(*) AS n FROM members WHERE status = 'active'"),
    ]);

    const months = monthsRes.rows ?? [];
    const types = typesRes.rows ?? [];
    const activeMembers = Number(activeRes.rows?.[0]?.n ?? 0);

    const body = `
<h1>${escapeHtml(t(lang, 'statsTitle'))}</h1>
<p class="muted">${escapeHtml(t(lang, 'activeMembersCount', { count: activeMembers }))}</p>

<h2>${escapeHtml(t(lang, 'byMonth'))}</h2>
${
  months.length === 0
    ? `<p class="muted">${escapeHtml(t(lang, 'noCompletedSessions'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'month'))}</th><th>${escapeHtml(t(lang, 'sessionsCount'))}</th><th>${escapeHtml(t(lang, 'checkinsCount'))}</th><th>${escapeHtml(t(lang, 'attendeesCount'))}</th><th>${escapeHtml(t(lang, 'attendanceRate'))}</th></tr></thead>
<tbody>
${months
  .map((m) => {
    const rate = attendanceRate(m.checkins, m.sessions, activeMembers);
    return `<tr>
  <td>${escapeHtml(m.month)}</td>
  <td>${Number(m.sessions)}</td>
  <td>${Number(m.checkins)}</td>
  <td>${Number(m.members)}</td>
  <td>${rate}%</td>
</tr>`;
  })
  .join('')}
</tbody></table>`
}

<h2>${escapeHtml(t(lang, 'bySessionType'))}</h2>
${
  types.length === 0
    ? `<p class="muted">${escapeHtml(t(lang, 'noData'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'type'))}</th><th>${escapeHtml(t(lang, 'sessionsCount'))}</th><th>${escapeHtml(t(lang, 'checkinsCount'))}</th><th>${escapeHtml(t(lang, 'avgPerSession'))}</th></tr></thead>
<tbody>
${types
  .map(
    (row) => `<tr>
  <td>${escapeHtml(typeName(row.type, lang))}</td>
  <td>${Number(row.sessions)}</td>
  <td>${Number(row.checkins)}</td>
  <td>${Number(row.sessions) > 0 ? Math.round((Number(row.checkins) / Number(row.sessions)) * 10) / 10 : 0}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<p><a class="button" href="/admin/stats/export.csv">${escapeHtml(t(lang, 'exportStatsCsv'))}</a></p>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'statsTitle'), body, nav: adminNav(lang), lang }));
  });

  router.get('/admin/stats/export.csv', async (req, res) => {
    const [monthsRes, activeRes] = await Promise.all([
      db.execute(MONTH_SQL),
      db.execute("SELECT COUNT(*) AS n FROM members WHERE status = 'active'"),
    ]);

    const months = monthsRes.rows ?? [];
    const activeMembers = Number(activeRes.rows?.[0]?.n ?? 0);

    const rows = months.map((m) => ({
      month: m.month,
      sessions: Number(m.sessions),
      checkins: Number(m.checkins),
      members: Number(m.members),
      rate: attendanceRate(m.checkins, m.sessions, activeMembers),
    }));

    const csv = toCsv(rows, ['month', 'sessions', 'checkins', 'members', 'rate']);
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="stats.csv"',
      'content-length': Buffer.byteLength(csv),
      'x-content-type-options': 'nosniff',
    });
    res.end(csv);
  });
}

function attendanceRate(checkins, sessions, activeMembers) {
  const possible = Number(sessions) * activeMembers;
  if (!possible) return 0;
  return Math.round((Number(checkins) / possible) * 1000) / 10;
}

function typeName(type, lang = DEFAULT_LANG) {
  const map = {
    worship: t(lang, 'sessionTypeWorship'),
    prayer: t(lang, 'sessionTypePrayer'),
    bible_study: t(lang, 'sessionTypeBibleStudy'),
    other: t(lang, 'sessionTypeOther'),
  };
  return map[type] ?? type;
}

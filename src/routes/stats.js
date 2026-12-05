import { toCsv } from '../csv.js';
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

  router.get('/admin/members/:id/history', async (req, res, { params }) => {
    const memberRes = await db.execute({
      sql: 'SELECT * FROM members WHERE id = ?',
      args: [Number(params.id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) {
      return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到會員</h1>', nav: adminNav() }));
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
<h1>${escapeHtml(member.name)} 的出席紀錄</h1>
<div class="notice">
  出席 <strong>${attendedCount}</strong> / ${rows.length} 場 | 出席率 <strong>${rate}%</strong>
</div>
${
  rows.length === 0
    ? '<p class="muted">未有已完成的聚會。</p>'
    : `<table>
<thead><tr><th>日期</th><th>聚會</th><th>狀態</th></tr></thead>
<tbody>
${rows
  .map(
    (r) => `<tr>
  <td>${escapeHtml(r.service_date)}</td>
  <td>${escapeHtml(r.title || typeName(r.type))}</td>
  <td>${Number(r.attended) === 1 ? '出席' : '<span class="muted">缺席</span>'}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin/members">返回會員</a></p>
`;
    sendHtml(res, 200, layout({ title: '出席紀錄', body, nav: adminNav() }));
  });

  router.get('/admin/stats', async (req, res) => {
    const [monthsRes, typesRes, activeRes] = await Promise.all([
      db.execute(MONTH_SQL),
      db.execute(TYPE_SQL),
      db.execute("SELECT COUNT(*) AS n FROM members WHERE status = 'active'"),
    ]);

    const months = monthsRes.rows ?? [];
    const types = typesRes.rows ?? [];
    const activeMembers = Number(activeRes.rows?.[0]?.n ?? 0);

    const body = `
<h1>統計</h1>
<p class="muted">在籍會員：${activeMembers} 人</p>

<h2>按月</h2>
${
  months.length === 0
    ? '<p class="muted">未有已完成聚會。</p>'
    : `<table>
<thead><tr><th>月份</th><th>場次</th><th>點名次數</th><th>出席人數</th><th>出席率</th></tr></thead>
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

<h2>按聚會類型</h2>
${
  types.length === 0
    ? '<p class="muted">未有資料。</p>'
    : `<table>
<thead><tr><th>類型</th><th>場次</th><th>點名次數</th><th>平均每場</th></tr></thead>
<tbody>
${types
  .map(
    (t) => `<tr>
  <td>${escapeHtml(typeName(t.type))}</td>
  <td>${Number(t.sessions)}</td>
  <td>${Number(t.checkins)}</td>
  <td>${Number(t.sessions) > 0 ? Math.round((Number(t.checkins) / Number(t.sessions)) * 10) / 10 : 0}</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}

<p><a class="button" href="/admin/stats/export.csv">匯出統計 CSV</a></p>
`;
    sendHtml(res, 200, layout({ title: '統計', body, nav: adminNav() }));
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

function typeName(type) {
  return { worship: '主日崇拜', prayer: '祈禱會', bible_study: '查經班', other: '其他' }[type] ?? type;
}

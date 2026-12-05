import { audit } from '../audit.js';
import { redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerDeviceRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/devices', async (req, res) => {
    const devicesRes = await db.execute(
      `SELECT d.*,
              (SELECT group_concat(m.name, '、')
               FROM device_members dm JOIN members m ON m.id = dm.member_id
               WHERE dm.device_id = d.id) AS members
       FROM devices d
       ORDER BY d.created_at DESC
       LIMIT 200`,
    );
    const devices = devicesRes.rows ?? [];

    const body = `
<h1>已綁定裝置</h1>
<p class="muted">裝置係會眾首次驗證後綁定嘅手機。遺失手機可以喺度撤銷。</p>
${
  devices.length === 0
    ? '<p class="notice">未有已綁定裝置。</p>'
    : `<table>
<thead><tr><th>#</th><th>會員</th><th>建立時間</th><th>最後使用</th><th>狀態</th><th></th></tr></thead>
<tbody>
${devices
  .map(
    (d) => `<tr>
  <td>${d.id}</td>
  <td>${escapeHtml(d.members ?? '（未綁定會員）')}</td>
  <td>${escapeHtml(String(d.created_at).replace('T', ' '))}</td>
  <td>${escapeHtml(String(d.last_seen_at ?? '').replace('T', ' '))}</td>
  <td>${d.revoked_at ? '<span class="muted">已撤銷</span>' : '有效'}</td>
  <td>${
    d.revoked_at
      ? ''
      : `<form method="post" action="/admin/devices/${d.id}/revoke" style="margin:0">
    <button class="danger" type="submit" style="margin:0">撤銷</button>
  </form>`
  }</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin">返回</a></p>
`;
    sendHtml(res, 200, layout({ title: '裝置', body, nav: adminNav() }));
  });

  router.post('/admin/devices/:id/revoke', async (req, res, { params }) => {
    const deviceId = Number(params.id);
    await db.execute({
      sql: "UPDATE devices SET revoked_at = datetime('now') WHERE id = ?",
      args: [deviceId],
    });
    await audit(db, 'admin', req.admin?.id ?? null, 'device.revoke', { deviceId });
    redirect(res, '/admin/devices');
  });
}

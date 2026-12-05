import { audit } from '../audit.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerDeviceRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/devices', async (req, res, { lang = DEFAULT_LANG }) => {
    const sep = lang === 'en' ? ', ' : '、';
    const devicesRes = await db.execute(
      `SELECT d.*,
              (SELECT group_concat(m.name, '${sep}')
               FROM device_members dm JOIN members m ON m.id = dm.member_id
               WHERE dm.device_id = d.id) AS members
       FROM devices d
       ORDER BY d.created_at DESC
       LIMIT 200`,
    );
    const devices = devicesRes.rows ?? [];

    const body = `
<h1>${escapeHtml(t(lang, 'devicesTitle'))}</h1>
<p class="muted">${escapeHtml(t(lang, 'devicesDesc'))}</p>
${
  devices.length === 0
    ? `<p class="notice">${escapeHtml(t(lang, 'noBoundDevices'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'deviceId'))}</th><th>${escapeHtml(t(lang, 'memberCol'))}</th><th>${escapeHtml(t(lang, 'createdAt'))}</th><th>${escapeHtml(t(lang, 'lastSeenAt'))}</th><th>${escapeHtml(t(lang, 'status'))}</th><th></th></tr></thead>
<tbody>
${devices
  .map(
    (d) => `<tr>
  <td>${d.id}</td>
  <td>${escapeHtml(d.members ?? t(lang, 'unboundMember'))}</td>
  <td>${escapeHtml(String(d.created_at).replace('T', ' '))}</td>
  <td>${escapeHtml(String(d.last_seen_at ?? '').replace('T', ' '))}</td>
  <td>${d.revoked_at ? `<span class="muted">${escapeHtml(t(lang, 'revoked'))}</span>` : escapeHtml(t(lang, 'active'))}</td>
  <td>${
    d.revoked_at
      ? ''
      : `<form method="post" action="/admin/devices/${d.id}/revoke" style="margin:0">
    <button class="danger" type="submit" style="margin:0">${escapeHtml(t(lang, 'revoke'))}</button>
  </form>`
  }</td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
<p><a class="button secondary" href="/admin">${escapeHtml(t(lang, 'back'))}</a></p>
`;
    sendHtml(res, 200, layout({ title: t(lang, 'navDevices'), body, nav: adminNav(lang), lang }));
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

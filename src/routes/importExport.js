import { audit } from '../audit.js';
import { applyImport, planImport, toCsv } from '../csv.js';
import { readForm, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerImportExportRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/members/import', (req, res) => {
    const body = `
<h1>CSV 匯入會員</h1>
<p class="muted">支援欄位：name, english_name, gender, phone, birthday_mmdd, group, status, note（可缺欄位；亦接受中文標題）</p>
<form method="post" action="/admin/members/import/preview">
  <label for="file">選擇 CSV 檔案</label>
  <input id="file" type="file" accept=".csv,text/csv">
  <label for="csv">或直接貼上 CSV 內容</label>
  <textarea id="csv" name="csv" rows="12" placeholder="name,phone,birthday_mmdd,group&#10;陳大文,91234567,0512,以馬內利團"></textarea>
  <button type="submit">預覽匯入結果</button>
  <a class="button secondary" href="/admin/members">返回</a>
</form>
<script>
document.getElementById('file').addEventListener('change', function (event) {
  var file = event.target.files && event.target.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () { document.getElementById('csv').value = reader.result; };
  reader.readAsText(file, 'utf-8');
});
</script>
`;
    sendHtml(res, 200, layout({ title: 'CSV 匯入', body, nav: adminNav() }));
  });

  router.post('/admin/members/import/preview', async (req, res) => {
    const form = await readForm(req);
    const csvText = String(form.csv ?? '');
    const plan = await planImport(db, csvText);

    if (plan.error) {
      return sendHtml(res, 400, layout({ title: 'CSV 匯入', body: messagePage(plan.error), nav: adminNav() }));
    }

    const previewRows = [
      ...plan.inserts.map((row) => ({ ...row, action: '新增' })),
      ...plan.updates.map((row) => ({ ...row, action: '更新' })),
    ].slice(0, 30);

    const body = `
<h1>匯入預覽</h1>
<div class="notice">
  共 ${plan.total} 行：<strong>新增 ${plan.inserts.length}</strong>、<strong>更新 ${plan.updates.length}</strong>、<strong>錯誤 ${plan.errors.length}</strong>
</div>
${
  plan.errors.length > 0
    ? `<h2>錯誤（唔會匯入）</h2>
<table><thead><tr><th>行號</th><th>問題</th></tr></thead><tbody>
${plan.errors
  .slice(0, 30)
  .map((e) => `<tr><td>${e.line}</td><td>${escapeHtml(e.message)}</td></tr>`)
  .join('')}
</tbody></table>`
    : ''
}
<h2>預覽（前 30 行）</h2>
<table><thead><tr><th>動作</th><th>姓名</th><th>電話</th><th>生日</th><th>組別</th></tr></thead><tbody>
${previewRows
  .map(
    (row) => `<tr>
  <td>${row.action}</td>
  <td>${escapeHtml(row.data.name)}</td>
  <td>${escapeHtml(row.data.phone ?? '')}</td>
  <td>${escapeHtml(row.data.birthday_mmdd ?? '')}</td>
  <td>${escapeHtml(row.data.group ?? '')}</td>
</tr>`,
  )
  .join('')}
</tbody></table>
<form method="post" action="/admin/members/import/confirm">
  <textarea name="csv" hidden>${escapeHtml(csvText)}</textarea>
  <button type="submit">確認匯入</button>
  <a class="button secondary" href="/admin/members/import">返回</a>
</form>
`;
    sendHtml(res, 200, layout({ title: '匯入預覽', body, nav: adminNav() }));
  });

  router.post('/admin/members/import/confirm', async (req, res) => {
    const form = await readForm(req);
    const plan = await planImport(db, String(form.csv ?? ''));

    if (plan.error) {
      return sendHtml(res, 400, layout({ title: 'CSV 匯入', body: messagePage(plan.error), nav: adminNav() }));
    }

    const result = await applyImport(db, plan);
    await audit(db, 'admin', req.admin?.id ?? null, 'members.import', result);
    const body = `
<h1>匯入完成</h1>
<div class="notice">新增 ${result.inserted} 人、更新 ${result.updated} 人。</div>
<p><a class="button" href="/admin/members">返回會員列表</a></p>
`;
    sendHtml(res, 200, layout({ title: '匯入完成', body, nav: adminNav() }));
  });

  router.get('/admin/members/export.csv', async (req, res) => {
    const exportRes = await db.execute(
      `SELECT m.name, m.english_name, m.gender, m.phone, m.birthday_mmdd,
              COALESCE(g.name, '') AS group_name, m.status, m.note
       FROM members m LEFT JOIN groups g ON g.id = m.group_id
       ORDER BY CASE m.status WHEN 'active' THEN 0 ELSE 1 END, m.name`,
    );
    const rows = (exportRes.rows ?? []).map((row) => ({ ...row, group: row.group_name }));

    const csv = toCsv(rows);
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="members.csv"',
      'content-length': Buffer.byteLength(csv),
      'x-content-type-options': 'nosniff',
    });
    res.end(csv);
  });
}

function messagePage(message) {
  return `<h1>CSV 匯入</h1><div class="error">${escapeHtml(message)}</div>
<p><a class="button" href="/admin/members/import">返回</a></p>`;
}

import { audit } from '../audit.js';
import { applyImport, planImport, toCsv } from '../csv.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { readForm, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

export function registerImportExportRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/members/import', (req, res, { lang = DEFAULT_LANG }) => {
    const isEn = lang === 'en';
    const title = isEn ? 'Import CSV' : 'CSV 导入';
    const heading = isEn ? 'Import Members via CSV' : 'CSV 导入会员';
    const desc = isEn
      ? 'Supported columns: name, english_name, gender, phone, birthday_mmdd, group, status, note (optional columns supported; Chinese headers also accepted)'
      : '支持字段：name, english_name, gender, phone, birthday_mmdd, group, status, note（可缺字段；亦接受中文表头）';
    const fileLabel = isEn ? 'Choose CSV File' : '选择 CSV 文件';
    const pasteLabel = isEn ? 'Or Paste CSV Content Directly' : '或直接粘贴 CSV 内容';
    const placeholder = isEn
      ? 'name,phone,birthday_mmdd,group\nJohn Tan,91234567,0512,Emmanuel Group'
      : 'name,phone,birthday_mmdd,group\n张三,91234567,0512,以马内利团';
    const previewBtn = isEn ? 'Preview Import' : '预览导入结果';

    const body = `
<h1>${escapeHtml(heading)}</h1>
<p class="muted">${escapeHtml(desc)}</p>
<form method="post" action="/admin/members/import/preview">
  <label for="file">${escapeHtml(fileLabel)}</label>
  <input id="file" type="file" accept=".csv,text/csv">
  <label for="csv">${escapeHtml(pasteLabel)}</label>
  <textarea id="csv" name="csv" rows="12" placeholder="${escapeHtml(placeholder)}"></textarea>
  <button type="submit">${escapeHtml(previewBtn)}</button>
  <a class="button secondary" href="/admin/members">${escapeHtml(t(lang, 'back'))}</a>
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
    sendHtml(res, 200, layout({ title, body, nav: adminNav(lang), lang }));
  });

  router.post('/admin/members/import/preview', async (req, res, { lang = DEFAULT_LANG }) => {
    const form = await readForm(req);
    const csvText = String(form.csv ?? '');
    const plan = await planImport(db, csvText);
    const isEn = lang === 'en';
    const title = isEn ? 'Import Preview' : '导入预览';

    if (plan.error) {
      return sendHtml(
        res,
        400,
        layout({ title, body: messagePage(plan.error, lang), nav: adminNav(lang), lang }),
      );
    }

    const insertLabel = isEn ? 'Add' : '新增';
    const updateLabel = isEn ? 'Update' : '更新';
    const previewRows = [
      ...plan.inserts.map((row) => ({ ...row, action: insertLabel })),
      ...plan.updates.map((row) => ({ ...row, action: updateLabel })),
    ].slice(0, 30);

    const summaryHtml = isEn
      ? `Total <strong>${plan.total}</strong> row(s): <strong>Add ${plan.inserts.length}</strong>, <strong>Update ${plan.updates.length}</strong>, <strong>Errors ${plan.errors.length}</strong>`
      : `共 <strong>${plan.total}</strong> 行：<strong>新增 ${plan.inserts.length}</strong>、<strong>更新 ${plan.updates.length}</strong>、<strong>错误 ${plan.errors.length}</strong>`;

    const body = `
<h1>${escapeHtml(title)}</h1>
<div class="notice">${summaryHtml}</div>
${
  plan.errors.length > 0
    ? `<h2>${escapeHtml(isEn ? 'Errors (will not be imported)' : '错误（不会导入）')}</h2>
<table><thead><tr><th>${escapeHtml(isEn ? 'Line' : '行号')}</th><th>${escapeHtml(isEn ? 'Issue' : '问题')}</th></tr></thead><tbody>
${plan.errors
  .slice(0, 30)
  .map((e) => `<tr><td>${e.line}</td><td>${escapeHtml(e.message)}</td></tr>`)
  .join('')}
</tbody></table>`
    : ''
}
<h2>${escapeHtml(isEn ? 'Preview (first 30 rows)' : '预览（前 30 行）')}</h2>
<table><thead><tr><th>${escapeHtml(isEn ? 'Action' : '动作')}</th><th>${escapeHtml(t(lang, 'name'))}</th><th>${escapeHtml(t(lang, 'phone'))}</th><th>${escapeHtml(t(lang, 'birthday'))}</th><th>${escapeHtml(t(lang, 'group'))}</th></tr></thead><tbody>
${previewRows
  .map(
    (row) => `<tr>
  <td>${escapeHtml(row.action)}</td>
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
  <button type="submit">${escapeHtml(isEn ? 'Confirm Import' : '确认导入')}</button>
  <a class="button secondary" href="/admin/members/import">${escapeHtml(t(lang, 'back'))}</a>
</form>
`;
    sendHtml(res, 200, layout({ title, body, nav: adminNav(lang), lang }));
  });

  router.post('/admin/members/import/confirm', async (req, res, { lang = DEFAULT_LANG }) => {
    const form = await readForm(req);
    const plan = await planImport(db, String(form.csv ?? ''));
    const isEn = lang === 'en';
    const title = isEn ? 'Import Complete' : '导入完成';

    if (plan.error) {
      return sendHtml(
        res,
        400,
        layout({ title, body: messagePage(plan.error, lang), nav: adminNav(lang), lang }),
      );
    }

    const result = await applyImport(db, plan);
    await audit(db, 'admin', req.admin?.id ?? null, 'members.import', result);
    const doneText = isEn
      ? `Added ${result.inserted} member(s), updated ${result.updated} member(s).`
      : `新增 ${result.inserted} 人、更新 ${result.updated} 人。`;

    const body = `
<h1>${escapeHtml(title)}</h1>
<div class="notice">${escapeHtml(doneText)}</div>
<p><a class="button" href="/admin/members">${escapeHtml(t(lang, 'backToMembers'))}</a></p>
`;
    sendHtml(res, 200, layout({ title, body, nav: adminNav(lang), lang }));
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

function messagePage(message, lang = DEFAULT_LANG) {
  const title = lang === 'en' ? 'Import CSV' : 'CSV 导入';
  return `<h1>${escapeHtml(title)}</h1><div class="error">${escapeHtml(message)}</div>
<p><a class="button" href="/admin/members/import">${escapeHtml(t(lang, 'back'))}</a></p>`;
}

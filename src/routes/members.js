import { audit } from '../audit.js';
import { readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

const LIST_SQL = `
SELECT m.*, g.name AS group_name
FROM members m LEFT JOIN groups g ON g.id = m.group_id
ORDER BY CASE m.status WHEN 'active' THEN 0 ELSE 1 END, m.name`;

export function registerMemberRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/members', async (req, res, { url }) => {
    const q = (url.searchParams.get('q') ?? '').trim();
    let rows;

    if (q) {
      const like = `%${q}%`;
      const searchRes = await db.execute({
        sql: `SELECT m.*, g.name AS group_name
              FROM members m LEFT JOIN groups g ON g.id = m.group_id
              WHERE m.name LIKE ? OR COALESCE(m.english_name, '') LIKE ? OR COALESCE(m.phone, '') LIKE ?
              ORDER BY CASE m.status WHEN 'active' THEN 0 ELSE 1 END, m.name`,
        args: [like, like, like],
      });
      rows = searchRes.rows ?? [];
    } else {
      const listRes = await db.execute(LIST_SQL);
      rows = listRes.rows ?? [];
    }

    const body = `
<h1>會員</h1>
<form method="get" action="/admin/members" class="search">
  <input name="q" value="${escapeHtml(q)}" placeholder="搜尋姓名 / 英文名 / 電話">
  <button type="submit">搜尋</button>
</form>
<p>
  <a class="button" href="/admin/members/new">新增會員</a>
  <a class="button secondary" href="/admin/members/import">CSV 匯入</a>
  <a class="button secondary" href="/admin/members/export.csv">匯出 CSV</a>
</p>
<p class="muted">共 ${rows.length} 人${q ? `（搜尋：${escapeHtml(q)}）` : ''}</p>
${
  rows.length === 0
    ? '<p class="notice">未有會員。可以先新增，或用 CSV 匯入。</p>'
    : `<table>
<thead><tr><th>姓名</th><th>電話</th><th>生日</th><th>組別</th><th>狀態</th><th></th></tr></thead>
<tbody>
${rows
  .map(
    (m) => `<tr>
  <td>${escapeHtml(m.name)}${m.english_name ? `<br><span class="muted">${escapeHtml(m.english_name)}</span>` : ''}</td>
  <td>${escapeHtml(m.phone ?? '')}</td>
  <td>${escapeHtml(m.birthday_mmdd ?? '')}</td>
  <td>${escapeHtml(m.group_name ?? '')}</td>
  <td>${m.status === 'active' ? '在籍' : '停用'}</td>
  <td><a href="/admin/members/${m.id}/edit">修改</a> · <a href="/admin/members/${m.id}/history">歷史</a></td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
`;
    sendHtml(res, 200, layout({ title: '會員', body, nav: adminNav() }));
  });

  router.get('/admin/members/new', (req, res) => {
    sendHtml(res, 200, layout({ title: '新增會員', body: memberForm(), nav: adminNav() }));
  });

  router.post('/admin/members', async (req, res) => {
    const form = normalise(await readForm(req));
    const errors = validate(form);
    if (errors.length > 0) {
      return sendHtml(res, 400, layout({ title: '新增會員', body: memberForm(form, errors.join('；')), nav: adminNav() }));
    }

    const groupId = await resolveGroup(db, form.group);
    const result = await db.execute({
      sql: `INSERT INTO members (name, english_name, gender, phone, birthday_mmdd, group_id, status, note, fallback_code)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        form.name,
        form.english_name,
        form.gender,
        form.phone,
        form.birthday_mmdd,
        groupId,
        form.status,
        form.note,
        form.fallback_code,
      ],
    });

    await audit(db, 'admin', req.admin?.id ?? null, 'member.create', {
      id: Number(result.lastInsertRowid),
      name: form.name,
    });

    redirect(res, '/admin/members');
  });

  router.get('/admin/members/:id/edit', async (req, res, { params }) => {
    const memberRes = await db.execute({
      sql: `SELECT m.*, g.name AS group_name FROM members m
            LEFT JOIN groups g ON g.id = m.group_id WHERE m.id = ?`,
      args: [Number(params.id)],
    });
    const member = memberRes.rows?.[0] ?? null;

    if (!member) return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到會員</h1>', nav: adminNav() }));

    sendHtml(res, 200, layout({ title: '修改會員', body: memberForm(member), nav: adminNav() }));
  });

  router.post('/admin/members/:id', async (req, res, { params }) => {
    const id = Number(params.id);
    const existingRes = await db.execute({
      sql: 'SELECT id FROM members WHERE id = ?',
      args: [id],
    });
    if (!existingRes.rows?.[0]) {
      return sendHtml(res, 404, layout({ title: '找不到', body: '<h1>找不到會員</h1>', nav: adminNav() }));
    }

    const form = normalise(await readForm(req));
    const errors = validate(form);
    if (errors.length > 0) {
      return sendHtml(
        res,
        400,
        layout({ title: '修改會員', body: memberForm({ ...form, id }, errors.join('；')), nav: adminNav() }),
      );
    }

    const groupId = await resolveGroup(db, form.group);
    await db.execute({
      sql: `UPDATE members SET name = ?, english_name = ?, gender = ?, phone = ?, birthday_mmdd = ?,
            group_id = ?, status = ?, note = ?, fallback_code = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [
        form.name,
        form.english_name,
        form.gender,
        form.phone,
        form.birthday_mmdd,
        groupId,
        form.status,
        form.note,
        form.fallback_code,
        id,
      ],
    });

    await audit(db, 'admin', req.admin?.id ?? null, 'member.update', { id });

    redirect(res, '/admin/members');
  });

  router.post('/admin/members/:id/deactivate', async (req, res, { params }) => {
    const id = Number(params.id);
    await db.execute({
      sql: "UPDATE members SET status = 'inactive', updated_at = datetime('now') WHERE id = ?",
      args: [id],
    });
    await audit(db, 'admin', req.admin?.id ?? null, 'member.deactivate', { id });
    redirect(res, '/admin/members');
  });

  router.post('/admin/members/:id/activate', async (req, res, { params }) => {
    const id = Number(params.id);
    await db.execute({
      sql: "UPDATE members SET status = 'active', updated_at = datetime('now') WHERE id = ?",
      args: [id],
    });
    await audit(db, 'admin', req.admin?.id ?? null, 'member.activate', { id });
    redirect(res, '/admin/members');
  });
}

function normalise(form) {
  const text = (key) => {
    const value = String(form[key] ?? '').trim();
    return value === '' ? null : value;
  };
  return {
    id: form.id ? Number(form.id) : null,
    name: text('name') ?? '',
    english_name: text('english_name'),
    gender: text('gender'),
    phone: text('phone'),
    birthday_mmdd: text('birthday_mmdd'),
    group: text('group'),
    status: text('status') === 'inactive' ? 'inactive' : 'active',
    note: text('note'),
    fallback_code: text('fallback_code'),
  };
}

function validate(member) {
  const errors = [];
  if (!member.name) errors.push('姓名必填');
  if (member.birthday_mmdd && !/^\d{4}$/.test(member.birthday_mmdd)) {
    errors.push('生日必須是 4 位數字（MMDD），例如 0512');
  }
  if (member.fallback_code && !/^\d{4}$/.test(member.fallback_code)) {
    errors.push('替代驗證碼必須是 4 位數字');
  }
  if (member.phone && !/^[0-9+\-\s]{4,20}$/.test(member.phone)) {
    errors.push('電話格式不正確');
  }
  return errors;
}

async function resolveGroup(db, name) {
  if (!name) return null;
  const existingRes = await db.execute({
    sql: 'SELECT id FROM groups WHERE name = ?',
    args: [name],
  });
  const existing = existingRes.rows?.[0] ?? null;
  if (existing) return existing.id;

  const result = await db.execute({
    sql: 'INSERT INTO groups (name) VALUES (?)',
    args: [name],
  });
  return Number(result.lastInsertRowid);
}

function memberForm(member = {}, error = '') {
  const value = (key) => escapeHtml(member[key] ?? '');
  const groupName = member.group_name ?? member.group ?? '';

  return `
<h1>${member.id ? '修改會員' : '新增會員'}</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="${member.id ? `/admin/members/${member.id}` : '/admin/members'}">
  <label for="name">姓名 *</label>
  <input id="name" name="name" value="${value('name')}" required>

  <label for="english_name">英文名</label>
  <input id="english_name" name="english_name" value="${value('english_name')}">

  <label for="gender">性別</label>
  <select id="gender" name="gender">
    <option value="">未填</option>
    <option value="M" ${member.gender === 'M' ? 'selected' : ''}>男</option>
    <option value="F" ${member.gender === 'F' ? 'selected' : ''}>女</option>
  </select>

  <label for="phone">手機（用嚟驗證尾 4 位）</label>
  <input id="phone" name="phone" value="${value('phone')}" inputmode="tel">

  <label for="birthday_mmdd">生日 MMDD（4 位，例如 0512）</label>
  <input id="birthday_mmdd" name="birthday_mmdd" value="${value('birthday_mmdd')}" inputmode="numeric" maxlength="4">

  <label for="fallback_code">替代驗證碼（冇生日時用，4 位）</label>
  <input id="fallback_code" name="fallback_code" value="${value('fallback_code')}" inputmode="numeric" maxlength="4">

  <label for="group">組別 / 團契</label>
  <input id="group" name="group" value="${escapeHtml(groupName)}">

  <label for="status">狀態</label>
  <select id="status" name="status">
    <option value="active" ${member.status !== 'inactive' ? 'selected' : ''}>在籍</option>
    <option value="inactive" ${member.status === 'inactive' ? 'selected' : ''}>停用</option>
  </select>

  <label for="note">備註</label>
  <input id="note" name="note" value="${value('note')}">

  <button type="submit">儲存</button>
  <a class="button secondary" href="/admin/members">返回</a>
</form>
${
  member.id
    ? `<form method="post" action="/admin/members/${member.id}/${member.status === 'inactive' ? 'activate' : 'deactivate'}" style="margin-top:16px">
  <button class="danger" type="submit">${member.status === 'inactive' ? '重新啟用' : '停用會員'}</button>
</form>`
    : ''
}
`;
}

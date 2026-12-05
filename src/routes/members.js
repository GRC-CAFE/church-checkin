import { audit } from '../audit.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { readForm, redirect, sendHtml } from '../http.js';
import { adminNav, escapeHtml, layout } from '../views.js';

const LIST_SQL = `
SELECT m.*, g.name AS group_name
FROM members m LEFT JOIN groups g ON g.id = m.group_id
ORDER BY CASE m.status WHEN 'active' THEN 0 ELSE 1 END, m.name`;

export function registerMemberRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/members', async (req, res, { url, lang = DEFAULT_LANG }) => {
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

    const countText = q
      ? t(lang, 'membersSearchCount', { count: rows.length, q: escapeHtml(q) })
      : t(lang, 'membersCount', { count: rows.length });

    const body = `
<h1>${escapeHtml(t(lang, 'membersTitle'))}</h1>
<form method="get" action="/admin/members" class="search">
  <input name="q" value="${escapeHtml(q)}" placeholder="${escapeHtml(t(lang, 'searchMemberPlaceholder'))}">
  <button type="submit">${escapeHtml(t(lang, 'search'))}</button>
</form>
<p>
  <a class="button" href="/admin/members/new">${escapeHtml(t(lang, 'addMember'))}</a>
  <a class="button secondary" href="/admin/members/import">${escapeHtml(t(lang, 'importCsv'))}</a>
  <a class="button secondary" href="/admin/members/export.csv">${escapeHtml(t(lang, 'exportMembersCsv'))}</a>
</p>
<p class="muted">${countText}</p>
${
  rows.length === 0
    ? `<p class="notice">${escapeHtml(t(lang, 'noMembersNotice'))}</p>`
    : `<table>
<thead><tr><th>${escapeHtml(t(lang, 'name'))}</th><th>${escapeHtml(t(lang, 'phone'))}</th><th>${escapeHtml(t(lang, 'birthday'))}</th><th>${escapeHtml(t(lang, 'group'))}</th><th>${escapeHtml(t(lang, 'status'))}</th><th></th></tr></thead>
<tbody>
${rows
  .map(
    (m) => `<tr>
  <td>${escapeHtml(m.name)}${m.english_name ? `<br><span class="muted">${escapeHtml(m.english_name)}</span>` : ''}</td>
  <td>${escapeHtml(m.phone ?? '')}</td>
  <td>${escapeHtml(m.birthday_mmdd ?? '')}</td>
  <td>${escapeHtml(m.group_name ?? '')}</td>
  <td>${m.status === 'active' ? escapeHtml(t(lang, 'activeStatus')) : escapeHtml(t(lang, 'inactiveStatus'))}</td>
  <td><a href="/admin/members/${m.id}/edit">${escapeHtml(t(lang, 'edit'))}</a> · <a href="/admin/members/${m.id}/history">${escapeHtml(t(lang, 'history'))}</a></td>
</tr>`,
  )
  .join('')}
</tbody></table>`
}
`;
    sendHtml(res, 200, layout({ title: t(lang, 'membersTitle'), body, nav: adminNav(lang), lang }));
  });

  router.get('/admin/members/new', (req, res, { lang = DEFAULT_LANG }) => {
    sendHtml(
      res,
      200,
      layout({ title: t(lang, 'newMemberTitle'), body: memberForm({}, '', lang), nav: adminNav(lang), lang }),
    );
  });

  router.post('/admin/members', async (req, res, { lang = DEFAULT_LANG }) => {
    const form = normalise(await readForm(req));
    const errors = validate(form, lang);
    if (errors.length > 0) {
      return sendHtml(
        res,
        400,
        layout({
          title: t(lang, 'newMemberTitle'),
          body: memberForm(form, errors.join(lang === 'en' ? '; ' : '；'), lang),
          nav: adminNav(lang),
          lang,
        }),
      );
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

  router.get('/admin/members/:id/edit', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const memberRes = await db.execute({
      sql: `SELECT m.*, g.name AS group_name FROM members m
            LEFT JOIN groups g ON g.id = m.group_id WHERE m.id = ?`,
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

    sendHtml(
      res,
      200,
      layout({ title: t(lang, 'editMemberTitle'), body: memberForm(member, '', lang), nav: adminNav(lang), lang }),
    );
  });

  router.post('/admin/members/:id', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const id = Number(params.id);
    const existingRes = await db.execute({
      sql: 'SELECT id FROM members WHERE id = ?',
      args: [id],
    });
    if (!existingRes.rows?.[0]) {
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

    const form = normalise(await readForm(req));
    const errors = validate(form, lang);
    if (errors.length > 0) {
      return sendHtml(
        res,
        400,
        layout({
          title: t(lang, 'editMemberTitle'),
          body: memberForm({ ...form, id }, errors.join(lang === 'en' ? '; ' : '；'), lang),
          nav: adminNav(lang),
          lang,
        }),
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

function validate(member, lang = DEFAULT_LANG) {
  const errors = [];
  if (!member.name) errors.push(t(lang, 'nameRequired'));
  if (member.birthday_mmdd && !/^\d{4}$/.test(member.birthday_mmdd)) {
    errors.push(t(lang, 'invalidBirthday'));
  }
  if (member.fallback_code && !/^\d{4}$/.test(member.fallback_code)) {
    errors.push(t(lang, 'invalidFallbackCode'));
  }
  if (member.phone && !/^[0-9+\-\s]{4,20}$/.test(member.phone)) {
    errors.push(t(lang, 'invalidPhone'));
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

function memberForm(member = {}, error = '', lang = DEFAULT_LANG) {
  const value = (key) => escapeHtml(member[key] ?? '');
  const groupName = member.group_name ?? member.group ?? '';

  return `
<h1>${escapeHtml(member.id ? t(lang, 'editMemberTitle') : t(lang, 'newMemberTitle'))}</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="${member.id ? `/admin/members/${member.id}` : '/admin/members'}">
  <label for="name">${escapeHtml(t(lang, 'nameLabel'))}</label>
  <input id="name" name="name" value="${value('name')}" required>

  <label for="english_name">${escapeHtml(t(lang, 'englishNameLabel'))}</label>
  <input id="english_name" name="english_name" value="${value('english_name')}">

  <label for="gender">${escapeHtml(t(lang, 'genderLabel'))}</label>
  <select id="gender" name="gender">
    <option value="">${escapeHtml(t(lang, 'unspecified'))}</option>
    <option value="M" ${member.gender === 'M' ? 'selected' : ''}>${escapeHtml(t(lang, 'male'))}</option>
    <option value="F" ${member.gender === 'F' ? 'selected' : ''}>${escapeHtml(t(lang, 'female'))}</option>
  </select>

  <label for="phone">${escapeHtml(t(lang, 'phoneLabel'))}</label>
  <input id="phone" name="phone" value="${value('phone')}" inputmode="tel">

  <label for="birthday_mmdd">${escapeHtml(t(lang, 'birthdayLabel'))}</label>
  <input id="birthday_mmdd" name="birthday_mmdd" value="${value('birthday_mmdd')}" inputmode="numeric" maxlength="4">

  <label for="fallback_code">${escapeHtml(t(lang, 'fallbackCodeLabel'))}</label>
  <input id="fallback_code" name="fallback_code" value="${value('fallback_code')}" inputmode="numeric" maxlength="4">

  <label for="group">${escapeHtml(t(lang, 'groupLabel'))}</label>
  <input id="group" name="group" value="${escapeHtml(groupName)}">

  <label for="status">${escapeHtml(t(lang, 'statusLabel'))}</label>
  <select id="status" name="status">
    <option value="active" ${member.status !== 'inactive' ? 'selected' : ''}>${escapeHtml(t(lang, 'activeStatus'))}</option>
    <option value="inactive" ${member.status === 'inactive' ? 'selected' : ''}>${escapeHtml(t(lang, 'inactiveStatus'))}</option>
  </select>

  <label for="note">${escapeHtml(t(lang, 'noteLabel'))}</label>
  <input id="note" name="note" value="${value('note')}">

  <button type="submit">${escapeHtml(t(lang, 'save'))}</button>
  <a class="button secondary" href="/admin/members">${escapeHtml(t(lang, 'back'))}</a>
</form>
${
  member.id
    ? `<form method="post" action="/admin/members/${member.id}/${member.status === 'inactive' ? 'activate' : 'deactivate'}" style="margin-top:16px">
  <button class="danger" type="submit">${escapeHtml(member.status === 'inactive' ? t(lang, 'activateMember') : t(lang, 'deactivateMember'))}</button>
</form>`
    : ''
}
`;
}

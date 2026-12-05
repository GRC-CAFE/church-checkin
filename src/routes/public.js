import { boundMembers, bindMember, ensureDevice, isBound, readDevice } from '../device.js';
import { isSecureRequest, readForm, sendHtml } from '../http.js';
import { clearFailures, hit, isLocked, recordFailure } from '../ratelimit.js';
import { checkFactors, describeRequirements } from '../verify.js';
import { escapeHtml } from '../views.js';

export function registerPublicRoutes(router, ctx) {
  const { db, config } = ctx;

  router.get('/c/:code', async (req, res, { params }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res);

    const device = await readDevice(req, db);
    const bound = device ? await boundMembers(db, device.id) : [];
    const membersRes = await db.execute(
      "SELECT id, name, english_name FROM members WHERE status = 'active' ORDER BY name",
    );
    const members = membersRes.rows ?? [];

    const body = `
<h1>${escapeHtml(session.title || typeLabel(session.type))}</h1>
<p class="muted">${escapeHtml(session.service_date)}</p>

${
  bound.length > 0
    ? `<div class="card">
  <p>你好，<strong>${bound.map((m) => escapeHtml(m.name)).join('、')}</strong></p>
  <form method="post" action="/c/${escapeHtml(session.code)}/quick">
    <button type="submit">一按點名</button>
  </form>
</div>`
    : ''
}

<h2>${bound.length > 0 ? '為其他人點名' : '請選擇你的名字'}</h2>
<input id="search" placeholder="搜尋姓名" autocomplete="off" style="margin-bottom:12px">
<div id="list">
${members
  .map(
    (m) => `<a class="member" href="/c/${escapeHtml(session.code)}/m/${m.id}"
      data-name="${escapeHtml(`${m.name} ${m.english_name ?? ''}`.trim())}">
  <span>${escapeHtml(m.name)}</span>
  ${m.english_name ? `<span class="muted">${escapeHtml(m.english_name)}</span>` : ''}
  ${bound.some((b) => b.id === m.id) ? '<span class="badge">已綁定</span>' : ''}
</a>`,
  )
  .join('')}
</div>
${
  members.length === 0
    ? '<p class="notice">名單未有會員，請聯絡幹事。</p>'
    : `<script>
var search = document.getElementById('search');
search.addEventListener('input', function () {
  var q = search.value.trim().toLowerCase();
  var items = document.querySelectorAll('#list .member');
  for (var i = 0; i < items.length; i += 1) {
    var name = (items[i].getAttribute('data-name') || '').toLowerCase();
    items[i].style.display = q === '' || name.indexOf(q) !== -1 ? 'flex' : 'none';
  }
});
</script>`
}
`;
    sendHtml(res, 200, publicLayout({ title: '點名', body }));
  });

  router.get('/c/:code/m/:memberId', async (req, res, { params }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res);

    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(params.memberId)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) return forbidden(res);

    const device = await readDevice(req, db);
    if (device && (await isBound(db, device.id, member.id))) {
      const body = `
<h1>${escapeHtml(member.name)}</h1>
<p>呢部手機已綁定，確認點名？</p>
<form method="post" action="/c/${escapeHtml(session.code)}/checkin">
  <input type="hidden" name="member_id" value="${member.id}">
  <button type="submit">確認點名</button>
  <a class="button secondary" href="/c/${escapeHtml(session.code)}">返回名單</a>
</form>
`;
      return sendHtml(res, 200, publicLayout({ title: '確認點名', body }));
    }

    const requirements = describeRequirements(member);
    if (!requirements) {
      return sendHtml(
        res,
        200,
        publicLayout({
          title: '無法驗證',
          body: `<h1>${escapeHtml(member.name)}</h1>
<div class="error">未有足夠驗證資料，請聯絡幹事幫你點名。</div>
<a class="button" href="/c/${escapeHtml(session.code)}">返回名單</a>`,
        }),
      );
    }

    return sendHtml(
      res,
      200,
      publicLayout({
        title: '驗證',
        body: verifyForm(session.code, member, requirements, ''),
      }),
    );
  });

  router.post('/c/:code/verify', async (req, res, { params }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res);

    const ip = req.socket?.remoteAddress ?? 'unknown';
    if (!hit(`ip:${ip}`, { max: 20, windowMs: 10 * 60 * 1000 }).allowed) {
      return tooMany(res);
    }

    const form = await readForm(req);
    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(form.member_id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) return forbidden(res);

    const key = `member:${member.id}`;
    if (isLocked(key)) {
      return sendHtml(
        res,
        429,
        publicLayout({
          title: '暫時鎖定',
          body: `<h1>嘗試次數過多</h1><div class="error">請 15 分鐘後再試，或聯絡幹事。</div>
<a class="button" href="/c/${escapeHtml(session.code)}">返回名單</a>`,
        }),
      );
    }

    const result = checkFactors(member, { primary: form.primary, secondary: form.secondary });
    if (!result.ok) {
      recordFailure(key);
      const requirements = describeRequirements(member) ?? { primary: '驗證碼', secondary: null };
      return sendHtml(
        res,
        401,
        publicLayout({
          title: '驗證失敗',
          body: verifyForm(session.code, member, requirements, '資料不正確，請再試一次。'),
        }),
      );
    }

    clearFailures(key);

    const device = await ensureDevice(req, res, db, isSecureRequest(req) || config.secureCookies);
    await bindMember(db, device.id, member.id);

    const created = await checkIn(db, session.id, member.id, 'self', device.id);
    return sendHtml(res, 200, successPage(session, [member.name], created));
  });

  router.post('/c/:code/checkin', async (req, res, { params }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res);

    const form = await readForm(req);
    const device = await readDevice(req, db);
    if (!device) return forbidden(res);

    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(form.member_id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member || !(await isBound(db, device.id, member.id))) return forbidden(res);

    const created = await checkIn(db, session.id, member.id, 'self', device.id);
    return sendHtml(res, 200, successPage(session, [member.name], created));
  });

  router.post('/c/:code/quick', async (req, res, { params }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res);

    const device = await readDevice(req, db);
    if (!device) return forbidden(res);

    const members = await boundMembers(db, device.id);
    if (members.length === 0) return forbidden(res);

    const created = [];
    for (const m of members) {
      created.push({
        name: m.name,
        created: await checkIn(db, session.id, m.id, 'self', device.id),
      });
    }

    return sendHtml(
      res,
      200,
      successPage(
        session,
        created.map((c) => c.name),
        created.some((c) => c.created),
      ),
    );
  });
}

async function openSession(db, code) {
  if (typeof code !== 'string' || code.length !== 6) return null;
  const res = await db.execute({
    sql: "SELECT * FROM sessions WHERE code = ? AND status = 'open'",
    args: [code],
  });
  return res.rows?.[0] ?? null;
}

async function checkIn(db, sessionId, memberId, method, deviceId) {
  const result = await db.execute({
    sql: `INSERT OR IGNORE INTO attendance (session_id, member_id, method, device_id)
          VALUES (?, ?, ?, ?)`,
    args: [sessionId, memberId, method, deviceId ?? null],
  });
  return Number(result.rowsAffected ?? 0) > 0;
}

function verifyForm(code, member, requirements, error) {
  return `
<h1>${escapeHtml(member.name)}</h1>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="/c/${escapeHtml(code)}/verify">
  <input type="hidden" name="member_id" value="${member.id}">
  <label for="primary">${escapeHtml(requirements.primary)}</label>
  <input id="primary" name="primary" inputmode="numeric" autocomplete="off" maxlength="4" required>
  ${
    requirements.secondary
      ? `<label for="secondary">${escapeHtml(requirements.secondary)}</label>
  <input id="secondary" name="secondary" inputmode="numeric" autocomplete="off" maxlength="4">`
      : ''
  }
  <button type="submit">驗證並點名</button>
  <a class="button secondary" href="/c/${escapeHtml(code)}">返回名單</a>
</form>
<p class="muted">首次使用需要驗證，之後同一部手機會記住。</p>
`;
}

function successPage(session, names, createdAny) {
  return publicLayout({
    title: '點名成功',
    body: `<h1>${createdAny ? '點名成功' : '已經點名'}</h1>
<div class="notice">
  ${escapeHtml(names.join('、'))}<br>
  <span class="muted">${escapeHtml(session.title || typeLabel(session.type))} ${escapeHtml(session.service_date)}</span>
</div>
<a class="button" href="/c/${escapeHtml(session.code)}">返回名單</a>`,
  });
}

function tooMany(res) {
  return sendHtml(
    res,
    429,
    publicLayout({
      title: '請稍後再試',
      body: `<h1>嘗試次數過多</h1><div class="error">請稍後再試，或聯絡幹事。</div>`,
    }),
  );
}

function forbidden(res) {
  return sendHtml(
    res,
    403,
    publicLayout({
      title: '無法點名',
      body: `<h1>無法點名</h1>
<div class="error">QR code 無效或已過期，請重新掃描或聯絡幹事。</div>`,
    }),
  );
}

function typeLabel(type) {
  return (
    { worship: '主日崇拜', prayer: '祈禱會', bible_study: '查經班', other: '聚會' }[type] ?? '聚會'
  );
}

function publicLayout({ title, body }) {
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
* { box-sizing: border-box; }
body { margin:0; font-family:-apple-system,"PingFang TC","Microsoft JhengHei",system-ui,sans-serif;
  font-size:20px; line-height:1.5; background:#f6f6f4; color:#1a1a1a; }
main { max-width:560px; margin:0 auto; padding:20px 16px 60px; }
h1 { font-size:1.7rem; margin:0 0 8px; }
h2 { font-size:1.15rem; margin:26px 0 10px; }
.muted { color:#666; }
.card { background:#fff; padding:16px; border-radius:12px; margin:16px 0; }
.member { display:flex; align-items:center; gap:10px; background:#fff; padding:16px;
  margin-bottom:8px; border-radius:10px; text-decoration:none; color:#1a1a1a; font-weight:600; }
.member .muted { font-weight:400; font-size:0.9rem; }
.badge { margin-left:auto; font-size:0.8rem; background:#e8f2ea; color:#1f4d2f; padding:4px 8px; border-radius:999px; }
input { width:100%; padding:14px; font-size:20px; border:1px solid #c9c9c4; border-radius:10px; }
label { display:block; margin:14px 0 6px; font-weight:600; }
button, .button { display:inline-block; margin-top:16px; padding:16px 24px; min-height:52px;
  font-size:20px; font-weight:700; color:#fff; background:#1f6b3d; border:0; border-radius:10px;
  cursor:pointer; text-decoration:none; }
button.secondary, .button.secondary { background:#566; }
.error { background:#fde8e8; color:#8a1f1f; padding:14px; border-radius:10px; margin:12px 0; }
.notice { background:#e8f2ea; color:#1f4d2f; padding:16px; border-radius:10px; margin:12px 0; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

import { boundMembers, bindMember, ensureDevice, isBound, readDevice } from '../device.js';
import { DEFAULT_LANG, t } from '../i18n.js';
import { isSecureRequest, readForm, sendHtml } from '../http.js';
import { clearFailures, hit, isLocked, recordFailure } from '../ratelimit.js';
import { checkFactors, describeRequirements } from '../verify.js';
import { escapeHtml, langSwitcher } from '../views.js';

export function registerPublicRoutes(router, ctx) {
  const { db, config } = ctx;

  router.get('/c/:code', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res, lang);

    const device = await readDevice(req, db);
    const bound = device ? await boundMembers(db, device.id) : [];
    const membersRes = await db.execute(
      "SELECT id, name, english_name FROM members WHERE status = 'active' ORDER BY name",
    );
    const members = membersRes.rows ?? [];
    const sep = lang === 'en' ? ', ' : '、';

    const body = `
<h1>${escapeHtml(session.title || typeLabel(session.type, lang))}</h1>
<p class="muted">${escapeHtml(session.service_date)}</p>

${
  bound.length > 0
    ? `<div class="card">
  <p>${t(lang, 'greetingBound', { names: bound.map((m) => escapeHtml(m.name)).join(sep) })}</p>
  <form method="post" action="/c/${escapeHtml(session.code)}/quick">
    <button type="submit">${escapeHtml(t(lang, 'quickCheckinBtn'))}</button>
  </form>
</div>`
    : ''
}

<h2>${escapeHtml(bound.length > 0 ? t(lang, 'checkinForOthers') : t(lang, 'selectYourName'))}</h2>
<input id="search" placeholder="${escapeHtml(t(lang, 'searchNamePlaceholder'))}" autocomplete="off" style="margin-bottom:12px">
<div id="list">
${members
  .map(
    (m) => `<a class="member" href="/c/${escapeHtml(session.code)}/m/${m.id}"
      data-name="${escapeHtml(`${m.name} ${m.english_name ?? ''}`.trim())}">
  <span>${escapeHtml(m.name)}</span>
  ${m.english_name ? `<span class="muted">${escapeHtml(m.english_name)}</span>` : ''}
  ${bound.some((b) => b.id === m.id) ? `<span class="badge">${escapeHtml(t(lang, 'boundBadge'))}</span>` : ''}
</a>`,
  )
  .join('')}
</div>
${
  members.length === 0
    ? `<p class="notice">${escapeHtml(t(lang, 'emptyRosterNotice'))}</p>`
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
    sendHtml(res, 200, publicLayout({ title: t(lang, 'publicCheckinTitle'), body, lang }));
  });

  router.get('/c/:code/m/:memberId', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res, lang);

    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(params.memberId)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) return forbidden(res, lang);

    const device = await readDevice(req, db);
    if (device && (await isBound(db, device.id, member.id))) {
      const body = `
<h1>${escapeHtml(member.name)}</h1>
<p>${escapeHtml(t(lang, 'deviceAlreadyBoundAsk'))}</p>
<form method="post" action="/c/${escapeHtml(session.code)}/checkin">
  <input type="hidden" name="member_id" value="${member.id}">
  <button type="submit">${escapeHtml(t(lang, 'confirmCheckinBtn'))}</button>
  <a class="button secondary" href="/c/${escapeHtml(session.code)}">${escapeHtml(t(lang, 'backToList'))}</a>
</form>
`;
      return sendHtml(res, 200, publicLayout({ title: t(lang, 'confirmCheckinTitle'), body, lang }));
    }

    const requirements = describeRequirements(member);
    if (!requirements) {
      return sendHtml(
        res,
        200,
        publicLayout({
          title: t(lang, 'cannotVerifyTitle'),
          body: `<h1>${escapeHtml(member.name)}</h1>
<div class="error">${escapeHtml(t(lang, 'missingVerifyData'))}</div>
<a class="button" href="/c/${escapeHtml(session.code)}">${escapeHtml(t(lang, 'backToList'))}</a>`,
          lang,
        }),
      );
    }

    return sendHtml(
      res,
      200,
      publicLayout({
        title: t(lang, 'verifyTitle'),
        body: verifyForm(session.code, member, requirements, '', lang),
        lang,
      }),
    );
  });

  router.post('/c/:code/verify', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res, lang);

    const ip = req.socket?.remoteAddress ?? 'unknown';
    if (!hit(`ip:${ip}`, { max: 20, windowMs: 10 * 60 * 1000 }).allowed) {
      return tooMany(res, lang);
    }

    const form = await readForm(req);
    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(form.member_id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member) return forbidden(res, lang);

    const key = `member:${member.id}`;
    if (isLocked(key)) {
      return sendHtml(
        res,
        429,
        publicLayout({
          title: t(lang, 'tooManyAttemptsTitle'),
          body: `<h1>${escapeHtml(t(lang, 'tooManyAttemptsTitle'))}</h1><div class="error">${escapeHtml(t(lang, 'locked15MinError'))}</div>
<a class="button" href="/c/${escapeHtml(session.code)}">${escapeHtml(t(lang, 'backToList'))}</a>`,
          lang,
        }),
      );
    }

    const result = checkFactors(member, { primary: form.primary, secondary: form.secondary });
    if (!result.ok) {
      recordFailure(key);
      const requirements = describeRequirements(member) ?? {
        primary: t(lang, 'verifyCodeFallback'),
        secondary: null,
      };
      return sendHtml(
        res,
        401,
        publicLayout({
          title: t(lang, 'verifyFailedTitle'),
          body: verifyForm(session.code, member, requirements, t(lang, 'invalidFactorError'), lang),
          lang,
        }),
      );
    }

    clearFailures(key);

    const device = await ensureDevice(req, res, db, isSecureRequest(req) || config.secureCookies);
    await bindMember(db, device.id, member.id);

    const created = await checkIn(db, session.id, member.id, 'self', device.id);
    return sendHtml(res, 200, successPage(session, [member.name], created, lang));
  });

  router.post('/c/:code/checkin', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res, lang);

    const form = await readForm(req);
    const device = await readDevice(req, db);
    if (!device) return forbidden(res, lang);

    const memberRes = await db.execute({
      sql: "SELECT * FROM members WHERE id = ? AND status = 'active'",
      args: [Number(form.member_id)],
    });
    const member = memberRes.rows?.[0] ?? null;
    if (!member || !(await isBound(db, device.id, member.id))) return forbidden(res, lang);

    const created = await checkIn(db, session.id, member.id, 'self', device.id);
    return sendHtml(res, 200, successPage(session, [member.name], created, lang));
  });

  router.post('/c/:code/quick', async (req, res, { params, lang = DEFAULT_LANG }) => {
    const session = await openSession(db, params.code);
    if (!session) return forbidden(res, lang);

    const device = await readDevice(req, db);
    if (!device) return forbidden(res, lang);

    const members = await boundMembers(db, device.id);
    if (members.length === 0) return forbidden(res, lang);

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
        lang,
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

function verifyForm(code, member, requirements, error, lang = DEFAULT_LANG) {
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
  <button type="submit">${escapeHtml(t(lang, 'verifyAndCheckinBtn'))}</button>
  <a class="button secondary" href="/c/${escapeHtml(code)}">${escapeHtml(t(lang, 'backToList'))}</a>
</form>
<p class="muted">${escapeHtml(t(lang, 'firstTimeVerifyHint'))}</p>
`;
}

function successPage(session, names, createdAny, lang = DEFAULT_LANG) {
  const sep = lang === 'en' ? ', ' : '、';
  return publicLayout({
    title: t(lang, 'checkinSuccessTitle'),
    body: `<h1>${escapeHtml(createdAny ? t(lang, 'checkinSuccessTitle') : t(lang, 'alreadyCheckedInTitle'))}</h1>
<div class="notice">
  ${escapeHtml(names.join(sep))}<br>
  <span class="muted">${escapeHtml(session.title || typeLabel(session.type, lang))} ${escapeHtml(session.service_date)}</span>
</div>
<a class="button" href="/c/${escapeHtml(session.code)}">${escapeHtml(t(lang, 'backToList'))}</a>`,
    lang,
  });
}

function tooMany(res, lang = DEFAULT_LANG) {
  return sendHtml(
    res,
    429,
    publicLayout({
      title: t(lang, 'tooManyAttemptsTitle'),
      body: `<h1>${escapeHtml(t(lang, 'tooManyAttemptsTitle'))}</h1><div class="error">${escapeHtml(t(lang, 'tryLaterError'))}</div>`,
      lang,
    }),
  );
}

function forbidden(res, lang = DEFAULT_LANG) {
  return sendHtml(
    res,
    403,
    publicLayout({
      title: t(lang, 'cannotCheckinTitle'),
      body: `<h1>${escapeHtml(t(lang, 'cannotCheckinTitle'))}</h1>
<div class="error">${escapeHtml(t(lang, 'invalidQrError'))}</div>`,
      lang,
    }),
  );
}

function typeLabel(type, lang = DEFAULT_LANG) {
  const map = {
    worship: t(lang, 'sessionTypeWorship'),
    prayer: t(lang, 'sessionTypePrayer'),
    bible_study: t(lang, 'sessionTypeBibleStudy'),
    other: t(lang, 'sessionTypeGathering'),
  };
  return map[type] ?? t(lang, 'sessionTypeGathering');
}

function publicLayout({ title, body, lang = DEFAULT_LANG }) {
  const htmlLang = lang === 'en' ? 'en' : 'zh-Hans';
  return `<!doctype html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
* { box-sizing: border-box; }
body { margin:0; font-family:-apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;
  font-size:20px; line-height:1.5; background:#f6f6f4; color:#1a1a1a; }
.top-bar { max-width:560px; margin:12px auto 0; padding:0 16px; display:flex; justify-content:flex-end; }
.lang-switch { display:flex; gap:8px; align-items:center; }
.lang-switch a { font-size:15px; padding:4px 10px; border-radius:6px; text-decoration:none;
  color:#1f3d2b; border:1px solid #c9c9c4; background:#fff; font-weight:600; }
.lang-switch a.active { background:#1f6b3d; border-color:#1f6b3d; color:#fff; }
main { max-width:560px; margin:0 auto; padding:12px 16px 60px; }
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
<body>
<div class="top-bar">${langSwitcher(lang)}</div>
<main>${body}</main>
</body>
</html>`;
}

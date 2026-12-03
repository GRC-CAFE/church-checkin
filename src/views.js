export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif;
  font-size: 19px;
  line-height: 1.55;
  color: #1a1a1a;
  background: #f6f6f4;
}
header {
  background: #1f3d2b; color: #fff; padding: 12px 16px;
  display: flex; gap: 16px; align-items: center; flex-wrap: wrap;
}
header a { color: #fff; text-decoration: none; font-weight: 600; }
main { max-width: 860px; margin: 0 auto; padding: 20px 16px 60px; }
h1 { font-size: 1.6rem; margin: 0 0 16px; }
h2 { font-size: 1.25rem; margin: 24px 0 12px; }
table { width: 100%; border-collapse: collapse; background: #fff; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e3e3df; }
th { background: #eef1ec; font-size: 0.95rem; }
form { background: #fff; padding: 16px; border-radius: 10px; }
label { display: block; margin: 10px 0 4px; font-weight: 600; }
input, select, textarea {
  width: 100%; padding: 12px; font-size: 19px; border: 1px solid #c9c9c4; border-radius: 8px;
}
button, .button {
  display: inline-block; margin-top: 14px; padding: 14px 22px; min-height: 48px;
  font-size: 19px; font-weight: 700; color: #fff; background: #1f6b3d;
  border: 0; border-radius: 10px; cursor: pointer; text-decoration: none;
}
button.secondary { background: #566; }
button.danger { background: #a12c2c; }
.error { background: #fde8e8; color: #8a1f1f; padding: 12px; border-radius: 8px; margin-bottom: 12px; }
.notice { background: #e8f2ea; color: #1f4d2f; padding: 12px; border-radius: 8px; margin-bottom: 12px; }
.muted { color: #666; }
.search { display: flex; gap: 10px; align-items: flex-end; margin-bottom: 14px; }
.search input { flex: 1; }
.big { font-size: 2.4rem; font-weight: 800; }
`;

export function layout({ title, body, nav = null }) {
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
${nav ? `<header>${nav}</header>` : ''}
<main>${body}</main>
</body>
</html>`;
}

export function adminNav() {
  return `
<a href="/admin">首頁</a>
<a href="/admin/members">會員</a>
<a href="/admin/sessions">聚會</a>
<a href="/admin/stats">統計</a>
<a href="/admin/devices">裝置</a>
<form method="post" action="/admin/logout" style="margin:0">
  <button class="secondary" style="margin:0;padding:8px 14px;min-height:0;font-size:16px">登出</button>
</form>`;
}

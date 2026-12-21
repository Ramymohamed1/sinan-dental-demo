'use strict';
/**
 * Server-rendered pages. Plain semantic HTML with the structure exposed and only
 * enough CSS to be readable: the visual pass happens later, in the clinic's own
 * language.
 */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BASE_CSS = `
:root{--ink:#111;--muted:#5b5b5b;--line:#dcdcd8;--surface:#f6f6f5;--clay:#9e4b2c;--ok:#1f6b3a;--warn:#8a5a00;--bad:#a12a1f}
*{box-sizing:border-box}
body{margin:0;font-family:"Noto Sans Arabic","Segoe UI",system-ui,sans-serif;color:var(--ink);background:#fff;line-height:1.65}
main{max-width:960px;margin:0 auto;padding:24px 18px 64px}
h1{font-size:24px;margin:0 0 4px}
h2{font-size:19px;margin:28px 0 8px}
h3{font-size:16px;margin:20px 0 6px}
p{margin:6px 0}
a{color:var(--ink)}
table{border-collapse:collapse;width:100%;margin:10px 0}
th,td{text-align:right;border-bottom:1px solid var(--line);padding:8px 6px;vertical-align:top;font-size:14px}
th{background:var(--surface);font-weight:600}
.muted{color:var(--muted)}
.num{font-variant-numeric:tabular-nums}
.badge{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:12px;background:var(--surface)}
.badge.ok{color:var(--ok);border-color:var(--ok)}
.badge.warn{color:var(--warn);border-color:var(--warn)}
.badge.bad{color:var(--bad);border-color:var(--bad)}
.card{border:1px solid var(--line);border-radius:10px;padding:16px;margin:14px 0}
.row{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
.btn{display:inline-block;background:var(--ink);color:#fff;border:1px solid var(--ink);border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer;text-decoration:none}
.btn.ghost{background:#fff;color:var(--ink)}
.btn.danger{background:var(--bad);border-color:var(--bad)}
label{display:block;font-size:13px;margin:10px 0 4px}
input,select,textarea{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;background:#fff}
.error{border:1px solid var(--bad);background:#fdf1ef;color:var(--bad);border-radius:8px;padding:10px 12px;margin:12px 0}
.notice{border:1px solid var(--ok);background:#f0f7f2;color:var(--ok);border-radius:8px;padding:10px 12px;margin:12px 0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:10px 0}
dt{color:var(--muted);font-size:13px}
dd{margin:0}
.teeth{display:grid;grid-template-columns:repeat(16,1fr);gap:4px;margin:10px 0}
.tooth{border:1px solid var(--line);border-radius:6px;padding:6px 2px;text-align:center;font-size:11px}
.tooth b{display:block;font-size:12px}
.tooth[data-c="caries"]{background:#fdf1ef;border-color:var(--bad)}
.tooth[data-c="filled"]{background:#eef4fb;border-color:#2b5f9e}
.tooth[data-c="crown"]{background:#f6f0fb;border-color:#6b3fa0}
.tooth[data-c="implant"]{background:#eef7f1;border-color:var(--ok)}
.tooth[data-c="rct"]{background:#fbf6ea;border-color:var(--warn)}
.tooth[data-c="missing"]{background:#f0f0ef;border-color:#999;text-decoration:line-through}
.tooth[data-c="watch"]{background:#f7f7f6;border-color:#aaa}
footer{border-top:1px solid var(--line);margin-top:40px;padding:16px 18px;color:var(--muted);font-size:12px}
`;

function page({ title, body, staff = null, csrfToken = null }) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · سنان</title>
<style>${BASE_CSS}</style>
</head>
<body>
<main>
${staff ? `<div class="row muted" style="justify-content:space-between"><span>${esc(staff.nameAr)} · ${esc(staff.role)}</span><span><a href="/staff/agenda">الأجندة</a> · <a href="/staff/logout">خروج</a></span></div>` : ''}
${body}
</main>
<footer>موقع تجريبي: بيانات عرض فقط. مفيش فلوس حقيقية ومفيش مزود دفع حقيقي.${csrfToken ? ` <span hidden data-csrf="${esc(csrfToken)}"></span>` : ''}</footer>
</body>
</html>`;
}

module.exports = { esc, page, BASE_CSS };

'use strict';
/**
 * Server-rendered pages. The patient pages carry the clinic site's own design:
 * they link the site's stylesheet (served from /assets/) and add only the few
 * rules the site has no use for - definition lists, tables, the tooth chart.
 * The staff pages share the same shell and palette.
 */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The site writes Latin numerals everywhere; the API's display strings use Arabic-Indic. */
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function latin(value) {
  return String(value ?? '').replace(/[٠-٩]/g, (c) => String(AR_DIGITS.indexOf(c)));
}

/** Money: integer piasters in, "180" plus the unit out, never a currency symbol blob. */
function egp(piasters) {
  const v = (Number(piasters) || 0) / 100;
  return latin(v % 1 === 0 ? String(v) : v.toFixed(2));
}

const PAGE_CSS = `
.pg{background:var(--bg);min-height:100vh}
.pwrap{max-width:720px;margin:0 auto;padding:14px 14px 40px}
.pbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 2px 14px}
.pbar .b1{display:flex;align-items:center;gap:8px;font-weight:800;color:var(--navy);font-size:16px}
.pbar .dot{width:26px;height:26px;border-radius:9px;background:var(--sky);display:grid;place-items:center;color:var(--blue)}
.pbar .b2{font-size:10.5px;font-weight:700;color:var(--mute-2);background:#fff;border:1px solid var(--line);
  border-radius:999px;padding:4px 10px}
.pcard{background:#fff;border:1px solid var(--line);border-radius:18px;padding:15px 15px 16px;margin-top:12px;
  box-shadow:0 6px 18px rgba(11,47,94,.05)}
.pcard h2{font-size:13.5px;font-weight:800;color:var(--navy);margin:0 0 10px}
.pcard .hint{font-size:11px;color:var(--mute-2);line-height:1.7;margin-top:8px}
.pstate{display:flex;gap:11px;align-items:flex-start;border-radius:18px;padding:15px;margin-top:4px;
  border:1px solid var(--line);background:#fff;box-shadow:0 8px 22px rgba(11,47,94,.06)}
.pstate .ic{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;flex:none;background:var(--sky);color:var(--blue)}
.pstate .ic svg{width:19px;height:19px}
.pstate .lab{font-size:15px;font-weight:800;color:var(--navy);line-height:1.35}
.pstate .sen{font-size:12px;color:var(--mute);line-height:1.75;margin-top:3px}
.pstate.ok{background:#F3FBF7;border-color:#C7EBD8}.pstate.ok .ic{background:#E3F6EC;color:#177A4C}
.pstate.warn{background:#FFFBF1;border-color:#F3E2BC}.pstate.warn .ic{background:#FDF3DC;color:#8A5A00}
.pstate.bad{background:#FDF4F2;border-color:#F4D3CC}.pstate.bad .ic{background:#FBE7E3;color:#A8331F}
.ph1{font-size:22px;font-weight:800;color:var(--navy);line-height:1.3;margin:16px 2px 4px}
.psub{font-size:12.5px;color:var(--mute);margin:0 2px 4px}
.prows{display:grid;gap:0}
.prow{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:9px 0;
  border-bottom:1px solid var(--line-2);font-size:12.5px}
.prow:last-child{border-bottom:0}
.prow .l{color:var(--mute-2);font-weight:600;white-space:nowrap}
.prow .v{color:var(--ink);font-weight:700;text-align:end}
.prow .v small{display:block;font-weight:600;color:var(--mute);font-size:10.5px}
.pbig{font-size:20px;font-weight:800;color:var(--navy);line-height:1.3;margin:2px 0 6px}
.pmeta{font-size:11.5px;color:var(--mute-2);line-height:1.8}
.pbadge{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:3px 9px;font-size:10.5px;font-weight:700;
  background:var(--sky);color:var(--blue);border:1px solid #CFE6FB}
.pbadge.ok{background:#E9F8F0;color:#177A4C;border-color:#C7EBD8}
.pbadge.bad{background:#FBE9E5;color:#A8331F;border-color:#F4D3CC}
.ppay{display:grid;gap:8px;margin-top:4px}
.ppay label{display:flex;align-items:center;gap:9px;border:1.5px solid var(--line);border-radius:13px;padding:10px 12px;
  font-size:12.5px;font-weight:700;color:var(--navy);cursor:pointer;margin:0;background:#fff}
.ppay label:has(input:checked){border-color:var(--blue);box-shadow:0 6px 16px rgba(22,104,204,.14)}
.ppay input{width:auto;margin:0;accent-color:var(--blue)}
.ppay .n{font-size:10.5px;font-weight:600;color:var(--mute-2);display:block;margin-top:1px}
.pnote{border:1px solid var(--line);background:#F7FBFF;border-radius:14px;padding:11px 12px;margin-top:12px;
  font-size:11.5px;line-height:1.85;color:var(--ink)}
.pnote p{margin:2px 0}
.pnote.bad{border-color:#F4D3CC;background:#FDF4F2;color:#8E2C1B}
.pnote.ok{border-color:#C7EBD8;background:#F3FBF7;color:#14603C}
.pgrid{display:grid;grid-template-columns:1fr;gap:10px}
.pk-days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:6px 0 2px}
.pk-day{border:1.5px solid var(--line);background:#fff;border-radius:11px;padding:6px 1px;text-align:center;
  font:inherit;cursor:pointer;line-height:1.2}
.pk-day .w{font-size:8.5px;font-weight:600;color:var(--mute-2);display:block}
.pk-day .d{font-size:13px;font-weight:800;color:var(--navy);font-variant-numeric:tabular-nums}
.pk-day .m{font-size:7.5px;font-weight:600;color:var(--mute-2);display:block}
.pk-day.on{background:var(--blue);border-color:var(--blue)}
.pk-day.on .w,.pk-day.on .d,.pk-day.on .m{color:#fff}
.pk-day[disabled]{opacity:.45;cursor:default}
.pk-slots{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:8px}
.pk-slot{border:1.5px solid var(--line);background:#fff;border-radius:10px;min-height:40px;font:inherit;
  font-size:11.5px;font-weight:700;color:var(--navy);cursor:pointer;font-variant-numeric:tabular-nums}
.pk-slot.on{background:var(--blue);border-color:var(--blue);color:#fff}
.pk-slot[disabled]{background:#F4F8FC;border-color:#E6EFF8;color:#9FB6CC;text-decoration:line-through;cursor:default}
.pk-msg{font-size:11.5px;color:var(--mute);margin-top:8px;line-height:1.7}
.pfoot{border-top:1px solid var(--line);margin-top:18px;padding:14px 4px 26px;color:var(--mute-2);
  font-size:10.5px;line-height:1.85;text-align:center}
.pfoot span{display:block}
dl{display:grid;grid-template-columns:max-content 1fr;gap:7px 14px;margin:8px 0;font-size:12.5px}
dt{color:var(--mute-2);font-weight:600}
dd{margin:0;color:var(--ink);font-weight:700}
table{border-collapse:collapse;width:100%;margin:6px 0;font-size:11.5px}
th,td{text-align:start;border-bottom:1px solid var(--line-2);padding:7px 4px;vertical-align:top}
th{color:var(--mute-2);font-weight:700;font-size:10.5px;background:transparent}
input,select,textarea{width:100%;height:46px;padding:0 13px;border:1.5px solid var(--line);border-radius:12px;
  font:inherit;font-size:13px;background:#fff;color:var(--ink)}
textarea{height:auto;padding:11px 13px;line-height:1.7}
input:focus,select:focus,textarea:focus{outline:0;border-color:var(--blue);box-shadow:0 0 0 3px rgba(22,104,204,.12)}
label{display:block;font-size:11.5px;font-weight:700;color:var(--mute);margin:10px 0 6px}
.error{border:1px solid #F4D3CC;background:#FDF4F2;color:#8E2C1B;border-radius:14px;padding:11px 13px;margin:12px 0;font-size:12px}
.notice{border:1px solid #C7EBD8;background:#F3FBF7;color:#14603C;border-radius:14px;padding:11px 13px;margin:12px 0;font-size:12px}
.muted{color:var(--mute-2)}
.num{font-variant-numeric:tabular-nums}
.teeth{display:grid;grid-template-columns:repeat(16,1fr);gap:3px;margin:8px 0}
.tooth{border:1px solid var(--line);border-radius:6px;padding:5px 1px;text-align:center;font-size:9.5px;color:var(--ink)}
.tooth b{display:block;font-size:10px}
.tooth[data-c="caries"]{background:#FDF1EF;border-color:#E0A99E}
.tooth[data-c="filled"]{background:#EEF4FB;border-color:#9EC0E4}
.tooth[data-c="crown"]{background:#F6F0FB;border-color:#BFA3DA}
.tooth[data-c="implant"]{background:#EEF7F1;border-color:#9BD3B3}
.tooth[data-c="rct"]{background:#FBF6EA;border-color:#DFC489}
.tooth[data-c="missing"]{background:#F0F0EF;border-color:#B9B9B4;text-decoration:line-through}
.tooth[data-c="watch"]{background:#F7F7F6;border-color:#C9C9C4}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:46px;padding:0 18px;
  border-radius:13px;font-size:13px;font-weight:800;background:var(--blue);color:#fff;border:1.5px solid var(--blue);
  cursor:pointer;text-decoration:none;box-shadow:0 10px 22px rgba(22,104,204,.22);width:100%}
.btn:hover{background:var(--blue-d);border-color:var(--blue-d)}
.btn.ghost{background:#fff;color:var(--blue);border-color:#BFDCF7;box-shadow:none}
.btn.danger{background:#fff;color:#A8331F;border-color:#E2B7AE;box-shadow:none}
.btn.danger:hover{background:#FDF4F2;color:#8E2C1B;border-color:#C0392B}
.tscroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.tscroll td .muted,.tscroll td code{white-space:nowrap}
.ag-code{display:none}
/* Below 600 a row is a block, not a table row: one booking per card, nothing scrolls
   sideways and the booking code never breaks mid-string. The table above 600 is
   untouched, and the code it shows inside the status cell is hidden here in favour of
   its own labelled line. */
@media (max-width:599px){
  .tscroll{overflow:visible}
  .agenda-table{min-width:0;font-size:12px}
  .agenda-table thead{display:none}
  .agenda-table,.agenda-table tbody,.agenda-table tr,.agenda-table td{display:block;width:auto}
  .agenda-table tr{display:flex;flex-direction:column;gap:7px;border:1px solid var(--line);
    border-radius:14px;background:#fff;padding:11px 12px;margin-bottom:10px;direction:rtl;text-align:right}
  .agenda-table td{border:0;padding:0;text-align:right}
  .agenda-table td div,.agenda-table td a{text-align:right}
  .agenda-table td[data-label]::before{content:attr(data-label);display:block;font-size:9.5px;
    font-weight:700;color:var(--mute-2);margin-bottom:1px}
  .agenda-table td.ag-time{order:1;font-size:15px;font-weight:800}
  .agenda-table td.ag-state{order:2}
  .agenda-table td.ag-who{order:3}
  .agenda-table td.ag-svc{order:4}
  .agenda-table td.ag-deposit{order:5;border-top:1px solid var(--line-2);padding-top:7px}
  .agenda-table td.ag-code{order:6;display:block}
  .agenda-table td.ag-code-inline,.agenda-table .ag-code-inline{display:none}
  .agenda-table td.ag-time::before,.agenda-table td.ag-state::before{display:none}
  .agenda-table td .muted{white-space:nowrap}
}
.btn[disabled]{opacity:.45;cursor:default;box-shadow:none}
.btn.sm{height:36px;padding:0 13px;font-size:11.5px;width:auto}
.pform{margin-top:10px}
@media (min-width:680px){
  .pwrap{padding:20px 20px 56px}
  .pgrid.two{grid-template-columns:1fr 1fr}
  .pk-slots{grid-template-columns:repeat(6,1fr)}
}
`;

function page({ title, body, staff = null, csrfToken = null }) {
  const bar = staff
    ? `<div class="pbar"><span class="b2">${esc(staff.nameAr)} · ${esc(staff.role)}</span>
         <span class="b2"><a href="/staff/agenda" style="text-decoration:none">الأجندة</a> · <a href="/staff/logout" style="text-decoration:none">خروج</a></span></div>`
    : `<div class="pbar"><span class="b1"><span class="dot">&#9679;</span>سنان</span>
         <span class="b2">موقع تجريبي · بيانات عرض</span></div>`;
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · سنان</title>
<link rel="stylesheet" href="/assets/fonts3.css">
<link rel="stylesheet" href="/assets/site3.css">
<style>${PAGE_CSS}</style>
</head>
<body class="pg">
<main class="pwrap">
${bar}
${body}
</main>
<footer class="pfoot">
  <span>موقع تجريبي: أسماء الأطباء والتقييمات والحالات وكل الأرقام بيانات عرض. الأسعار المعروضة أسعار عينة وبتتأكد في الكشف.</span>
  <span>الدفع تجريبي: مفيش فلوس حقيقية ومفيش مزود دفع حقيقي.${csrfToken ? ` <span hidden data-csrf="${esc(csrfToken)}"></span>` : ''}</span>
</footer>
</body>
</html>`;
}

module.exports = { esc, latin, egp, page, PAGE_CSS };

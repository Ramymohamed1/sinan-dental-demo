'use strict';
const { page, esc } = require('./layout');
const { formatEgp } = require('../domain/money');

const ICON = {
  clock: '⏱',
  spinner: '⏳',
  alert: '⚠',
  check: '✓',
  lock: '🔒',
  refund: '↩',
  x: '✕',
};

function stateBlock(view) {
  const tone = { confirmed: 'ok', pending: 'warn', processing: 'warn', expired: 'bad', failed: 'bad', cancelled: 'bad', forfeited: 'bad', refunded: 'ok', paid_after_expiry: 'warn' }[view.state] || '';
  return `<div class="card" role="status" aria-live="polite">
  <p class="row" style="gap:8px"><span aria-hidden="true" style="font-size:20px">${ICON[view.icon] || '•'}</span>
    <span class="badge ${tone}">${esc(view.labelAr)}</span></p>
  <p>${esc(view.sentenceAr)}</p>
</div>`;
}

function summary(payload) {
  return `<dl>
  <dt>الخدمة</dt><dd>${esc(payload.service.titleAr)} · ${payload.durationMinutes} دقيقة</dd>
  <dt>العيادة</dt><dd>${esc(payload.clinic.nameAr)} — ${esc(payload.clinic.addressAr)}</dd>
  <dt>الدكتور</dt><dd>${esc(payload.doctor.nameAr)} · ${esc(payload.doctor.specialtyAr)}</dd>
  <dt>اليوم</dt><dd>${esc(payload.dateDisplay)}</dd>
  <dt>الساعة</dt><dd class="num">${esc(payload.timeDisplay)}</dd>
  <dt>كود الحجز</dt><dd><code>${esc(payload.code)}</code></dd>
</dl>`;
}

function depositBlock(payload, view) {
  const payment = payload.payment;
  // A countdown on a booking that already expired contradicts the state above it.
  const holdOver = ['EXPIRED', 'CANCELLED'].includes(payload.status);
  const deadline = payload.holdExpiresAt
    ? holdOver
      ? `<p>آخر ميعاد للدفع: <b class="num">${esc(payload.holdExpiresAtDisplay)}</b> —
           <b data-hold-state="over">خلص</b></p>`
      : `<p>آخر ميعاد للدفع: <b class="num">${esc(payload.holdExpiresAtDisplay)}</b> ·
           <span class="num" id="remaining" data-hold-state="held"
             data-hold-expires-at="${payload.holdExpiresAt}"
             data-hold-remaining-minutes="${payload.holdRemainingMinutes ?? 0}">${payload.holdRemainingMinutes ?? 0}</span> دقيقة باقية</p>`
    : '';
  const reference = payment
    ? `<p class="muted">طريقة الدفع: ${esc(payment.method)} · مرجع العملية: <code>${esc(payment.providerRef)}</code>
        ${payment.paidAt ? ` · اتأكد ${esc(payment.paidAtDisplay || payment.paidAt)}` : ''}</p>`
    : '';
  const refunds = payload.refunds.length
    ? `<p class="muted">الاسترداد: ${payload.refunds
        .map((r) => `${formatEgp(r.amountPiasters)} (${r.kind === 'automatic' ? 'تلقائي' : 'بيد الموظف'})`)
        .join(' · ')}</p>`
    : '';
  const refundDeadline = payload.refundDeadlineDisplay
    ? `<p class="muted">آخر ميعاد لإلغاء باسترداد كامل: <b class="num">${esc(payload.refundDeadlineDisplay)}</b></p>`
    : '';
  return `<div class="card">
  <h2 style="margin-top:0">الإيداع</h2>
  <p><b class="num">${formatEgp(payload.depositPiasters)}</b> من أصل ${formatEgp(payload.pricePiasters)} قيمة الخدمة</p>
  ${deadline}
  ${refundDeadline}
  ${reference}
  ${refunds}
  <div class="notice" style="margin-top:12px">
    ${payload.policy.lines.map((line) => `<p style="margin:2px 0">${esc(line)}</p>`).join('')}
  </div>
</div>`;
}

function payForm(payload, methods) {
  if (!payload.actions.canPay) return '';
  return `<form method="post" action="/b/${esc(payload.code)}/pay" class="card">
  <h2 style="margin-top:0">ادفع الإيداع</h2>
  <input type="hidden" name="csrf" value="${esc(payload.csrf)}">
  ${methods
    .map(
      (m, index) => `<label class="row" style="gap:8px;align-items:center">
      <input type="radio" name="method" value="${esc(m.id)}" ${index === 0 ? 'checked' : ''} style="width:auto">
      <span>${esc(m.labelAr)}</span></label>`,
    )
    .join('')}
  <p style="margin-top:14px"><button class="btn" type="submit">كمّل الدفع</button></p>
  <p class="muted">دفع تجريبي: مفيش فلوس حقيقية ومفيش مزود دفع حقيقي.</p>
</form>`;
}

function manageForms(payload) {
  const cancel = payload.actions.canCancel
    ? `<form method="post" action="/b/${esc(payload.code)}/cancel" class="card" onsubmit="return confirm('تأكيد إلغاء الحجز؟')">
  <h2 style="margin-top:0">إلغاء الحجز</h2>
  <input type="hidden" name="csrf" value="${esc(payload.csrf)}">
  <label for="reason">سبب الإلغاء (اختياري)</label>
  <input id="reason" name="reason" maxlength="200">
  <p style="margin-top:12px"><button class="btn danger" type="submit">إلغاء الحجز</button></p>
  <p class="muted">${esc(payload.policy.lines[0] || '')}</p>
</form>`
    : '';
  const reschedule = payload.actions.canReschedule
    ? `<form method="post" action="/b/${esc(payload.code)}/reschedule" class="card">
  <h2 style="margin-top:0">تعديل الميعاد</h2>
  <input type="hidden" name="csrf" value="${esc(payload.csrf)}">
  <label for="date">التاريخ الجديد (YYYY-MM-DD)</label>
  <input id="date" name="date" dir="ltr" placeholder="2026-12-24" required>
  <label for="time">الساعة (HH:MM)</label>
  <input id="time" name="time" dir="ltr" placeholder="16:30" required>
  <p style="margin-top:12px"><button class="btn ghost" type="submit">غيّر الميعاد</button></p>
</form>`
    : '';
  return cancel + reschedule;
}

function bookingPage({ payload, view, methods = [], notice = null, error = null }) {
  const countdown = payload.holdExpiresAt
    ? `<script>
(function(){var el=document.getElementById('remaining');if(!el)return;var n=parseInt(el.textContent,10)||0;
setInterval(function(){if(n>0){n-=1;el.textContent=String(n);}},60000);})();
</script>`
    : '';
  const body = `
<h1>حجزك في سنان</h1>
<p class="muted">صفحة الحجز بتاعتك: تعرف منها حالة الإيداع وتعدّل أو تلغي.</p>
${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
${stateBlock(view)}
${summary(payload)}
${depositBlock(payload, view)}
${payForm(payload, methods)}
${manageForms(payload)}
<h2>سجل الحجز</h2>
<table><thead><tr><th>الوقت</th><th>الحدث</th><th>اللي عمله</th></tr></thead><tbody>
${payload.events
  .map((e) => `<tr><td class="num">${esc(new Date(e.at).toLocaleString('ar-EG'))}</td><td>${esc(e.type)}</td><td>${esc(e.actor)}</td></tr>`)
  .join('')}
</tbody></table>
<p class="muted">موقع تجريبي: الأسماء والأرقام والأسعار بيانات عرض.</p>
${countdown}`;
  return page({ title: `حجز ${payload.code}`, body });
}

function verifyPage({ code, error = null }) {
  const body = `
<h1>افتح حجزك</h1>
<p class="muted">اكتب كود الحجز ورقم الموبايل اللي حجزت بيه.</p>
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/b/${esc(code)}/verify">
  <label for="phone">رقم الموبايل</label>
  <input id="phone" name="phone" type="tel" dir="ltr" placeholder="01X XXXX XXXX" required>
  <label for="otp">كود التحقق</label>
  <input id="otp" name="otp" dir="ltr" placeholder="1234" required>
  <p class="muted" style="margin-top:6px">كود التحقق في النسخة التجريبية ثابت: <code>1234</code>، وبيتبعت فعليًا في النسخة الحقيقية.</p>
  <p style="margin-top:14px"><button class="btn" type="submit">افتح الحجز</button></p>
</form>`;
  return page({ title: 'افتح حجزك', body });
}

function payPage({ providerRef, providerLabel, amountPiasters, bookingCode }) {
  const body = `
<h1>${esc(providerLabel)} — صفحة دفع تجريبية</h1>
<div class="card">
  <p>المبلغ المطلوب: <b class="num">${formatEgp(amountPiasters)}</b></p>
  <p class="muted">دي محاكاة لمزود الدفع. مفيش اتصال بأي مزود حقيقي ومفيش فلوس بتتحرك.</p>
  <form method="post" action="/demo/pay/${esc(providerRef)}" style="display:inline">
    <input type="hidden" name="outcome" value="paid">
    <button class="btn" type="submit">أكد الدفع (تجريبي)</button>
  </form>
  <form method="post" action="/demo/pay/${esc(providerRef)}" style="display:inline">
    <input type="hidden" name="outcome" value="failed">
    <button class="btn ghost" type="submit">خلي الدفع يفشل (تجريبي)</button>
  </form>
</div>
<p class="muted">مرجع العملية: <code>${esc(providerRef)}</code> · الحجز <code>${esc(bookingCode)}</code></p>`;
  return page({ title: 'دفع تجريبي', body });
}

module.exports = { bookingPage, verifyPage, payPage };

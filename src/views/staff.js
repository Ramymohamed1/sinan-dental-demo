'use strict';
const { page, esc, latin, egp } = require('./layout');
const { formatEgp } = require('../domain/money');
const { CONDITIONS, SURFACES } = require('../domain/tooth-chart');

function csrfField(token) {
  return `<input type="hidden" name="csrf" value="${esc(token)}">`;
}

function chip(label, tone = '') {
  return `<span class="badge ${tone}">${esc(label)}</span>`;
}

/**
 * What happened to the money, in the row's own terms. The deposit amount alone reads like
 * money taken, which is exactly the wrong reading on a cancelled booking: a receptionist's
 * only question there is whether it came back or was kept.
 */
function moneyLine(item) {
  const amount = (piasters) => `${latin(egp(piasters))} ج.م`;
  switch (item.deposit.state) {
    case 'confirmed':
      return `${amount(item.paidPiasters)} اتدفع · ${item.paymentMethod || ''}`.trim();
    case 'refunded':
      return `${amount(item.refundedPiasters)} اترد · ${item.paymentMethod || ''}`.trim();
    case 'forfeited':
      return `${amount(item.paidPiasters)} اتحجز · ${item.paymentMethod || ''}`.trim();
    case 'paid_after_expiry':
      return item.paidPiasters ? `${amount(item.paidPiasters)} اتدفع · بيتأكد` : 'مفيش مبلغ اتخصم';
    case 'pending':
      return `${amount(item.depositPiasters)} مستني الدفع · ${item.paymentMethod || 'مفيش دفع'}`;
    case 'processing':
      return `${amount(item.depositPiasters)} بيتأكد · ${item.paymentMethod || 'مفيش دفع'}`;
    case 'failed':
      return `مفيش مبلغ اتخصم · ${item.paymentMethod || 'مفيش دفع'}`;
    default:
      // expired, cancelled and anything without a payment: say so instead of printing a
      // number that was never charged.
      return item.paidPiasters ? `${amount(item.paidPiasters)} بيتأكد` : 'مفيش مبلغ اتخصم';
  }
}

function agendaPage({ agenda, staff, csrfToken, prevDate, nextDate, doctors = [], doctorFilter = '' }) {
  const rows = agenda.items
    .map(
      (item) => `<tr>
  <td class="ag-time num" data-label="الساعة"><bdi>${esc(latin(item.time))}</bdi></td>
  <td class="ag-state" data-label="الحالة">${chip(item.statusLabel, item.status === 'CANCELLED' || item.status === 'EXPIRED' ? 'bad' : item.status === 'DONE' ? 'ok' : '')}
      <div class="muted ag-code-inline">${esc(item.code)}</div></td>
  <td class="ag-deposit" data-label="الإيداع">${chip(item.deposit.labelAr, item.deposit.tone)}
      <div class="muted num">${esc(moneyLine(item))}</div></td>
  <td class="ag-who" data-label="المريض"><a href="/staff/bookings/${esc(item.code)}">${esc(item.patient)}</a><div class="muted" dir="ltr">${esc(item.phone)}</div></td>
  <td class="ag-svc" data-label="الخدمة">${esc(item.service)}<div class="muted">${esc(item.doctor)}</div></td>
  <td class="ag-code" data-label="كود الحجز"><code>${esc(item.code)}</code></td>
</tr>`,
    )
    .join('');

  const body = `
<div class="row" style="justify-content:space-between">
  <h1>أجندة ${esc(agenda.date)}</h1>
  <div class="row">
    <a class="btn ghost" href="/staff/agenda?date=${esc(prevDate)}">اليوم السابق</a>
    <a class="btn ghost" href="/staff/agenda?date=${esc(nextDate)}">اليوم التالي</a>
  </div>
</div>
<form method="get" action="/staff/agenda" class="row" style="margin:10px 0">
  <input type="date" name="date" value="${esc(agenda.date)}" style="width:auto">
  <select name="doctor" style="width:auto">
    <option value="">كل الأطباء</option>
    ${doctors.map((d) => `<option value="${d.id}" ${String(doctorFilter) === String(d.id) ? 'selected' : ''}>${esc(d.nameAr)}</option>`).join('')}
  </select>
  <button class="btn ghost" type="submit">اعرض</button>
</form>
<div class="row">
  ${chip(`إجمالي ${latin(agenda.summary.total)}`)}
  ${chip(`متأكد ${latin(agenda.summary.confirmed)}`, 'ok')}
  ${chip(`شغال ${latin(agenda.summary.inProgress)}`, 'warn')}
  ${chip(`مستني إيداع ${latin(agenda.summary.awaitingDeposit)}`, 'warn')}
  ${chip(`ملغي أو منتهي ${latin(agenda.summary.closed)}`, 'bad')}
  ${agenda.summary.refundedPiasters ? chip(`اترد ${latin(egp(agenda.summary.refundedPiasters))} ج.م`, 'ok') : ''}
  ${agenda.summary.heldPiasters ? chip(`اتحجز ${latin(egp(agenda.summary.heldPiasters))} ج.م`, 'bad') : ''}
</div>
<p class="muted">الحجوزات المؤقتة (HELD) مش ظاهرة هنا: المريض لسه ما كمّلش بياناته.</p>
<div class="tscroll"><table class="agenda-table">
  <thead><tr><th>الساعة</th><th>الحجز</th><th>الإيداع</th><th>المريض</th><th>الخدمة</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="5" class="muted">مفيش حجوزات في اليوم ده.</td></tr>'}</tbody>
</table></div>`;
  return page({ title: 'الأجندة', body, staff, csrfToken });
}

function bookingPage({ booking, staff, csrfToken, notice = null, error = null }) {
  const canMoney = staff.role === 'admin' || staff.role === 'reception';
  const history = booking.payments
    .map(
      (p) => `<tr><td class="num">${esc(new Date(p.createdAt).toLocaleString('ar-EG'))}</td>
      <td>${esc(p.method)}</td><td class="num">${formatEgp(p.amountPiasters)}</td>
      <td>${chip(p.status, p.status === 'PAID' ? 'ok' : p.status === 'FAILED' ? 'bad' : 'warn')}</td>
      <td><code>${esc(p.providerRef)}</code>${p.receiptNumber ? `<div class="muted">إيصال ${esc(p.receiptNumber)}</div>` : ''}
      ${p.verifiedVia ? `<div class="muted">${esc(p.verifiedVia)}</div>` : ''}</td></tr>`,
    )
    .join('');

  const intake = booking.intake
    ? `<dl>
        <dt>الشكوى</dt><dd>${esc(booking.intake.chiefComplaint || '—')}</dd>
        <dt>أمراض مزمنة</dt><dd>${esc((booking.intake.conditions || []).join(' · ') || '—')}</dd>
        <dt>حساسية</dt><dd>${esc(booking.intake.allergies || '—')}</dd>
        <dt>أدوية</dt><dd>${esc(booking.intake.medications || '—')}</dd>
        <dt>مدخن</dt><dd>${booking.intake.smoker == null ? '—' : booking.intake.smoker ? 'أيوه' : 'لأ'}</dd>
        <dt>حامل</dt><dd>${booking.intake.pregnant == null ? '—' : booking.intake.pregnant ? 'أيوه' : 'لأ'}</dd>
      </dl>`
    : '<p class="muted">مفيش استمارة استقبال للحجز ده.</p>';

  const body = `
${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
<div class="row" style="justify-content:space-between">
  <h1>حجز ${esc(booking.code)}</h1>
  <div class="row">${chip(booking.statusLabel)} ${chip(booking.deposit.labelAr, booking.deposit.tone)}</div>
</div>
<p class="muted">${esc(booking.dateDisplay)} · ${esc(booking.timeDisplay)} · ${booking.durationMinutes} دقيقة</p>

<div class="card">
  <h2 style="margin-top:0">البيانات</h2>
  <dl>
    <dt>المريض</dt><dd><a href="/staff/patients/${booking.patient.id}">${esc(booking.patient.name)}</a> · <span dir="ltr">${esc(booking.patient.phone)}</span></dd>
    <dt>الخدمة</dt><dd>${esc(booking.service.titleAr)} · ${formatEgp(booking.pricePiasters)}</dd>
    <dt>العيادة</dt><dd>${esc(booking.clinic.nameAr)} — ${esc(booking.clinic.addressAr)}</dd>
    <dt>الدكتور</dt><dd>${esc(booking.doctor.nameAr)} · ${esc(booking.doctor.specialtyAr)}</dd>
    <dt>كود الحجز</dt><dd><code>${esc(booking.code)}</code> · نسخة ${booking.version}</dd>
  </dl>
</div>

<div class="card">
  <h2 style="margin-top:0">الإيداع</h2>
  <p>${chip(booking.deposit.labelAr, booking.deposit.tone)}</p>
  <p>${esc(booking.deposit.sentenceAr)}</p>
  <dl>
    <dt>المبلغ</dt><dd class="num">${formatEgp(booking.depositPiasters)}</dd>
    <dt>آخر ميعاد للدفع</dt><dd class="num">${esc(booking.holdExpiresAtDisplay || '—')}</dd>
    <dt>سياسة الإلغاء</dt><dd>${esc(booking.policy.lines.join(' / '))}</dd>
    <dt>آخر ميعاد لاسترداد كامل</dt><dd class="num">${esc(booking.refundDeadlineDisplay || '—')}</dd>
  </dl>
  <table>
    <thead><tr><th>الوقت</th><th>الطريقة</th><th>المبلغ</th><th>الحالة</th><th>المرجع</th></tr></thead>
    <tbody>${history || '<tr><td colspan="5" class="muted">مفيش دفعات.</td></tr>'}</tbody>
  </table>
  <div class="row">
    <form method="post" action="/staff/bookings/${esc(booking.code)}/verify-payment">
      ${csrfField(csrfToken)}
      <button class="btn ghost" type="submit">تحقق من الدفع عند المزود</button>
    </form>
  </div>
  ${
    canMoney
      ? `<form method="post" action="/staff/bookings/${esc(booking.code)}/manual-payment">
    ${csrfField(csrfToken)}
    <h3>تسجيل دفع يدوي</h3>
    <label for="method">الطريقة</label>
    <select id="method" name="method" required>
      <option value="instapay">إنستاباي</option>
      <option value="vodafone_cash">فودافون كاش</option>
      <option value="card">كارت</option>
      <option value="cash">كاش في العيادة</option>
    </select>
    <label for="receipt">رقم الإيصال</label>
    <input id="receipt" name="receiptNumber" required maxlength="40">
    <label for="reason">السبب</label>
    <input id="reason" name="reason" required maxlength="200" placeholder="مثال: المريض دفع في الاستقبال والمزود كان واقع">
    <p style="margin-top:10px"><button class="btn" type="submit">سجّل الدفع</button></p>
    <p class="muted">متاح للاستقبال والمديرة بس، وبيتكتب في سجل التدقيق.</p>
  </form>
  <form method="post" action="/staff/bookings/${esc(booking.code)}/refund">
    ${csrfField(csrfToken)}
    <h3>استرداد الإيداع</h3>
    <label for="amount">المبلغ بالجنيه (سيبه فاضي للكامل)</label>
    <input id="amount" name="amount" dir="ltr" placeholder="180">
    <label for="refundReason">السبب</label>
    <input id="refundReason" name="reason" required maxlength="200">
    <p style="margin-top:10px"><button class="btn danger" type="submit">ارجّع الإيداع</button></p>
  </form>`
      : ''
  }
</div>

<div class="card">
  <h2 style="margin-top:0">حالة الزيارة</h2>
  <div class="row">
    <form method="post" action="/staff/bookings/${esc(booking.code)}/status">${csrfField(csrfToken)}
      <input type="hidden" name="status" value="ARRIVED"><button class="btn ghost" type="submit">وصل</button></form>
    <form method="post" action="/staff/bookings/${esc(booking.code)}/status">${csrfField(csrfToken)}
      <input type="hidden" name="status" value="IN_CHAIR"><button class="btn ghost" type="submit">دخل الكرسي</button></form>
    <form method="post" action="/staff/bookings/${esc(booking.code)}/status">${csrfField(csrfToken)}
      <input type="hidden" name="status" value="DONE"><button class="btn ghost" type="submit">خلص</button></form>
  </div>
  <form method="post" action="/staff/bookings/${esc(booking.code)}/cancel" style="margin-top:14px">
    ${csrfField(csrfToken)}
    <label for="cancelReason">إلغاء من العيادة (بيرجع الإيداع كامل)</label>
    <input id="cancelReason" name="reason" maxlength="200">
    <p style="margin-top:10px"><button class="btn danger" type="submit">إلغاء الحجز</button></p>
  </form>
  <form method="post" action="/staff/bookings/${esc(booking.code)}/no-show" style="margin-top:14px">
    ${csrfField(csrfToken)}
    <button class="btn ghost" type="submit">تسجيل عدم حضور (الإيداع بيتحسب)</button>
  </form>
</div>

<div class="card">
  <h2 style="margin-top:0">استمارة الاستقبال</h2>
  ${intake}
</div>

<h2>سجل الحجز</h2>
<table><thead><tr><th>الوقت</th><th>الحدث</th><th>اللي عمله</th></tr></thead><tbody>
${booking.events
  .map((e) => `<tr><td class="num">${esc(new Date(e.at).toLocaleString('ar-EG'))}</td><td>${esc(e.type)}</td><td>${esc(e.actor)}</td></tr>`)
  .join('')}
</tbody></table>`;
  return page({ title: `حجز ${booking.code}`, body, staff, csrfToken });
}

function toothGrid(chart) {
  return chart
    .map(
      (quadrant) => `<div style="margin:10px 0">
  <div class="muted">${esc(quadrant.labelAr)} · الربع ${quadrant.id}</div>
  <div class="teeth">
    ${quadrant.teeth
      .map(
        (tooth) => `<div class="tooth" data-c="${esc(tooth.condition)}" title="${esc(tooth.note || '')}">
      <b class="num">${tooth.tooth}</b>
      <span>${esc(CONDITIONS.find((c) => c.id === tooth.condition).labelAr)}</span>
      ${tooth.surfaces ? `<span class="muted">${esc(tooth.surfaces)}</span>` : ''}
    </div>`,
      )
      .join('')}
  </div>
</div>`,
    )
    .join('');
}

function patientPage({ file, staff, csrfToken, notice = null }) {
  const canChart = staff.role === 'admin' || staff.role === 'doctor';
  const bookings = file.bookings
    .map(
      (b) => `<tr>
      <td class="num">${esc(b.dateDisplay)}<div class="muted">${esc(b.timeDisplay)}</div></td>
      <td><a href="/staff/bookings/${esc(b.code)}">${esc(b.code)}</a></td>
      <td>${esc(b.service)}<div class="muted">${esc(b.doctor)}</div></td>
      <td>${chip(b.statusLabel, b.status === 'CANCELLED' ? 'bad' : b.status === 'DONE' ? 'ok' : '')}</td>
      <td>${esc(b.deposit.labelAr)}</td>
    </tr>`,
    )
    .join('');

  const payments = file.payments
    .map(
      (p) => `<tr>
      <td class="num">${esc(new Date(p.createdAt).toLocaleString('ar-EG'))}</td>
      <td>${esc(p.bookingCode)}</td>
      <td>${esc(p.method)}</td>
      <td class="num">${formatEgp(p.amountPiasters)}</td>
      <td><code>${esc(p.reference)}</code></td>
      <td>${chip(p.status, p.status === 'PAID' ? 'ok' : p.status === 'FAILED' ? 'bad' : 'warn')}
        <div class="muted">${p.history.map((h) => esc(h.type)).join(' → ')}</div></td>
    </tr>`,
    )
    .join('');

  const body = `
${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
<h1>ملف ${esc(file.patient.name)}</h1>
<p class="muted" dir="ltr">${esc(file.patient.phone)}</p>

<h2>خريطة الأسنان (FDI)</h2>
<p class="muted">ترقيم FDI مش معكوس: الربع 1 أعلى يمين المريض ونايم في مكانه. الخريطة دي جديدة في المشروع ومحتاجة مراجعة من دكتور.</p>
${toothGrid(file.toothChart)}
${
  canChart
    ? `<form method="post" action="/staff/patients/${file.patient.id}/tooth" class="card">
  ${csrfField(csrfToken)}
  <h3 style="margin-top:0">تسجيل حالة سن</h3>
  <label for="tooth">رقم السن (FDI)</label>
  <input id="tooth" name="tooth" type="number" min="11" max="48" required dir="ltr">
  <label for="condition">الحالة</label>
  <select id="condition" name="condition">${CONDITIONS.map((c) => `<option value="${c.id}">${esc(c.labelAr)}</option>`).join('')}</select>
  <label for="surfaces">الأوجه (${SURFACES.join(' ')})</label>
  <input id="surfaces" name="surfaces" dir="ltr" placeholder="MOD">
  <label for="note">ملاحظة</label>
  <input id="note" name="note" maxlength="200">
  <p style="margin-top:10px"><button class="btn" type="submit">حفظ</button></p>
</form>`
    : ''
}

<h2>الحجوزات</h2>
<table><thead><tr><th>الميعاد</th><th>الكود</th><th>الخدمة</th><th>الحالة</th><th>الإيداع</th></tr></thead>
<tbody>${bookings || '<tr><td colspan="5" class="muted">مفيش حجوزات.</td></tr>'}</tbody></table>

<h2>المدفوعات</h2>
<table><thead><tr><th>الوقت</th><th>الحجز</th><th>الطريقة</th><th>المبلغ</th><th>المرجع</th><th>الحالة والتاريخ</th></tr></thead>
<tbody>${payments || '<tr><td colspan="6" class="muted">مفيش مدفوعات.</td></tr>'}</tbody></table>`;
  return page({ title: `ملف ${file.patient.name}`, body, staff, csrfToken });
}

module.exports = { agendaPage, bookingPage, patientPage, csrfField, chip };

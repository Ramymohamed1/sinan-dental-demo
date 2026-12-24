'use strict';
const { page, esc, latin, egp } = require('./layout');

const ICON = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  spinner: '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/><path d="M12 3.5V7"/>',
  alert: '<path d="M12 4.5 3.5 19h17L12 4.5Z"/><path d="M12 10v4"/><path d="M12 16.6v.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  refund: '<path d="M4.5 9.5h9a4 4 0 0 1 0 8H8"/><path d="M8 5.5 4.5 9.5 8 13.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
};

/* Currency comes from the payload, on the booking and on the payment. A template
   that hardcodes one is how a demo ends up wrong in a second market. */
const CURRENCY = { EGP: 'ج.م' };
function unit(p) {
  const code = (p && (p.currency || (p.payment && p.payment.currency))) || '';
  return CURRENCY[code] || code;
}
function money(p, piasters) {
  const u = unit(p);
  return `<span class="num">${egp(piasters)}</span>${u ? ' ' + esc(u) : ''}`;
}

const TONE = {
  confirmed: 'ok', refunded: 'ok',
  pending: 'warn', processing: 'warn', paid_after_expiry: 'warn',
  expired: 'bad', failed: 'bad', cancelled: 'bad', forfeited: 'bad',
};

function icon(name) {
  const path = ICON[name] || ICON.clock;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function stateCard(view) {
  return `<div class="pstate ${TONE[view.state] || ''}" role="status" aria-live="polite">
  <span class="ic">${icon(view.icon)}</span>
  <div><div class="lab">${esc(view.labelAr)}</div><div class="sen">${esc(view.sentenceAr)}</div>
  ${['expired', 'cancelled', 'refunded', 'forfeited', 'paid_after_expiry'].includes(view.state)
    ? '<a class="btn ghost sm" href="/booking.html" style="margin-top:10px">احجز ميعاد جديد</a>' : ''}</div>
</div>`;
}

function appointmentCard(p) {
  // An expired or cancelled booking keeps its slot in the record but no longer holds it.
  const dead = ['EXPIRED', 'CANCELLED', 'FORFEITED'].includes(p.status);
  return `<div class="pcard">
  <h2>${dead ? 'الميعاد اللي كان محجوز' : 'الميعاد'}</h2>
  <div class="pbig">${esc(p.service.titleAr)}</div>
  <div class="prows">
    <div class="prow"><span class="l">اليوم</span><span class="v">${esc(latin(p.dateDisplay))}</span></div>
    <div class="prow"><span class="l">الساعة</span><span class="v num">${esc(latin(p.timeDisplay))}</span></div>
    <div class="prow"><span class="l">المدة</span><span class="v">${esc(p.durationMinutes)} دقيقة</span></div>
    <div class="prow"><span class="l">الدكتور</span><span class="v">${esc(p.doctor.nameAr)}
      <small>${esc(p.doctor.specialtyAr)}</small></span></div>
    <div class="prow"><span class="l">العنوان</span><span class="v">${esc(p.clinic.addressAr)}
      <small>المنصورة · الدور التاني، فيه أسانسور</small></span></div>
    <div class="prow"><span class="l">كود الحجز</span><span class="v num">${esc(p.code)}</span></div>
  </div>
  ${dead ? '<p class="hint">الميعاد ده مش محجوز لك دلوقتي. لو لسه عايزه، احجز من جديد.</p>' : ''}
</div>`;
}

/* The refund term for this booking, in the booking's own terms. The clinic's policy text
   states the rule once; a booking made inside the window can never satisfy it, so the
   page must not repeat it as if the patient could. */
function refundTerms(p) {
  const policy = p.policy || {};
  return {
    insideWindow: !!policy.insideWindow,
    hours: policy.cancelWindowHours || 24,
    deadlineDisplay: p.refundDeadlineDisplay || null,
  };
}

function depositCard(p, view) {
  const holdOver = ['EXPIRED', 'CANCELLED'].includes(p.status);
  const terms = refundTerms(p);
  const insideWindow = terms.insideWindow;
  const windowHours = terms.hours;
  const deadline = p.holdExpiresAt
    ? `<div class="prow"><span class="l">آخر ميعاد للدفع</span><span class="v num">${esc(latin(p.holdExpiresAtDisplay))}
        <small>${holdOver
          ? '<span data-hold-state="over">خلص</span>'
          : `<span id="remaining" data-hold-state="held" data-hold-expires-at="${p.holdExpiresAt}"
               data-hold-remaining-minutes="${p.holdRemainingMinutes ?? 0}">${esc(p.holdRemainingMinutes ?? 0)}</span> دقيقة باقية`}</small></span></div>`
    : '';
  const pay = p.payment
    ? `<div class="prow"><span class="l">طريقة الدفع</span><span class="v">${esc(p.payment.method)}</span></div>
       <div class="prow"><span class="l">مرجع العملية</span><span class="v num" style="font-size:11px">${esc(p.payment.providerRef)}</span></div>
       ${p.payment.paidAtDisplay
         ? `<div class="prow"><span class="l">اتأكد</span><span class="v">${esc(latin(p.payment.paidAtDisplay))}</span></div>`
         : ''}`
    : '';
  // The display string is the backend's, rule included: it owns the 24h anchor and
  // the reschedule re-anchor, so the view never formats the timestamp again. The
  // timestamp rides along as a data attribute for the client-side countdown only.
  //
  // Inside the window there is no deadline left to print: the anchor is starts_at minus
  // the window, which for a booking made inside it is a moment in the past. Printing that
  // date said "you missed it" about a window that never existed, next to a cancel card
  // still promising a full refund. Inside the window the term is stated in words instead.
  const refundDeadline = insideWindow
    ? `<div class="prow" data-refund-window="closed">
        <span class="l">الاسترجاع</span>
        <span class="v">الإيداع مش بيرجع<small>الميعاد فاضل عليه أقل من ${esc(latin(windowHours))} ساعة، والإلغاء في آخر ${esc(latin(windowHours))} ساعة بيتحسب الإيداع.</small></span></div>`
    : p.refundDeadlineDisplay
      ? `<div class="prow" data-refund-deadline="${esc(p.refundDeadlineAt || '')}">
        <span class="l">آخر ميعاد للاسترجاع الكامل</span>
        <span class="v num">${esc(latin(p.refundDeadlineDisplay))}</span></div>`
      : '';
  // The clinic's first policy line is a promise about bookings made more than the window
  // ahead. Inside the window it is false for this booking, so it is not printed; the
  // second line (inside the window or no-show = the deposit is kept) is the true one.
  const policyLines = insideWindow ? (p.policy.lines || []).slice(1) : (p.policy.lines || []);
  const refunds = p.refunds && p.refunds.length
    ? `<div class="prow"><span class="l">الاسترداد</span><span class="v">${p.refunds
        .map((r) => `${money(p, r.amountPiasters)} <small>${r.kind === 'automatic' ? 'تلقائي' : 'بيد الموظف'}</small>`)
        .join('<br>')}</span></div>`
    : '';
  return `<div class="pcard">
  <h2>الإيداع</h2>
  <div class="pbig">${money(p, p.depositPiasters)}
    <span class="pmeta" style="font-weight:600">من أصل ${money(p, p.pricePiasters)} قيمة الخدمة</span></div>
  <div class="prows">${deadline}${pay}${refundDeadline}${refunds}</div>
  <div class="pnote">${policyLines.map((line) => `<p>${esc(line)}</p>`).join('')}</div>
</div>`;
}

function payCard(p, methods, view) {
  // A payment already in flight: the state card says not to retry, so no second button.
  if (!p.actions.canPay || !methods.length || (view && view.state === 'processing')) return '';
  return `<form method="post" action="/b/${esc(p.code)}/pay" class="pcard">
  <h2>ادفع الإيداع</h2>
  <div class="ppay">
    ${methods
      .map(
        (m, i) => `<label><input type="radio" name="method" value="${esc(m.id)}" ${i === 0 ? 'checked' : ''}>
        <span>${esc(m.labelAr)}<span class="n">${esc(m.noteAr || '')}</span></span></label>`,
      )
      .join('')}
  </div>
  <input type="hidden" name="csrf" value="${esc(p.csrf)}">
  <button class="btn" type="submit" style="margin-top:12px">كمّل الدفع · ${money(p, p.depositPiasters)}</button>
  ${payTermsNote(p)}
  <p class="hint">دفع تجريبي: مفيش فلوس حقيقية ومفيش مزود دفع حقيقي.</p>
</form>`;
}

/* What cancelling now would do with the money, for this booking. The clinic's first
   policy line is a promise about bookings made more than the window ahead; inside the
   window it is false for this booking, so the sentence is chosen by the window instead. */
function cancelTermsLine(p) {
  const terms = refundTerms(p);
  if (terms.insideWindow) {
    return `لو ألغيت دلوقتي، الإيداع مش بيرجع: الميعاد فاضل عليه أقل من ${latin(terms.hours)} ساعة.`;
  }
  if (terms.deadlineDisplay) {
    return `لو ألغيت قبل ${latin(terms.deadlineDisplay)}، الإيداع بيرجع كامل.`;
  }
  return (p.policy && p.policy.lines && p.policy.lines[0]) || '';
}

/* The same term, stated before the patient pays rather than after. */
function payTermsNote(p) {
  const terms = refundTerms(p);
  if (terms.insideWindow) {
    return `<p class="hint" data-refund-notice="closed">الإيداع ده مش بيرجع لو ألغيت: الميعاد فاضل عليه أقل من ${esc(latin(terms.hours))} ساعة، والإلغاء في آخر ${esc(latin(terms.hours))} ساعة بيتحسب الإيداع.</p>`;
  }
  if (terms.deadlineDisplay) {
    return `<p class="hint" data-refund-notice="open">لو ألغيت قبل ${esc(latin(terms.deadlineDisplay))}، الإيداع بيرجع كامل.</p>`;
  }
  return '';
}

function cancelCard(p) {
  if (!p.actions.canCancel) return '';
  return `<form method="post" action="/b/${esc(p.code)}/cancel" class="pcard"
    onsubmit="return confirm('تأكيد إلغاء الحجز؟')">
  <h2>إلغاء الحجز</h2>
  <input type="hidden" name="csrf" value="${esc(p.csrf)}">
  <label for="reason">سبب الإلغاء (اختياري)</label>
  <input id="reason" name="reason" maxlength="200" placeholder="مثلاً: الميعاد مش مناسب">
  <button class="btn danger" type="submit" style="margin-top:12px">إلغاء الحجز</button>
  <p class="hint">${esc(cancelTermsLine(p))}</p>
</form>`;
}

function rescheduleCard(p) {
  if (!p.actions.canReschedule) return '';
  return `<div class="pcard" id="pk" data-svc="${esc(p.service.slug)}">
  <h2>تعديل الميعاد</h2>
  <div class="pk-days" id="pkDays" aria-busy="true" aria-label="أيام الأسبوع"></div>
  <div class="pk-slots" id="pkSlots" aria-live="polite"></div>
  <div class="pk-msg" id="pkMsg">اختار يوم بعدين اختار ساعة.</div>
  <form method="post" action="/b/${esc(p.code)}/reschedule" id="pkForm">
    <input type="hidden" name="csrf" value="${esc(p.csrf)}">
    <input type="hidden" name="date" id="pkDate">
    <input type="hidden" name="time" id="pkTime">
    <button class="btn ghost" type="submit" id="pkGo" disabled style="margin-top:12px">غيّر الميعاد</button>
  </form>
  <p class="hint">الإيداع بيمشي مع الميعاد الجديد. التعديل متاح لحد ساعتين قبل الميعاد.</p>
</div>`;
}

const PICKER_JS = `<script>
(function(){
  var box=document.getElementById('pk'); if(!box) return;
  var svc=box.dataset.svc,
      daysEl=document.getElementById('pkDays'), slotsEl=document.getElementById('pkSlots'),
      msgEl=document.getElementById('pkMsg'), dateIn=document.getElementById('pkDate'),
      timeIn=document.getElementById('pkTime'), go=document.getElementById('pkGo'),
      WD=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'],
      MO=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'],
      sel={date:null,time:null};
  function latin(s){return String(s==null?'':s).replace(/[٠-٩]/g,function(c){return '٠١٢٣٤٥٦٧٨٩'.indexOf(c);});}
  function get(u){return fetch(u,{headers:{'Accept':'application/json'}}).then(function(r){
    return r.json().then(function(j){ if(!r.ok) throw new Error((j&&j.messageAr)||('HTTP '+r.status)); return j; });});}
  function q(o){var a=[],k;for(k in o){if(o[k]!=null&&o[k]!=='')a.push(encodeURIComponent(k)+'='+encodeURIComponent(o[k]));}return a.length?'?'+a.join('&'):'';}
  function el(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n;}
  function ready(){
    var ok=!!(sel.date&&sel.time); go.disabled=!ok;
    dateIn.value=sel.date||''; timeIn.value=sel.time||'';
  }
  function loadSlots(date){
    slotsEl.innerHTML=''; msgEl.textContent='بنجيب المواعيد...';
    get('/api/availability'+q({service:svc,date:date})).then(function(j){
      slotsEl.innerHTML='';
      if(!j.isOpen){ msgEl.textContent='العيادة مقفولة اليوم ده.'; return; }
      var free=0;
      (j.slots||[]).forEach(function(s){
        var b=el('button','pk-slot',latin(s.start)); b.type='button'; b.setAttribute('aria-pressed','false');
        if(s.state==='available'){ free++;
          b.addEventListener('click',function(){
            Array.prototype.forEach.call(slotsEl.querySelectorAll('.pk-slot'),function(x){x.classList.remove('on');x.setAttribute('aria-pressed','false');});
            b.classList.add('on'); b.setAttribute('aria-pressed','true'); sel.time=s.start; ready();
            msgEl.textContent='الميعاد الجديد: '+latin(s.start)+' · '+date;
          });
        } else { b.disabled=true; }
        slotsEl.appendChild(b);
      });
      msgEl.textContent=free?'اختار ساعة من الفاضي.':'مفيش مواعيد فاضية في اليوم ده.';
      if(!free) msgEl.textContent='مفيش مواعيد فاضية في اليوم ده. جرّب يوم تاني.';
    }).catch(function(e){ msgEl.textContent=e.message||'مش قادرين نجيب المواعيد.'; });
  }
  get('/api/availability/days'+q({service:svc,days:7})).then(function(j){
    daysEl.innerHTML=''; daysEl.removeAttribute('aria-busy');
    (j.days||[]).forEach(function(d,i){
      var p=String(d.date).split('-'), dt=new Date(+p[0],+p[1]-1,+p[2]);
      var b=el('button','pk-day'); b.type='button'; b.setAttribute('aria-pressed','false');
      b.appendChild(el('span','w',WD[dt.getDay()]));
      b.appendChild(el('span','d',String(dt.getDate())));
      b.appendChild(el('span','m',MO[dt.getMonth()]));
      if(!d.isOpen) b.disabled=true;
      if(i===0){ b.classList.add('on'); b.setAttribute('aria-pressed','true'); sel.date=d.date; loadSlots(d.date); }
      b.addEventListener('click',function(){
        Array.prototype.forEach.call(daysEl.querySelectorAll('.pk-day'),function(x){x.classList.remove('on');x.setAttribute('aria-pressed','false');});
        b.classList.add('on'); b.setAttribute('aria-pressed','true'); sel.date=d.date; sel.time=null; ready(); loadSlots(d.date);
      });
      daysEl.appendChild(b);
    });
  }).catch(function(e){ daysEl.innerHTML=''; msgEl.textContent=e.message||'مش قادرين نجيب الأيام.'; });
})();
</script>`;

function eventsBlock(p) {
  if (!p.events || !p.events.length) return '';
  return `<details class="pcard">
  <summary style="cursor:pointer;font-size:13.5px;font-weight:800;color:var(--navy)">سجل الحجز</summary>
  <table><thead><tr><th>الوقت</th><th>الحدث</th><th>اللي عمله</th></tr></thead><tbody>
  ${p.events
    .map(
      (e) => `<tr><td class="num">${esc(latin(new Date(e.at).toLocaleString('ar-EG')))}</td>
      <td>${esc(e.type)}</td><td>${esc(e.actor)}</td></tr>`,
    )
    .join('')}
  </tbody></table>
</details>`;
}

const COUNTDOWN_JS = `<script>
(function(){var el=document.getElementById('remaining');if(!el)return;
var n=parseInt(el.textContent,10)||0;
setInterval(function(){if(n>0){n-=1;el.textContent=String(n);}},60000);})();
</script>`;

/* patient.verified is false from the hold until the signed webhook confirms. The
   backend deliberately refuses to merge a provisional row with an existing patient,
   so the page says so rather than implying a patient file exists. */
function provisionalCard(p) {
  if (!p.patient || p.patient.verified !== false) return '';
  return `<div class="pnote" style="margin-top:10px">
  <span class="pbadge">حجز مبدئي</span>
  <p style="margin-top:6px">الاسم والرقم محفوظين على الحجز ده بس، ومش مربوطين بأي ملف مريض قديم.
  الحجز بيتأكد أول ما الإيداع يتأكد.</p></div>`;
}

function bookingPage({ payload, view, methods = [], notice = null, error = null }) {
  const body = `
<h1 class="ph1">حجزك في سنان</h1>
<p class="psub">من هنا تعرف حالة الإيداع، وتعدّل الميعاد أو تلغيه.</p>
${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
${stateCard(view)}
${provisionalCard(payload)}
${appointmentCard(payload)}
${depositCard(payload, view)}
${payCard(payload, methods, view)}
${cancelCard(payload)}
${rescheduleCard(payload)}
${eventsBlock(payload)}
${COUNTDOWN_JS}
${PICKER_JS}`;
  return page({ title: `حجز ${payload.code}`, body });
}

function verifyPage({ code, error = null, demo = true }) {
  const body = `
<h1 class="ph1">افتح حجزك</h1>
<p class="psub">اكتب كود الحجز ورقم الموبايل اللي حجزت بيه.</p>
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/b/${esc(code)}/verify" class="pcard">
  <label for="phone">رقم الموبايل</label>
  <input id="phone" name="phone" type="tel" dir="ltr" inputmode="tel" placeholder="01X XXXX XXXX" required>
  <label for="otp">كود التحقق</label>
  <input id="otp" name="otp" dir="ltr" inputmode="numeric" placeholder="1234" required>
  ${demo ? '<p class="hint">كود التحقق في النسخة التجريبية ثابت: <span class="num">1234</span>، وبيتبعت فعليًا في النسخة الحقيقية.</p>' : ''}
  <button class="btn" type="submit" style="margin-top:12px">افتح الحجز</button>
</form>`;
  return page({ title: 'افتح حجزك', body });
}

function payPage({ providerRef, providerLabel, amountPiasters, currency, bookingCode }) {
  const body = `
<h1 class="ph1">${esc(providerLabel)}</h1>
<p class="psub">صفحة دفع تجريبية · الحجز <span class="num">${esc(bookingCode)}</span></p>
<div class="pcard">
  <h2>المبلغ المطلوب</h2>
  <div class="pbig">${money({ currency }, amountPiasters)}</div>
  <p class="hint">دي محاكاة لمزود الدفع. مفيش اتصال بأي مزود حقيقي ومفيش فلوس بتتحرك.</p>
  <form method="post" action="/demo/pay/${esc(providerRef)}" class="pform">
    <input type="hidden" name="outcome" value="paid">
    <button class="btn" type="submit">أكد الدفع (تجريبي)</button>
  </form>
  <form method="post" action="/demo/pay/${esc(providerRef)}" class="pform">
    <input type="hidden" name="outcome" value="failed">
    <button class="btn ghost" type="submit">خلي الدفع يفشل (تجريبي)</button>
  </form>
  <p class="hint">مرجع العملية <span class="num">${esc(providerRef)}</span></p>
</div>`;
  return page({ title: 'دفع تجريبي', body });
}

module.exports = { bookingPage, verifyPage, payPage };

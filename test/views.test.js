'use strict';
/**
 * The patient views render display strings the API composes and read the money
 * unit from the payload. These tests pin that contract: no re-formatting of a
 * deadline, no assumed currency, and the provisional state told honestly.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { bookingPage } = require('../src/views/patient.js');

function payload(over = {}) {
  return {
    code: 'SN-TEST01',
    status: 'PENDING_DEPOSIT',
    csrf: 'csrf-token',
    service: { slug: 'root-canal', titleAr: 'علاج عصب' },
    clinic: { addressAr: 'شارع الجمهورية، فوق صيدلية النور', floorNoteAr: 'الدور التاني، فيه أسانسور' },
    doctor: { nameAr: 'د. عمر لطفي', specialtyAr: 'حشو وعلاج العصب' },
    dateDisplay: 'الثلاثاء، ٢٢ ديسمبر ٢٠٢٦',
    timeDisplay: '٠٤:٣٠ م',
    durationMinutes: 60,
    pricePiasters: 90000,
    depositPiasters: 18000,
    holdExpiresAt: 1797852535250,
    holdExpiresAtDisplay: '٠١:٢٨ م',
    holdRemainingMinutes: 30,
    currency: 'EGP',
    payment: null,
    refunds: [],
    policy: { lines: ['الإيداع بيترجع كامل لو ألغيت قبل الميعاد بأكتر من ٢٤ ساعة.'] },
    actions: { canPay: true, canCancel: true, canReschedule: true },
    events: [],
    patient: { verified: false },
    ...over,
  };
}

const view = {
  state: 'pending',
  icon: 'clock',
  labelAr: 'مستني الدفع',
  sentenceAr: 'الميعاد محجوز لك.',
};

const methods = [{ id: 'instapay', labelAr: 'إنستاباي', noteAr: 'تحويل فوري' }];

function render(p) {
  return bookingPage({ payload: p, view, methods });
}

test('the money unit comes from the payload, never from the template', () => {
  const egp = render(payload());
  assert.match(egp, /180<\/span> ج\.م/);
  const other = render(payload({ currency: 'USD' }));
  assert.match(other, /180<\/span> USD/);
  assert.doesNotMatch(other, /ج\.م/, 'a template that hardcodes EGP is wrong in a second market');
});

test('the payment currency is read when the booking does not carry one', () => {
  const p = payload({
    currency: undefined,
    payment: { method: 'instapay', providerRef: 'instapay_abc', currency: 'USD', status: 'PAID' },
  });
  assert.match(render(p), /USD/);
});

test('the refund deadline is the API display string, not a second opinion', () => {
  const p = payload({ refundDeadlineAt: 1797862535250, refundDeadlineDisplay: 'الثلاثاء، ٢٢ ديسمبر في ٠٤:٣٠ م' });
  const html = render(p);
  assert.match(html, /الثلاثاء، 22 ديسمبر في 04:30 م/, 'rendered from the display string, Latin digits');
  assert.match(html, /data-refund-deadline="1797862535250"/, 'the timestamp rides along for the client');
  assert.doesNotMatch(render(payload()), /باسترداد كامل/, 'no row when the payload has no deadline');
});

test('the paid-at line uses the display string and never leaks an ISO timestamp', () => {
  const p = payload({
    payment: {
      method: 'instapay',
      providerRef: 'instapay_abc',
      status: 'PAID',
      currency: 'EGP',
      paidAt: '2026-12-21T10:02:00.000Z',
      paidAtDisplay: 'الاثنين، ٢١ ديسمبر في ١٢:٠٢ م',
    },
  });
  const html = render(p);
  assert.match(html, /اتأكد/);
  assert.match(html, /الاثنين، 21 ديسمبر في 12:02 م/);
  assert.doesNotMatch(html, /2026-12-21T10:02/, 'a raw ISO string must not reach an Arabic sentence');
});

test('a provisional patient is said plainly, a verified one is not labelled', () => {
  assert.match(render(payload()), /حجز مبدئي/);
  assert.doesNotMatch(render(payload({ patient: { verified: true } })), /حجز مبدئي/);
  assert.doesNotMatch(render(payload({ patient: undefined })), /حجز مبدئي/);
});

/* Inside the refund window there is no deadline left to print: the anchor is the
   appointment minus the window, which for a booking made inside it is a moment in the
   past. The page used to print that past date ("آخر ميعاد للاسترجاع الكامل · خلص")
   directly above a cancel card still promising a full refund. */
const INSIDE = {
  refundDeadlineAt: 1797000000000,
  refundDeadlineDisplay: 'الأحد، ٢٠ ديسمبر في ٠٤:٣٠ م',
  policy: {
    lines: [
      'الإيداع بيترجع كامل لو ألغيت قبل الميعاد بأكتر من ٢٤ ساعة.',
      'الإلغاء في آخر ٢٤ ساعة أو عدم الحضور بيتحسب الإيداع.',
    ],
    cancelWindowHours: 24,
    insideWindow: true,
  },
};

const OUTSIDE = {
  refundDeadlineAt: 1797862535250,
  refundDeadlineDisplay: 'الثلاثاء، ٢٢ ديسمبر في ٠٤:٣٠ م',
  policy: {
    lines: [
      'الإيداع بيترجع كامل لو ألغيت قبل الميعاد بأكتر من ٢٤ ساعة.',
      'الإلغاء في آخر ٢٤ ساعة أو عدم الحضور بيتحسب الإيداع.',
    ],
    cancelWindowHours: 24,
    insideWindow: false,
  },
};

test('inside the refund window the page states the term, never a past deadline', () => {
  const html = render(payload(INSIDE));
  assert.doesNotMatch(html, /آخر ميعاد للاسترجاع الكامل/, 'no deadline row once the window is closed');
  assert.doesNotMatch(html, /٢٠ ديسمبر/, 'a past date is never printed');
  assert.doesNotMatch(html, /data-refund-deadline=/, 'and the client gets no timestamp to count down to');
  assert.match(html, /data-refund-window="closed"/);
  assert.match(html, /الإيداع مش بيرجع/, 'the term is said in words');
  assert.match(html, /data-refund-notice="closed"/, 'the same term is visible before paying');
  assert.doesNotMatch(html, /بيترجع كامل/, 'the clinic line that cannot apply to this booking is not printed');
});

test('inside the window the cancel card does not promise a refund this booking cannot get', () => {
  const html = render(payload(INSIDE));
  const at = html.indexOf('إلغاء الحجز');
  const card = html.slice(at, at + 900);
  assert.ok(at > -1, 'the cancel card is rendered');
  assert.doesNotMatch(card, /بيترجع كامل/, 'the clinic policy line would be false for this booking');
  assert.match(card, /مش بيرجع/);
});

test('outside the window the deadline and the promise are the real ones', () => {
  const html = render(payload(OUTSIDE));
  assert.match(html, /آخر ميعاد للاسترجاع الكامل/);
  assert.match(html, /الثلاثاء، 22 ديسمبر في 04:30 م/);
  assert.match(html, /data-refund-notice="open"/);
  assert.doesNotMatch(html, /الإيداع مش بيرجع/);
  const at = html.indexOf('إلغاء الحجز');
  assert.match(html.slice(at, at + 900), /بيرجع كامل/, 'outside the window the promise is true');
});

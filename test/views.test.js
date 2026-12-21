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

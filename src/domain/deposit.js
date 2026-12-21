'use strict';
const crypto = require('node:crypto');
const { AppError } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { withBusyRetry } = require('../db');
const { getProvider } = require('../payments');
const {
  getBooking,
  addEvent,
  releaseExpiredHolds,
  isDoctorFree,
  mergeContactIntoPatient,
} = require('./booking');
const { createRefund } = require('./refund');
const { cellsBetween } = require('./availability');

function latestPayment(db, bookingId) {
  return db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(bookingId);
}

/**
 * Step 4: start the deposit. Idempotency is enforced by the caller's
 * Idempotency-Key; here we also refuse to open a second live payment for one booking.
 * The hold is extended once, so it cannot expire mid-payment.
 */
function startDeposit(db, { bookingId, method, now = Date.now() }) {
  releaseExpiredHolds(db, now, { bookingId });
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  if (booking.status === 'EXPIRED') throw new AppError('HOLD_EXPIRED');
  if (booking.status === 'CANCELLED') throw new AppError('CONFLICT', { messageAr: 'الحجز ملغي.' });

  const existing = latestPayment(db, bookingId);
  if (existing && ['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(existing.status)) {
    return { payment: existing, booking, alreadyPaid: true };
  }
  if (existing && existing.status === 'PROCESSING') throw new AppError('PAYMENT_PENDING');
  if (existing && existing.status === 'INITIATED' && existing.method === method) {
    return { payment: existing, booking, reused: true };
  }

  const provider = getProvider(method);
  const settings = getSettings(db);

  const run = db.transaction(() => {
    if (existing && existing.status === 'INITIATED') {
      db.prepare("UPDATE payments SET status = 'FAILED', failed_at = ?, updated_at = ?, last_callback_json = ? WHERE id = ?")
        .run(now, now, JSON.stringify({ reason: 'superseded_by_new_method' }), existing.id);
    }

    const intent = provider.createIntent({
      payment: { amountPiasters: booking.deposit_piasters },
      booking,
      amountPiasters: booking.deposit_piasters,
    });

    const info = db
      .prepare(
        `INSERT INTO payments (booking_id, provider, method, amount_piasters, status, provider_ref,
           idempotency_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'INITIATED', ?, ?, ?, ?)`,
      )
      .run(
        bookingId,
        provider.name,
        method,
        booking.deposit_piasters,
        intent.providerRef,
        `deposit:${bookingId}:${crypto.randomUUID()}`,
        now,
        now,
      );

    // Extend the hold once: the patient is now inside a payment flow.
    let holdExpiresAt = booking.hold_expires_at;
    let extended = booking.hold_extended;
    if (!booking.hold_extended && booking.status !== 'CONFIRMED') {
      holdExpiresAt = now + settings.holdMinutes * 60 * 1000;
      extended = 1;
    }

    db.prepare(
      `UPDATE bookings SET status = CASE WHEN status = 'HELD' THEN 'PENDING_DEPOSIT' ELSE status END,
         hold_expires_at = ?, hold_extended = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
    ).run(holdExpiresAt, extended, now, bookingId);

    addEvent(db, bookingId, 'payment.initiated', 'patient', { provider: provider.name, amountPiasters: booking.deposit_piasters }, now);

    return {
      payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(info.lastInsertRowid),
      redirectUrl: intent.redirectUrl,
      instructionsAr: intent.instructionsAr,
    };
  });

  const result = withBusyRetry(() => run.immediate());
  return { ...result, booking: getBooking(db, bookingId) };
}

/**
 * A verified webhook is the only path to PAID. Replays are no-ops: the update is
 * guarded on the current status, so a second identical callback changes nothing.
 */
function applyCallback(db, { provider, rawBody, headers, now = Date.now() }) {
  const parsed = provider.verifyCallback({ rawBody, headers });
  if (!parsed.ok) {
    throw new AppError('FORBIDDEN', { messageAr: 'توقيع مزود الدفع مش صحيح.' });
  }

  const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ?').get(parsed.providerRef);
  if (!payment) throw new AppError('NOT_FOUND', { messageAr: 'مرجع الدفع مش موجود.' });
  if (payment.provider !== provider.name) throw new AppError('FORBIDDEN');

  const booking = getBooking(db, payment.booking_id);
  if (!booking) throw new AppError('NOT_FOUND');

  if (parsed.status === 'failed') {
    const result = db
      .prepare("UPDATE payments SET status = 'FAILED', failed_at = ?, updated_at = ?, last_callback_json = ? WHERE id = ? AND status IN ('INITIATED','PROCESSING')")
      .run(now, now, JSON.stringify(parsed), payment.id);
    if (result.changes === 0) return { changed: false, outcome: 'already_handled', payment: latestPayment(db, booking.id) };
    addEvent(db, booking.id, 'payment.failed', 'provider', { reason: parsed.reason }, now);
    return { changed: true, outcome: 'failed', payment: latestPayment(db, booking.id) };
  }

  if (parsed.status === 'processing') {
    db.prepare("UPDATE payments SET status = 'PROCESSING', updated_at = ?, last_callback_json = ? WHERE id = ? AND status = 'INITIATED'")
      .run(now, JSON.stringify(parsed), payment.id);
    return { changed: true, outcome: 'processing', payment: latestPayment(db, booking.id) };
  }

  if (parsed.status !== 'paid') {
    throw new AppError('VALIDATION', { fields: { status: 'حالة الدفع غير معروفة.' } });
  }
  if (parsed.amountPiasters !== payment.amount_piasters) {
    throw new AppError('CONFLICT', { messageAr: 'المبلغ في تأكيد الدفع مش مطابق للمطلوب.' });
  }
  const expectedCurrency = payment.currency || booking.currency || 'EGP';
  if ((parsed.currency || 'EGP') !== expectedCurrency) {
    throw new AppError('CONFLICT', { messageAr: 'عملة الدفع مش مطابقة لعملة الحجز.' });
  }

  // A late confirmation can arrive for an intent we already marked FAILED when the
  // hold expired. That is allowed, but never while another live payment exists.
  const otherLive = db
    .prepare(
      "SELECT id FROM payments WHERE booking_id = ? AND id <> ? AND status IN ('INITIATED','PROCESSING','PAID','REFUND_PENDING')",
    )
    .get(payment.booking_id, payment.id);
  if (otherLive) {
    throw new AppError('CONFLICT', { messageAr: 'فيه محاولة دفع تانية على نفس الحجز، اتأكد من الحالة قبل ما تأكد الدفع ده.' });
  }

  const run = db.transaction(() => {
    const guard = db
      .prepare("UPDATE payments SET status = 'PAID', paid_at = ?, updated_at = ?, verified_via = 'webhook', last_callback_json = ? WHERE id = ? AND status IN ('INITIATED','PROCESSING','FAILED')")
      .run(now, now, JSON.stringify(parsed), payment.id);

    if (guard.changes === 0) {
      return { changed: false, outcome: 'already_handled' };
    }

    const fresh = getBooking(db, booking.id);

    // Paid after the hold expired: the slot may already belong to someone else.
    if (fresh.status === 'EXPIRED' || fresh.status === 'CANCELLED') {
      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(fresh.service_id);
      const cells = cellsBetween(fresh.starts_at, fresh.ends_at);
      const slotFree = fresh.status === 'EXPIRED' && isDoctorFree(db, fresh.doctor_id, cells, now);

      if (slotFree) {
        db.prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?")
          .run(now, fresh.id);
        db.prepare("UPDATE booking_slots SET state = 'confirmed' WHERE booking_id = ?").run(fresh.id);
        mergeContactIntoPatient(db, fresh.id, now);
        addEvent(db, fresh.id, 'payment.paid_after_expiry', 'provider', { slotRecovered: true, serviceId: service.id }, now);
        return { changed: true, outcome: 'paid_after_expiry_confirmed' };
      }

      const refund = createRefund(db, {
        payment: { ...payment, amount_piasters: payment.amount_piasters },
        bookingId: fresh.id,
        amountPiasters: payment.amount_piasters,
        kind: 'automatic',
        reason: 'paid_after_expiry_slot_taken',
        actor: 'system',
        idempotencyKey: `paid-after-expiry:${payment.id}`,
        now,
      });
      addEvent(db, fresh.id, 'payment.paid_after_expiry', 'provider', {
        slotRecovered: false,
        refund: { id: refund.refund.id, amountPiasters: refund.refund.amount_piasters },
      }, now);
      return { changed: true, outcome: 'paid_after_expiry_refunded' };
    }

    db.prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?")
      .run(now, fresh.id);
    db.prepare("UPDATE booking_slots SET state = 'confirmed' WHERE booking_id = ?").run(fresh.id);
    // Only now does the booking join the patient register.
    mergeContactIntoPatient(db, fresh.id, now);
    addEvent(db, fresh.id, 'payment.paid', 'provider', { amountPiasters: payment.amount_piasters }, now);
    return { changed: true, outcome: 'confirmed' };
  });

  const result = withBusyRetry(() => run.immediate());
  return { ...result, payment: latestPayment(db, booking.id), booking: getBooking(db, booking.id) };
}

/** Staff-side "verify payment": re-ask the provider, then apply the same guarded update. */
function verifyWithProvider(db, { paymentId, staffId, now = Date.now() }) {
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!payment) throw new AppError('NOT_FOUND');
  const provider = getProvider(payment.provider);
  const remote = provider.queryStatus({ payment });
  const booking = getBooking(db, payment.booking_id);

  let changed = false;
  if (remote.status === 'paid' && !['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(payment.status)) {
    db.prepare("UPDATE payments SET status = 'PAID', paid_at = ?, updated_at = ?, verified_via = 'webhook' WHERE id = ? AND status IN ('INITIATED','PROCESSING')")
      .run(now, now, payment.id);
    db.prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ?, version = version + 1 WHERE id = ? AND status IN ('HELD','PENDING_DEPOSIT')")
      .run(now, booking.id);
    db.prepare("UPDATE booking_slots SET state = 'confirmed' WHERE booking_id = ?").run(booking.id);
    addEvent(db, booking.id, 'payment.verified_by_staff', 'staff', { staffId, remote }, now);
    changed = true;
  }
  return { changed, providerStatus: remote.status, payment: latestPayment(db, booking.id) };
}

/**
 * Manual payment recording: reception and admin only, needs the method, the receipt
 * number and a reason, and writes an audit entry.
 */
function recordManualPayment(db, { bookingId, staffId, method, receiptNumber, reason, now = Date.now() }) {
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  if (['EXPIRED', 'CANCELLED'].includes(booking.status)) throw new AppError('HOLD_EXPIRED');

  const existing = latestPayment(db, bookingId);
  if (existing && ['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(existing.status)) {
    throw new AppError('CONFLICT', { messageAr: 'الإيداع مسجل مدفوع بالفعل.' });
  }

  const run = db.transaction(() => {
    if (existing && ['INITIATED', 'PROCESSING'].includes(existing.status)) {
      db.prepare("UPDATE payments SET status = 'FAILED', failed_at = ?, updated_at = ?, last_callback_json = ? WHERE id = ?")
        .run(now, now, JSON.stringify({ reason: 'manual_payment_recorded' }), existing.id);
    }
    const info = db
      .prepare(
        `INSERT INTO payments (booking_id, provider, method, amount_piasters, status, provider_ref,
           idempotency_key, created_at, updated_at, paid_at, verified_via, verified_by_staff_id,
           receipt_number, manual_reason)
         VALUES (?, 'manual', ?, ?, 'PAID', ?, ?, ?, ?, ?, 'staff_manual', ?, ?, ?)`,
      )
      .run(
        bookingId,
        method,
        booking.deposit_piasters,
        `manual_${crypto.randomBytes(6).toString('hex')}`,
        `manual:${bookingId}:${receiptNumber}`,
        now,
        now,
        now,
        staffId,
        receiptNumber,
        reason,
      );
    db.prepare("UPDATE bookings SET status = 'CONFIRMED', hold_expires_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?")
      .run(now, bookingId);
    db.prepare("UPDATE booking_slots SET state = 'confirmed' WHERE booking_id = ?").run(bookingId);
    mergeContactIntoPatient(db, bookingId, now);
    addEvent(db, bookingId, 'payment.recorded_manually', 'staff', { staffId, receiptNumber, method }, now);
    return db.prepare('SELECT * FROM payments WHERE id = ?').get(info.lastInsertRowid);
  });

  return withBusyRetry(() => run.immediate());
}

/** Staff refund at any time, regardless of the window. */
function refundByStaff(db, { bookingId, staffId, reason, amountPiasters = null, now = Date.now() }) {
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  const payment = db
    .prepare("SELECT * FROM payments WHERE booking_id = ? AND status IN ('PAID','REFUND_PENDING') ORDER BY id DESC")
    .get(bookingId);
  if (!payment) throw new AppError('CONFLICT', { messageAr: 'مفيش إيداع مدفوع يترجع.' });

  const provider = payment.provider === 'manual' ? null : getProvider(payment.provider);
  const result = db.transaction(() => {
    const refund = createRefund(db, {
      payment,
      bookingId,
      amountPiasters,
      kind: 'manual',
      reason: reason || 'staff_refund',
      actor: `staff:${staffId}`,
      staffId,
      idempotencyKey: `staff-refund:${bookingId}:${payment.id}`,
      now,
    });
    if (provider) {
      const settled = provider.refund({ payment, amountPiasters: refund.refund.amount_piasters });
      db.prepare('UPDATE refunds SET provider_ref = ? WHERE id = ?').run(settled.refundRef, refund.refund.id);
    }
    addEvent(db, bookingId, 'payment.refunded_by_staff', 'staff', {
      staffId,
      amountPiasters: refund.refund.amount_piasters,
      reason,
    }, now);
    return refund.refund;
  })();

  return result;
}

/**
 * Reconciliation: a payment stuck in PROCESSING is re-queried at the provider. If the
 * provider says it is paid, the normal verified path applies it; if it says failed, it is
 * closed out. Staff can also press the verify button for one payment.
 */
function reconcileProcessing(db, { now = Date.now(), olderThanMinutes = 10 } = {}) {
  const cutoff = now - olderThanMinutes * 60 * 1000;
  const rows = db
    .prepare("SELECT * FROM payments WHERE status = 'PROCESSING' AND updated_at <= ? ORDER BY id LIMIT 50")
    .all(cutoff);
  const results = [];
  for (const payment of rows) {
    try {
      const result = verifyWithProvider(db, { paymentId: payment.id, staffId: null, now });
      results.push({ paymentId: payment.id, providerStatus: result.providerStatus, changed: result.changed });
    } catch (err) {
      results.push({ paymentId: payment.id, error: err.code || err.message });
    }
  }
  return results;
}

module.exports = {
  latestPayment,
  startDeposit,
  applyCallback,
  verifyWithProvider,
  recordManualPayment,
  refundByStaff,
  reconcileProcessing,
};

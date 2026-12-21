'use strict';
const { AppError, validation } = require('../http/errors');

/** Total already refunded for a payment. */
function refundedTotal(db, paymentId) {
  return db.prepare('SELECT COALESCE(SUM(amount_piasters), 0) AS total FROM refunds WHERE payment_id = ?').get(paymentId).total;
}

/**
 * Create a refund. Idempotent by key, and capped at paid minus already refunded.
 * kind is 'automatic' (the cancellation rule did it) or 'manual' (a person did).
 */
function createRefund(db, { payment, bookingId, amountPiasters, kind, reason, actor, staffId = null, idempotencyKey, now = Date.now() }) {
  // The amount is the one number a person can type into this path, so it is checked here
  // rather than in each route. A negative or non-numeric amount used to reach the
  // `CHECK (amount_piasters > 0)` constraint and come back as an opaque 500; a caller has
  // to be told which field is wrong. `null` still means "the rest of the deposit".
  if (amountPiasters != null && (!Number.isInteger(amountPiasters) || amountPiasters <= 0)) {
    throw validation({ amount: 'المبلغ لازم يكون رقم موجب بالجنيه.' });
  }
  const existing = db.prepare('SELECT * FROM refunds WHERE idempotency_key = ?').get(idempotencyKey);
  if (existing) return { refund: existing, created: false };

  const paid = payment.amount_piasters;
  const already = refundedTotal(db, payment.id);
  const remaining = paid - already;
  if (remaining <= 0) throw new AppError('CONFLICT', { messageAr: 'الإيداع اترجع بالكامل قبل كده.' });
  const amount = Math.min(amountPiasters ?? remaining, remaining);

  const info = db
    .prepare(
      `INSERT INTO refunds (payment_id, booking_id, amount_piasters, kind, reason, actor, staff_id,
         idempotency_key, created_at, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(payment.id, bookingId, amount, kind, reason || null, actor, staffId, idempotencyKey, now, now);

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(info.lastInsertRowid);
  const totalRefunded = refundedTotal(db, payment.id);
  const status = totalRefunded >= paid ? 'REFUNDED' : 'REFUND_PENDING';
  db.prepare('UPDATE payments SET status = ?, updated_at = ? WHERE id = ?').run(status, now, payment.id);
  return { refund, created: true };
}

module.exports = { createRefund, refundedTotal };

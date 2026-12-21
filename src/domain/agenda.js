'use strict';
const { AppError } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { releaseExpiredHolds, bookingPayload } = require('./booking');
const { depositView } = require('./deposit-state');
const { localToUtc, DAY, todayStr, isoLocal, formatLocalTime } = require('./time');

const STATUS_LABELS = {
  HELD: 'محجوز مؤقتًا',
  PENDING_DEPOSIT: 'مستني الإيداع',
  CONFIRMED: 'متأكد',
  ARRIVED: 'وصل',
  IN_CHAIR: 'في الكرسي',
  DONE: 'خلص',
  EXPIRED: 'انتهى',
  CANCELLED: 'ملغي',
};

const DEPOSIT_TONES = {
  confirmed: 'ok',
  pending: 'warn',
  processing: 'warn',
  failed: 'bad',
  expired: 'bad',
  cancelled: 'bad',
  forfeited: 'bad',
  refunded: 'ok',
  paid_after_expiry: 'warn',
};

/**
 * The day's queue. HELD bookings are not in it: the patient has not even given their
 * details yet, so the front desk should not be looking at them.
 */
function agendaForDay(db, { dateStr = todayStr(), doctorId = null, now = Date.now() } = {}) {
  releaseExpiredHolds(db, now);
  const dayStart = localToUtc(dateStr, '00:00');
  const dayEnd = dayStart + DAY;
  const params = [dayStart, dayEnd];
  let sql = `
    SELECT b.id, b.code, b.status, b.starts_at, b.ends_at, b.duration_minutes, b.price_piasters,
           b.deposit_piasters, b.hold_expires_at, b.patient_id,
           s.title_ar AS service, d.name_ar AS doctor, d.id AS doctor_id,
           COALESCE(b.contact_name, p.full_name) AS patient,
           COALESCE(b.contact_phone, p.phone) AS phone
      FROM bookings b
      JOIN services s ON s.id = b.service_id
      JOIN doctors d ON d.id = b.doctor_id
      JOIN patients p ON p.id = b.patient_id
     WHERE b.starts_at >= ? AND b.starts_at < ? AND b.status <> 'HELD'`;
  if (doctorId) {
    sql += ' AND b.doctor_id = ?';
    params.push(doctorId);
  }
  sql += ' ORDER BY b.starts_at';

  const rows = db.prepare(sql).all(...params);
  const items = rows.map((row) => {
    const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(row.id);
    const refunds = payment ? db.prepare('SELECT * FROM refunds WHERE payment_id = ?').all(payment.id) : [];
    const deposit = depositView({ bookingStatus: row.status, payment, refunds });
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      statusLabel: STATUS_LABELS[row.status] || row.status,
      time: formatLocalTime(row.starts_at),
      startsAtLocal: isoLocal(row.starts_at),
      durationMinutes: row.duration_minutes,
      patient: row.patient,
      phone: row.phone,
      patientId: row.patient_id,
      service: row.service,
      doctor: row.doctor,
      doctorId: row.doctor_id,
      pricePiasters: row.price_piasters,
      depositPiasters: row.deposit_piasters,
      deposit: { ...deposit, tone: DEPOSIT_TONES[deposit.state] || '' },
      paymentStatus: payment ? payment.status : null,
      paidPiasters: payment && ['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(payment.status) ? payment.amount_piasters : 0,
      refundedPiasters: refunds.reduce((sum, r) => sum + r.amount_piasters, 0),
      paymentMethod: payment ? payment.method : null,
      holdExpiresAt: row.hold_expires_at,
    };
  });

  return {
    date: dateStr,
    items,
    // The buckets are exhaustive on purpose: a receptionist reading four numbers next to
    // a total expects them to add up to that total.
    summary: {
      total: items.length,
      confirmed: items.filter((i) => i.status === 'CONFIRMED').length,
      inProgress: items.filter((i) => ['ARRIVED', 'IN_CHAIR', 'DONE'].includes(i.status)).length,
      awaitingDeposit: items.filter((i) => i.status === 'PENDING_DEPOSIT').length,
      closed: items.filter((i) => ['CANCELLED', 'EXPIRED'].includes(i.status)).length,
      refundedPiasters: items.reduce((sum, i) => sum + i.refundedPiasters, 0),
      heldPiasters: items.reduce((sum, i) => sum + (i.deposit.state === 'forfeited' ? i.paidPiasters : 0), 0),
    },
  };
}

const STATUS_FLOW = {
  CONFIRMED: ['ARRIVED', 'IN_CHAIR', 'DONE'],
  ARRIVED: ['IN_CHAIR', 'DONE'],
  IN_CHAIR: ['DONE'],
  PENDING_DEPOSIT: [],
  HELD: [],
  DONE: [],
  CANCELLED: [],
  EXPIRED: [],
};

function setBookingStatus(db, { bookingId, status, staffId, now = Date.now() }) {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  const allowed = STATUS_FLOW[booking.status] || [];
  if (!allowed.includes(status)) {
    throw new AppError('CONFLICT', {
      messageAr: `مش ممكن تنقل الحجز من ${STATUS_LABELS[booking.status] || booking.status} لـ ${STATUS_LABELS[status] || status}.`,
    });
  }
  db.prepare(
    `UPDATE bookings SET status = ?, updated_at = ?, version = version + 1,
       arrived_at = CASE WHEN ? = 'ARRIVED' THEN ? ELSE arrived_at END,
       done_at = CASE WHEN ? = 'DONE' THEN ? ELSE done_at END
     WHERE id = ?`,
  ).run(status, now, status, now, status, now, bookingId);

  db.prepare('INSERT INTO booking_events (booking_id, type, actor, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(bookingId, `booking.${status.toLowerCase()}`, 'staff', JSON.stringify({ staffId }), now);
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
}

function staffBookingView(db, bookingId, { now = Date.now() } = {}) {
  const payload = bookingPayload(db, bookingId, { now });
  if (!payload) return null;
  const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(bookingId);
  const refunds = payment ? db.prepare('SELECT * FROM refunds WHERE payment_id = ?').all(payment.id) : [];
  const intake = db.prepare('SELECT * FROM patient_intake WHERE booking_id = ?').get(bookingId);
  const payments = db
    .prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id')
    .all(bookingId)
    .map((p) => ({
      id: p.id,
      provider: p.provider,
      method: p.method,
      amountPiasters: p.amount_piasters,
      status: p.status,
      providerRef: p.provider_ref,
      createdAt: new Date(p.created_at).toISOString(),
      paidAt: p.paid_at ? new Date(p.paid_at).toISOString() : null,
      verifiedVia: p.verified_via,
      receiptNumber: p.receipt_number,
      manualReason: p.manual_reason,
    }));

  return {
    ...payload,
    statusLabel: STATUS_LABELS[payload.status] || payload.status,
    deposit: {
      ...depositView({ bookingStatus: payload.status, payment, refunds }),
      tone: DEPOSIT_TONES[depositView({ bookingStatus: payload.status, payment, refunds }).state] || '',
      amountPiasters: payload.depositPiasters,
    },
    payments,
    intake: intake
      ? {
          chiefComplaint: intake.chief_complaint,
          conditions: JSON.parse(intake.conditions_json || '[]'),
          allergies: intake.allergies,
          medications: intake.medications,
          smoker: intake.smoker,
          pregnant: intake.pregnant,
          notes: intake.notes,
        }
      : null,
    policy: { ...payload.policy, lines: getSettings(db).policyLines },
  };
}

module.exports = { STATUS_LABELS, DEPOSIT_TONES, agendaForDay, setBookingStatus, staffBookingView };

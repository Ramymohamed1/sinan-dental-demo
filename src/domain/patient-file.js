'use strict';
const { AppError } = require('../http/errors');
const { chartFor } = require('./tooth-chart');
const { depositView } = require('./deposit-state');
const { STATUS_LABELS } = require('./agenda');
const { isoLocal, formatLocalTime, formatLocalDate } = require('./time');

/** Everything the clinic knows about one patient, in one payload. */
function patientFile(db, patientId) {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId);
  if (!patient) throw new AppError('NOT_FOUND');

  const bookings = db
    .prepare(
      `SELECT b.*, s.title_ar AS service, d.name_ar AS doctor, br.name_ar AS branch
         FROM bookings b JOIN services s ON s.id = b.service_id
         JOIN doctors d ON d.id = b.doctor_id JOIN branches br ON br.id = b.branch_id
        WHERE b.patient_id = ? ORDER BY b.starts_at DESC`,
    )
    .all(patientId);

  const payments = [];
  const items = bookings.map((booking) => {
    const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(booking.id);
    const refunds = payment ? db.prepare('SELECT * FROM refunds WHERE payment_id = ?').all(payment.id) : [];
    if (payment) {
      const history = db
        .prepare("SELECT type, actor, created_at FROM booking_events WHERE booking_id = ? AND type LIKE 'payment.%' ORDER BY id")
        .all(booking.id)
        .map((e) => ({ type: e.type, actor: e.actor, at: new Date(e.created_at).toISOString() }));
      payments.push({
        bookingCode: booking.code,
        amountPiasters: payment.amount_piasters,
        method: payment.method,
        provider: payment.provider,
        reference: payment.provider_ref,
        status: payment.status,
        createdAt: new Date(payment.created_at).toISOString(),
        paidAt: payment.paid_at ? new Date(payment.paid_at).toISOString() : null,
        receiptNumber: payment.receipt_number,
        history,
        refunds: refunds.map((r) => ({
          amountPiasters: r.amount_piasters,
          kind: r.kind,
          reason: r.reason,
          at: new Date(r.created_at).toISOString(),
        })),
      });
    }
    const intake = db.prepare('SELECT * FROM patient_intake WHERE booking_id = ?').get(booking.id);
    return {
      id: booking.id,
      code: booking.code,
      status: booking.status,
      statusLabel: STATUS_LABELS[booking.status] || booking.status,
      startsAtLocal: isoLocal(booking.starts_at),
      dateDisplay: formatLocalDate(booking.starts_at),
      timeDisplay: formatLocalTime(booking.starts_at),
      service: booking.service,
      doctor: booking.doctor,
      branch: booking.branch,
      pricePiasters: booking.price_piasters,
      depositPiasters: booking.deposit_piasters,
      deposit: depositView({ bookingStatus: booking.status, payment, refunds }),
      intake: intake
        ? {
            chiefComplaint: intake.chief_complaint,
            conditions: JSON.parse(intake.conditions_json || '[]'),
            allergies: intake.allergies,
            medications: intake.medications,
          }
        : null,
    };
  });

  return {
    patient: {
      id: patient.id,
      name: patient.full_name,
      phone: patient.phone,
      since: new Date(patient.created_at).toISOString(),
    },
    bookings: items,
    payments,
    toothChart: chartFor(db, patientId),
  };
}

module.exports = { patientFile };

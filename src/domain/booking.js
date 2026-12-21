'use strict';
const crypto = require('node:crypto');
const config = require('../config');
const { AppError, validation } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { withBusyRetry } = require('../db');
const { computeDepositPiasters } = require('./money');
const { bookingCode } = require('../auth/passwords');
const { findService, getClinic, eligibleDoctors } = require('./catalog');
const { cellsBetween, nextAvailable, slotsForDay } = require('./availability');
const { createRefund } = require('./refund');
const {
  DAY,
  localToUtc,
  isoLocal,
  formatLocal,
  formatLocalDate,
  formatLocalTime,
  weekdayOfDateStr,
} = require('./time');
const { dateStr: vDate, timeStr: vTime } = require('../http/validate');

const HOLDABLE = ['HELD', 'PENDING_DEPOSIT'];
const ACTIVE = ['HELD', 'PENDING_DEPOSIT', 'CONFIRMED', 'ARRIVED', 'IN_CHAIR'];
const TERMINAL = ['EXPIRED', 'CANCELLED', 'DONE'];

function addEvent(db, bookingId, type, actor, payload = null, now = Date.now()) {
  db.prepare('INSERT INTO booking_events (booking_id, type, actor, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(bookingId, type, actor, payload ? JSON.stringify(payload) : null, now);
}

function getBookingByCode(db, code) {
  if (!code) return null;
  return db.prepare('SELECT * FROM bookings WHERE code = ?').get(String(code).trim().toUpperCase());
}

function getBooking(db, id) {
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
}

/**
 * Release holds whose window passed. Idempotent, and safe inside another transaction.
 */
function releaseExpiredHolds(db, now = Date.now(), { bookingId = null } = {}) {
  const rows = bookingId
    ? db.prepare(
        `SELECT id FROM bookings WHERE id = ? AND status IN ('HELD','PENDING_DEPOSIT')
           AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?`,
      ).all(bookingId, now)
    : db.prepare(
        `SELECT id FROM bookings WHERE status IN ('HELD','PENDING_DEPOSIT')
           AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?`,
      ).all(now);

  for (const row of rows) {
    db.prepare("UPDATE bookings SET status = 'EXPIRED', updated_at = ?, version = version + 1 WHERE id = ?")
      .run(now, row.id);
    db.prepare("UPDATE booking_slots SET state = 'released' WHERE booking_id = ?").run(row.id);
    db.prepare(
      `UPDATE payments SET status = 'FAILED', failed_at = ?, updated_at = ?, last_callback_json = ?
        WHERE booking_id = ? AND status IN ('INITIATED','PROCESSING')`,
    ).run(now, now, JSON.stringify({ reason: 'hold_expired' }), row.id);
    const expired = db.prepare('SELECT patient_id FROM bookings WHERE id = ?').get(row.id);
    cleanupProvisional(db, expired && expired.patient_id);
    addEvent(db, row.id, 'booking.expired', 'system', { holdExpiresAt: now }, now);
  }
  return rows.length;
}

function isDoctorFree(db, doctorId, cells, now) {
  const stmt = db.prepare(
    `SELECT 1 FROM booking_slots s JOIN bookings b ON b.id = s.booking_id
      WHERE s.doctor_id = ? AND s.cell_start = ? AND s.state IN ('held','confirmed')
        AND b.status IN ('HELD','PENDING_DEPOSIT','CONFIRMED','ARRIVED','IN_CHAIR','DONE')
        AND (b.status NOT IN ('HELD','PENDING_DEPOSIT') OR b.hold_expires_at > ?)
      LIMIT 1`,
  );
  return !cells.some((cell) => stmt.get(doctorId, cell, now));
}

function slotTakenError(db, { service, dateStr, now }) {
  return new AppError('SLOT_TAKEN', {
    alternatives: nextAvailable(db, { service, dateStr, now, limit: 3 }),
  });
}

/**
 * A provisional patient row is a placeholder: it carries a pending: phone and never
 * matches a real person. It is removed as soon as no booking points at it.
 */
function cleanupProvisional(db, patientId) {
  if (!patientId) return;
  const row = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId);
  if (!row || !String(row.phone).startsWith('pending:')) return;
  const used = db.prepare('SELECT 1 FROM bookings WHERE patient_id = ? LIMIT 1').get(patientId);
  if (!used) db.prepare('DELETE FROM patients WHERE id = ?').run(patientId);
}

/**
 * Merge the booking's contact into a real patient record. This is the only place a
 * booking joins the patient register, and it runs only after the deposit is verified, so
 * an unverified visitor can never discover or attach to an existing patient by typing
 * their phone number.
 */
function mergeContactIntoPatient(db, bookingId, now = Date.now()) {
  const booking = getBooking(db, bookingId);
  if (!booking || !booking.contact_phone) return booking;
  const existing = db.prepare('SELECT * FROM patients WHERE phone = ?').get(booking.contact_phone);
  let patientId;
  if (existing) {
    patientId = existing.id;
    // The register's name is not overwritten from a booking contact.
    //
    // It used to be: anyone who knew a phone number could book with it, pay the deposit,
    // and change the name on that person's existing patient record - the booking merged
    // into the file and renamed it. The booking keeps its own `contact_name` (that is what
    // the agenda and the booking page read), so a corrected spelling still shows on the
    // appointment; the patient file only takes the name when it has none to lose.
    const stored = String(existing.full_name || '').trim();
    const incoming = String(booking.contact_name || '').trim();
    if (incoming && (!stored || stored === 'مريض')) {
      db.prepare('UPDATE patients SET full_name = ?, updated_at = ? WHERE id = ?').run(incoming, now, patientId);
    } else if (incoming && stored !== incoming) {
      addEvent(db, bookingId, 'booking.contact_name_differs', 'system', { storedName: stored }, now);
    }
  } else {
    patientId = db
      .prepare('INSERT INTO patients (phone, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(booking.contact_phone, booking.contact_name || 'مريض', now, now).lastInsertRowid;
  }
  const previous = booking.patient_id;
  if (previous !== patientId) {
    db.prepare('UPDATE bookings SET patient_id = ?, updated_at = ? WHERE id = ?').run(patientId, now, bookingId);
    cleanupProvisional(db, previous);
  }
  return getBooking(db, bookingId);
}

function createPlaceholderPatient(db, now) {
  return db
    .prepare('INSERT INTO patients (phone, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(`pending:${crypto.randomUUID()}`, 'حجز مؤقت', now, now).lastInsertRowid;
}

/**
 * Step 2 of the flow: the patient picked a slot. Holds it for hold_minutes before any
 * personal details or payment exist.
 */
/**
 * Step 2: pick a slot and hold it.
 *
 * The phone is part of the hold when the caller has it. It has to be: the booking code is
 * shown in links, so the phone is the second factor that decides who may read or change
 * the booking afterwards, and a booking that starts life without one cannot be handed to
 * a caller later without handing it to whoever holds the code.
 */
function createHoldOnce(db, { serviceKey, date, time, ip = null, phone = null, now = Date.now() }) {
  const service = findService(db, serviceKey);
  const fields = {};
  if (!service) fields.service = 'الخدمة مش موجودة.';
  const parsedDate = vDate(date, { field: 'date' });
  const parsedTime = vTime(time, { field: 'time' });
  Object.assign(fields, parsedDate.errors, parsedTime.errors);
  if (Object.keys(fields).length) throw validation(fields);

  const startsAt = localToUtc(parsedDate.value, parsedTime.value);
  if (startsAt < now + config.minLeadMinutes * 60 * 1000) {
    throw new AppError('NO_AVAILABILITY', {
      messageAr: 'الميعاد ده فات أو قريب جدًا. اختار ميعاد بعد كده.',
      alternatives: nextAvailable(db, { service, dateStr: parsedDate.value, now, limit: 3 }),
    });
  }
  if (startsAt > now + config.horizonDays * DAY) {
    throw validation({ date: `الحجز متاح لحد ${config.horizonDays} يوم قدام.` });
  }

  // The slot has to exist on the clinic's own grid: opening hours, the Friday rule, the
  // last appointment and the service duration. Without this the API would accept a
  // booking at 12:00 on a Friday, which the clinic is not open for.
  const day = slotsForDay(db, { service, dateStr: parsedDate.value, now });
  const slot = day.isOpen ? day.slots.find((entry) => entry.start === parsedTime.value) : null;
  // Grid membership is the opening-hours rule; whether a doctor is free is decided
  // inside the transaction, and the unique index is the final word.
  if (!slot) {
    throw new AppError('NO_AVAILABILITY', {
      messageAr: day.isOpen
        ? 'الميعاد ده بره مواعيد العيادة أو مش متاح للخدمة دي في اليوم ده.'
        : 'العيادة مقفولة في اليوم ده.',
      alternatives: nextAvailable(db, { service, dateStr: parsedDate.value, now, limit: 3 }),
    });
  }

  const endsAt = startsAt + service.duration_minutes * 60 * 1000;
  const cells = cellsBetween(startsAt, endsAt, config.slotStepMinutes);
  const settings = getSettings(db);

  // A single address cannot carpet-bomb the grid with holds.
  if (ip) {
    const activeFromIp = db
      .prepare(
        `SELECT count(*) AS c FROM bookings
          WHERE status IN ('HELD','PENDING_DEPOSIT') AND hold_expires_at > ? AND created_ip = ?`,
      )
      .get(now, ip).c;
    if (activeFromIp >= config.maxActiveHoldsPerIp) {
      throw new AppError('RATE_LIMITED', {
        messageAr: 'فيه حجوزات كتير مفتوحة من نفس الجهاز. كمّل واحدة منها أو استنى شوية.',
      });
    }
  }

  // One phone may hold only a couple of slots at once. The phone is on the booking from
  // the moment the hold exists, so the cap is enforced here as well as at the details
  // step: otherwise a caller could carpet the grid with holds and never give a phone.
  if (phone) {
    const activeForPhone = db
      .prepare(
        `SELECT count(*) AS c FROM bookings
          WHERE contact_phone = ? AND status IN ('HELD','PENDING_DEPOSIT') AND hold_expires_at > ?`,
      )
      .get(phone, now).c;
    if (activeForPhone >= config.maxActiveHoldsPerPhone) {
      throw new AppError('CONFLICT', {
        messageAr: 'فيه حجوزات مفتوحة كتير بنفس الرقم. كمّل حجز منهم الأول.',
      });
    }
  }

  const run = db.transaction(() => {
    // Expired holds on these cells are released before the insert, so a dead hold never
    // blocks a live patient even when the sweeper has not run.
    releaseExpiredHolds(db, now);
    const doctors = eligibleDoctors(db, service.id);
    if (!doctors.length) {
      throw new AppError('NO_AVAILABILITY', { messageAr: 'مفيش دكتور متاح للخدمة دي.' });
    }
    const doctor = doctors.find((candidate) => isDoctorFree(db, candidate.id, cells, now));
    if (!doctor) throw slotTakenError(db, { service, dateStr: parsedDate.value, now });

    const patientId = createPlaceholderPatient(db, now);
    const deposit = computeDepositPiasters({ pricePiasters: service.price_piasters, service, settings });
    const holdExpiresAt = now + settings.holdMinutes * 60 * 1000;

    let code = bookingCode();
    while (db.prepare('SELECT 1 FROM bookings WHERE code = ?').get(code)) code = bookingCode();

    const info = db
      .prepare(
        `INSERT INTO bookings (code, patient_id, service_id, doctor_id, starts_at, ends_at,
           duration_minutes, status, price_piasters, deposit_piasters, hold_expires_at, created_at, updated_at,
           refund_anchor_at, refund_deadline_at, currency, created_ip, contact_phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?, ?, ?, ?, ?, ?, 'EGP', ?, ?)`,
      )
      .run(code, patientId, service.id, doctor.id, startsAt, endsAt, service.duration_minutes,
        service.price_piasters, deposit, holdExpiresAt, now, now, startsAt,
        startsAt - settings.cancelWindowHours * 60 * 60 * 1000, ip, phone);
    const bookingId = info.lastInsertRowid;

    const insertCell = db.prepare(
      "INSERT INTO booking_slots (booking_id, doctor_id, cell_start, state) VALUES (?, ?, ?, 'held')",
    );
    for (const cell of cells) insertCell.run(bookingId, doctor.id, cell);

    addEvent(db, bookingId, 'booking.held', 'patient', { startsAt, doctorId: doctor.id, holdExpiresAt }, now);
    return bookingId;
  });

  try {
    return getBooking(db, run());
  } catch (err) {
    if (err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
      throw slotTakenError(db, { service, dateStr: parsedDate.value, now });
    }
    throw err;
  }
}

/**
 * The hold, retried as a whole when SQLite reports contention. Nothing is committed
 * before the transaction, so a retry re-reads and re-writes safely; the unique index on
 * the slot cells stays the final word on who wins.
 */
function createHold(db, params) {
  return withBusyRetry(() => createHoldOnce(db, params));
}

/** Step 3: patient details and intake. */
function updateDetails(db, { bookingId, fullName, phone, notes, intake, now = Date.now() }) {
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  if (booking.status === 'EXPIRED') throw new AppError('HOLD_EXPIRED');
  if (booking.status === 'CANCELLED') throw new AppError('CONFLICT', { messageAr: 'الحجز ملغي.' });

  const run = db.transaction(() => {
    // The contact stays on the booking. The patient register is not touched here: an
    // unverified visitor must not be able to attach to, or detect, an existing patient.
    const settings = getSettings(db);
    const activeForPhone = db
      .prepare(
        `SELECT count(*) AS c FROM bookings
          WHERE contact_phone = ? AND id <> ? AND status IN ('HELD','PENDING_DEPOSIT') AND hold_expires_at > ?`,
      )
      .get(phone, bookingId, now).c;
    if (activeForPhone >= config.maxActiveHoldsPerPhone) {
      throw new AppError('CONFLICT', {
        messageAr: 'فيه حجوزات مفتوحة كتير بنفس الرقم. كمّل حجز منهم الأول.',
      });
    }

    db.prepare(
      'UPDATE bookings SET contact_name = ?, contact_phone = ?, notes = ?, updated_at = ?, version = version + 1 WHERE id = ?',
    ).run(fullName, phone, notes || null, now, bookingId);

    if (intake) {
      db.prepare(
        `INSERT INTO patient_intake (booking_id, chief_complaint, conditions_json, allergies, medications,
           smoker, pregnant, notes, created_at, updated_at)
         VALUES (@booking_id, @chief_complaint, @conditions_json, @allergies, @medications, @smoker, @pregnant,
           @notes, @created_at, @updated_at)
         ON CONFLICT(booking_id) DO UPDATE SET
           chief_complaint = excluded.chief_complaint, conditions_json = excluded.conditions_json,
           allergies = excluded.allergies, medications = excluded.medications, smoker = excluded.smoker,
           pregnant = excluded.pregnant, notes = excluded.notes, updated_at = excluded.updated_at`,
      ).run({
        booking_id: bookingId,
        chief_complaint: intake.chiefComplaint || null,
        conditions_json: JSON.stringify(intake.conditions || []),
        allergies: intake.allergies || null,
        medications: intake.medications || null,
        smoker: intake.smoker == null ? null : intake.smoker ? 1 : 0,
        pregnant: intake.pregnant == null ? null : intake.pregnant ? 1 : 0,
        notes: intake.notes || null,
        created_at: now,
        updated_at: now,
      });
    }

    addEvent(db, bookingId, 'booking.details', 'patient', null, now);
  });

  withBusyRetry(() => run.immediate());
  return getBooking(db, bookingId);
}

/**
 * Cancel with the clinic's refund rule:
 *  - patient, more than the window before the appointment: automatic full refund
 *  - patient, inside the window: deposit forfeited
 *  - staff: always full refund (clinic-side cancellation)
 *  - no-show: staff action, deposit forfeited
 */
function cancelBooking(db, { bookingId, actorType, staffId = null, reason = null, noShow = false, now = Date.now() }) {
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  if (booking.status === 'CANCELLED') throw new AppError('CONFLICT', { messageAr: 'الحجز ملغي بالفعل.' });
  if (booking.status === 'EXPIRED') throw new AppError('HOLD_EXPIRED');
  if (booking.status === 'DONE') throw new AppError('CONFLICT', { messageAr: 'الزيارة خلصت، مش ممكن تلغيها.' });

  const settings = getSettings(db);
  const windowMs = settings.cancelWindowHours * 60 * 60 * 1000;
  const deadline = booking.refund_deadline_at || booking.starts_at - windowMs;
  const insideWindow = now >= deadline;
  const payment = db
    .prepare("SELECT * FROM payments WHERE booking_id = ? AND status IN ('PAID','REFUND_PENDING') ORDER BY id DESC")
    .get(bookingId);

  let refund = null;
  const run = db.transaction(() => {
    db.prepare(
      `UPDATE bookings SET status = 'CANCELLED', cancelled_at = ?, cancel_reason = ?, cancelled_by = ?,
         updated_at = ?, version = version + 1, hold_expires_at = NULL WHERE id = ?`,
    ).run(now, noShow ? 'no_show' : reason || null, actorType, now, bookingId);
    db.prepare("UPDATE booking_slots SET state = 'released' WHERE booking_id = ?").run(bookingId);
    db.prepare(
      `UPDATE payments SET status = 'FAILED', failed_at = ?, updated_at = ?, last_callback_json = ?
        WHERE booking_id = ? AND status IN ('INITIATED','PROCESSING')`,
    ).run(now, now, JSON.stringify({ reason: 'cancelled_before_payment' }), bookingId);
    cleanupProvisional(db, booking.patient_id);

    const refundDue = payment && (actorType === 'staff' || !insideWindow) && !noShow;
    if (refundDue) {
      refund = createRefund(db, {
        payment,
        bookingId,
        amountPiasters: payment.amount_piasters,
        kind: actorType === 'staff' ? 'manual' : 'automatic',
        reason: noShow ? 'no_show' : insideWindow ? 'cancelled_inside_window_by_staff' : 'cancelled_outside_window',
        actor: actorType === 'staff' ? `staff:${staffId}` : 'patient',
        staffId,
        idempotencyKey: `cancel:${bookingId}`,
        now,
      }).refund;
    }

    addEvent(db, bookingId, 'booking.cancelled', actorType, {
      reason: noShow ? 'no_show' : reason || null,
      insideWindow,
      refund: refund ? { id: refund.id, amountPiasters: refund.amount_piasters, kind: refund.kind } : null,
    }, now);
  });

  withBusyRetry(() => run.immediate());
  return { booking: getBooking(db, bookingId), refund };
}

/**
 * Move a booking to a new slot. New cells are taken and old cells released in one
 * transaction, so the patient never holds two slots or none. The deposit travels
 * with the booking.
 */
function rescheduleBooking(db, { bookingId, date, time, actorType, staffId = null, now = Date.now() }) {
  const booking = getBooking(db, bookingId);
  if (!booking) throw new AppError('NOT_FOUND');
  if (booking.status === 'EXPIRED') throw new AppError('HOLD_EXPIRED');
  if (TERMINAL.includes(booking.status)) throw new AppError('CONFLICT', { messageAr: 'الحجز مش قابل للتعديل.' });

  const settings = getSettings(db);
  if (actorType === 'patient' && now >= booking.starts_at - config.rescheduleMinLeadMinutes * 60 * 1000) {
    throw new AppError('FORBIDDEN', {
      messageAr: 'تعديل الميعاد بيقف قبل الميعاد بساعتين. كلم العيادة وهي تعدله لك.',
    });
  }

  const parsedDate = vDate(date, { field: 'date' });
  const parsedTime = vTime(time, { field: 'time' });
  if (Object.keys(parsedDate.errors).length || Object.keys(parsedTime.errors).length) {
    throw validation({ ...parsedDate.errors, ...parsedTime.errors });
  }

  const service = db.prepare('SELECT * FROM services WHERE id = ?').get(booking.service_id);
  const startsAt = localToUtc(parsedDate.value, parsedTime.value);
  if (startsAt < now + config.minLeadMinutes * 60 * 1000) {
    throw validation({ time: 'الميعاد الجديد لازم يكون بعد كده شوية.' });
  }
  const endsAt = startsAt + booking.duration_minutes * 60 * 1000;
  const cells = cellsBetween(startsAt, endsAt, config.slotStepMinutes);

  const run = db.transaction(() => {
    releaseExpiredHolds(db, now);
    const doctors = eligibleDoctors(db, service.id);
    const sameDoctor = doctors.find((d) => d.id === booking.doctor_id);
    const doctor =
      (sameDoctor && isDoctorFree(db, booking.doctor_id, cells, now) ? sameDoctor : null) ||
      doctors.find((candidate) => isDoctorFree(db, candidate.id, cells, now));
    if (!doctor) throw slotTakenError(db, { service, dateStr: parsedDate.value, now });

    const previousStart = booking.starts_at;
    db.prepare("UPDATE booking_slots SET state = 'released' WHERE booking_id = ?").run(bookingId);
    const insertCell = db.prepare(
      'INSERT INTO booking_slots (booking_id, doctor_id, cell_start, state) VALUES (?, ?, ?, ?)',
    );
    const cellState = ['CONFIRMED', 'ARRIVED', 'IN_CHAIR'].includes(booking.status) ? 'confirmed' : 'held';
    for (const cell of cells) insertCell.run(bookingId, doctor.id, cell, cellState);

    const holdExpiresAt = HOLDABLE.includes(booking.status) ? now + settings.holdMinutes * 60 * 1000 : null;
    // The refund deadline moves with the new appointment only while the current deadline
    // has not already passed; inside the window it stays put, so rescheduling cannot buy
    // a refund.
    const windowMs = settings.cancelWindowHours * 60 * 60 * 1000;
    const currentDeadline = booking.refund_deadline_at || booking.starts_at - windowMs;
    const refundDeadlineAt = now < currentDeadline ? startsAt - windowMs : currentDeadline;
    db.prepare(
      `UPDATE bookings SET starts_at = ?, ends_at = ?, doctor_id = ?, hold_expires_at = ?,
         hold_extended = 0, updated_at = ?, version = version + 1, refund_deadline_at = ? WHERE id = ?`,
    ).run(startsAt, endsAt, doctor.id, holdExpiresAt, now, refundDeadlineAt, bookingId);

    addEvent(db, bookingId, 'booking.rescheduled', actorType, { from: previousStart, to: startsAt, doctorId: doctor.id }, now);
  });

  try {
    withBusyRetry(() => run.immediate());
  } catch (err) {
    if (err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
      throw slotTakenError(db, { service, dateStr: parsedDate.value, now });
    }
    throw err;
  }
  return getBooking(db, bookingId);
}

/** The single payload shape the front end and the pages both read. */
function bookingPayload(db, bookingId, { now = Date.now() } = {}) {
  const row = db
    .prepare(
      `SELECT b.*, s.slug AS service_slug, s.title_ar AS service_title, s.note_ar AS service_note,
              d.name_ar AS doctor_name, d.specialty_ar AS doctor_specialty,
              p.full_name AS patient_name, p.phone AS patient_phone, p.id AS patient_id
         FROM bookings b
         JOIN services s ON s.id = b.service_id
         JOIN doctors d ON d.id = b.doctor_id
         JOIN patients p ON p.id = b.patient_id
        WHERE b.id = ?`,
    )
    .get(bookingId);
  if (!row) return null;

  const settings = getSettings(db);
  const clinic = getClinic(db) || {};
  const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(bookingId);
  const refunds = db.prepare('SELECT * FROM refunds WHERE booking_id = ? ORDER BY id').all(bookingId);
  const events = db
    .prepare('SELECT type, actor, payload_json, created_at FROM booking_events WHERE booking_id = ? ORDER BY id')
    .all(bookingId)
    .map((e) => ({
      type: e.type,
      actor: e.actor,
      payload: e.payload_json ? JSON.parse(e.payload_json) : null,
      at: new Date(e.created_at).toISOString(),
    }));

  const windowMs = settings.cancelWindowHours * 60 * 60 * 1000;
  const deadline = row.refund_deadline_at || row.starts_at - windowMs;
  const insideWindow = now >= deadline;
  const paid = payment && ['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(payment.status);

  return {
    id: row.id,
    code: row.code,
    status: row.status,
    version: row.version,
    startsAtUtc: row.starts_at,
    startsAtLocal: isoLocal(row.starts_at),
    endsAtUtc: row.ends_at,
    endsAtLocal: isoLocal(row.ends_at),
    startsAtDisplay: formatLocal(row.starts_at),
    dateDisplay: formatLocalDate(row.starts_at),
    timeDisplay: formatLocalTime(row.starts_at),
    weekday: weekdayOfDateStr(isoLocal(row.starts_at).slice(0, 10)),
    durationMinutes: row.duration_minutes,
    pricePiasters: row.price_piasters,
    depositPiasters: row.deposit_piasters,
    holdExpiresAt: row.hold_expires_at,
    holdExpiresAtDisplay: row.hold_expires_at ? formatLocalTime(row.hold_expires_at) : null,
    holdRemainingMinutes: row.hold_expires_at ? Math.max(0, Math.round((row.hold_expires_at - now) / 60000)) : null,
    service: {
      id: row.service_id,
      slug: row.service_slug,
      titleAr: row.service_title,
      noteAr: row.service_note,
      durationMinutes: row.duration_minutes,
      pricePiasters: row.price_piasters,
    },
    clinic: {
      nameAr: clinic.nameAr,
      addressAr: clinic.addressAr,
      landmarkAr: clinic.landmarkAr,
      phone: clinic.phone,
    },
    doctor: { id: row.doctor_id, nameAr: row.doctor_name, specialtyAr: row.doctor_specialty },
    patient: {
      id: row.patient_id,
      name: row.contact_name || row.patient_name,
      phone: row.contact_phone || row.patient_phone,
      verified: !String(row.patient_phone || '').startsWith('pending:'),
    },
    currency: row.currency || 'EGP',
    payment: payment
      ? {
          id: payment.id,
          provider: payment.provider,
          method: payment.method,
          amountPiasters: payment.amount_piasters,
          status: payment.status,
          providerRef: payment.provider_ref,
          createdAt: new Date(payment.created_at).toISOString(),
          paidAt: payment.paid_at ? new Date(payment.paid_at).toISOString() : null,
          paidAtDisplay: payment.paid_at ? formatLocal(payment.paid_at) : null,
          verifiedVia: payment.verified_via,
        }
      : null,
    refunds: refunds.map((r) => ({
      id: r.id,
      amountPiasters: r.amount_piasters,
      kind: r.kind,
      reason: r.reason,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    refundDeadlineAt: deadline,
    refundDeadlineDisplay: formatLocal(deadline),
    policy: {
      textAr: settings.policyTextAr,
      lines: settings.policyLines,
      cancelWindowHours: settings.cancelWindowHours,
      insideWindow,
      depositRefundable: !!paid && !insideWindow,
    },
    actions: {
      canCancel: !TERMINAL.includes(row.status),
      canReschedule:
        !TERMINAL.includes(row.status) &&
        now < row.starts_at - config.rescheduleMinLeadMinutes * 60 * 1000,
      canPay: ['HELD', 'PENDING_DEPOSIT'].includes(row.status) && (!payment || payment.status !== 'PAID'),
    },
    events,
  };
}

module.exports = {
  ACTIVE,
  TERMINAL,
  HOLDABLE,
  addEvent,
  getBooking,
  getBookingByCode,
  releaseExpiredHolds,
  createHold,
  updateDetails,
  cancelBooking,
  rescheduleBooking,
  bookingPayload,
  isDoctorFree,
  cleanupProvisional,
  mergeContactIntoPatient,
};

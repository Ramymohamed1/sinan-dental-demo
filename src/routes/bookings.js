'use strict';
const express = require('express');
const { AppError } = require('../http/errors');
const { validation, string, phone, boolean } = require('../http/validate');
const { createLimiter } = require('../http/ratelimit');
const { readKey, withIdempotency } = require('../http/idempotency');
const {
  createHold,
  updateDetails,
  bookingPayload,
  releaseExpiredHolds,
} = require('../domain/booking');
const { requireBookingAccess, accessPhone } = require('../domain/manage');

/**
 * What a caller who has proved it holds the booking (code + the phone on it) may see.
 * The patient's name and phone are not in here: they are in the deposit payload, behind
 * the same proof, and nothing else.
 */
function publicBooking(payload) {
  if (!payload) return null;
  return {
    code: payload.code,
    status: payload.status,
    startsAtLocal: payload.startsAtLocal,
    startsAtDisplay: payload.startsAtDisplay,
    dateDisplay: payload.dateDisplay,
    timeDisplay: payload.timeDisplay,
    durationMinutes: payload.durationMinutes,
    service: payload.service,
    clinic: payload.clinic,
    doctor: payload.doctor,
    pricePiasters: payload.pricePiasters,
    depositPiasters: payload.depositPiasters,
    holdExpiresAt: payload.holdExpiresAt,
    holdExpiresAtDisplay: payload.holdExpiresAtDisplay,
    holdRemainingMinutes: payload.holdRemainingMinutes,
    paymentStatus: payload.payment ? payload.payment.status : null,
    policy: payload.policy,
  };
}

function parseDetails(body) {
  const fields = {};
  const name = string(body.fullName, { field: 'fullName', min: 2, max: 80 });
  const tel = phone(body.phone, { field: 'phone' });
  const notes = string(body.notes, { field: 'notes', required: false, max: 500 });
  // Every field's errors belong in the same map; the notes and intake limits used to be
  // checked and then dropped, so an over-long note was stored without complaint.
  Object.assign(fields, name.errors, tel.errors, notes.errors);

  const intakeBody = body.intake || {};
  const complaint = string(intakeBody.chiefComplaint, { field: 'intake.chiefComplaint', required: false, max: 300 });
  const allergies = string(intakeBody.allergies, { field: 'intake.allergies', required: false, max: 300 });
  const medications = string(intakeBody.medications, { field: 'intake.medications', required: false, max: 300 });
  const intakeNotes = string(intakeBody.notes, { field: 'intake.notes', required: false, max: 500 });
  Object.assign(fields, complaint.errors, allergies.errors, medications.errors, intakeNotes.errors);
  const intake = {
    chiefComplaint: complaint.value,
    conditions: Array.isArray(intakeBody.conditions)
      ? intakeBody.conditions.filter((c) => typeof c === 'string').slice(0, 12).map((c) => c.slice(0, 60))
      : [],
    allergies: allergies.value,
    medications: medications.value,
    smoker: boolean(intakeBody.smoker),
    pregnant: boolean(intakeBody.pregnant),
    notes: intakeNotes.value,
  };
  if (Object.keys(fields).length) throw validation(fields);
  return { fullName: name.value, phone: tel.value, notes: notes.value, intake };
}

function bookingRoutes(db) {
  const router = express.Router();
  const holdLimiter = createLimiter({ name: 'create-booking', windowMs: 60_000, max: 20 });
  // A wrong code and a wrong phone look the same; this limiter is what stops someone
  // walking the code space through the endpoint anyway.
  const accessLimiter = createLimiter({ name: 'booking-access', windowMs: 60_000, max: 60 });

  router.post('/api/bookings', holdLimiter, (req, res, next) => {
    try {
      const key = readKey(req);
      // The phone is required here, not at the details step: it is the second factor for
      // every later read or change of this booking, so it must exist from the first row.
      const tel = phone((req.body || {}).phone, { field: 'phone' });
      if (Object.keys(tel.errors).length) throw validation(tel.errors);
      const body = {
        service: req.body.service,
        date: req.body.date,
        time: req.body.time,
        phone: tel.value,
      };
      const result = withIdempotency(db, { key, scope: 'create-booking', body }, () => {
        const booking = createHold(db, {
          serviceKey: body.service,
          date: body.date,
          time: body.time,
          phone: body.phone,
          ip: req.ip,
        });
        return publicBooking(bookingPayload(db, booking.id));
      });
      if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
      res.status(201).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/bookings/:code', accessLimiter, (req, res, next) => {
    try {
      const booking = requireBookingAccess(db, { code: req.params.code, phone: accessPhone(req) });
      releaseExpiredHolds(db, Date.now(), { bookingId: booking.id });
      res.json(publicBooking(bookingPayload(db, booking.id)));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/api/bookings/:code/details', accessLimiter, (req, res, next) => {
    try {
      // The header carries the phone that proves access; the body carries the phone that
      // should be on the booking from now on. They are the same on a first submission and
      // can differ when a patient corrects a digit.
      const booking = requireBookingAccess(db, { code: req.params.code, phone: accessPhone(req) });
      releaseExpiredHolds(db, Date.now(), { bookingId: booking.id });
      const details = parseDetails(req.body || {});
      const updated = updateDetails(db, { bookingId: booking.id, ...details });
      res.json(publicBooking(bookingPayload(db, updated.id)));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { bookingRoutes, publicBooking, parseDetails };

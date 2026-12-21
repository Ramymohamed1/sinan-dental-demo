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
  getBookingByCode,
  releaseExpiredHolds,
} = require('../domain/booking');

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
    branch: payload.branch,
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
  Object.assign(fields, name.errors, tel.errors);
  const notes = string(body.notes, { field: 'notes', required: false, max: 500 });

  const intakeBody = body.intake || {};
  const intake = {
    chiefComplaint: string(intakeBody.chiefComplaint, { field: 'intake.chiefComplaint', required: false, max: 300 }).value,
    conditions: Array.isArray(intakeBody.conditions)
      ? intakeBody.conditions.filter((c) => typeof c === 'string').slice(0, 12).map((c) => c.slice(0, 60))
      : [],
    allergies: string(intakeBody.allergies, { field: 'intake.allergies', required: false, max: 300 }).value,
    medications: string(intakeBody.medications, { field: 'intake.medications', required: false, max: 300 }).value,
    smoker: boolean(intakeBody.smoker),
    pregnant: boolean(intakeBody.pregnant),
    notes: string(intakeBody.notes, { field: 'intake.notes', required: false, max: 500 }).value,
  };
  if (Object.keys(fields).length) throw validation(fields);
  return { fullName: name.value, phone: tel.value, notes: notes.value, intake };
}

function bookingRoutes(db) {
  const router = express.Router();
  const holdLimiter = createLimiter({ name: 'create-booking', windowMs: 60_000, max: 20 });

  router.post('/api/bookings', holdLimiter, (req, res, next) => {
    try {
      const key = readKey(req);
      const body = {
        service: req.body.service,
        branch: req.body.branch,
        date: req.body.date,
        time: req.body.time,
      };
      const result = withIdempotency(db, { key, scope: 'create-booking', body }, () => {
        const booking = createHold(db, {
          serviceKey: body.service,
          branchKey: body.branch,
          date: body.date,
          time: body.time,
        });
        return publicBooking(bookingPayload(db, booking.id));
      });
      if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
      res.status(201).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/bookings/:code', (req, res, next) => {
    try {
      releaseExpiredHolds(db);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      res.json(publicBooking(bookingPayload(db, booking.id)));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/api/bookings/:code/details', (req, res, next) => {
    try {
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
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

'use strict';
const express = require('express');
const { AppError } = require('../http/errors');
const { phone: vPhone, string, dateStr, timeStr, validation } = require('../http/validate');
const { createLimiter } = require('../http/ratelimit');
const { startManageSession, resolveManageToken } = require('../domain/manage');
const { bookingPayload, cancelBooking, rescheduleBooking } = require('../domain/booking');

function manageRoutes(db) {
  const router = express.Router();
  const sessionLimiter = createLimiter({ name: 'manage-session', windowMs: 60_000, max: 12 });

  function withBooking(req, res, next, handler) {
    try {
      const bookingId = resolveManageToken(db, req.get('x-manage-token'));
      const payload = bookingPayload(db, bookingId);
      if (!payload) throw new AppError('NOT_FOUND');
      return handler(bookingId, payload);
    } catch (err) {
      return next(err);
    }
  }

  router.post('/api/manage/session', sessionLimiter, (req, res, next) => {
    try {
      const fields = {};
      const tel = vPhone(req.body.phone, { field: 'phone' });
      Object.assign(fields, tel.errors);
      if (!req.body.code) fields.code = 'كود الحجز مطلوب.';
      if (Object.keys(fields).length) throw validation(fields);
      res.json(startManageSession(db, { code: req.body.code, phone: tel.value, otp: req.body.otp }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/manage/booking', (req, res, next) => {
    withBooking(req, res, next, (bookingId, payload) => res.json(payload));
  });

  router.post('/api/manage/booking/cancel', (req, res, next) => {
    withBooking(req, res, next, (bookingId) => {
      const reason = string((req.body || {}).reason, { field: 'reason', required: false, max: 300 }).value;
      cancelBooking(db, { bookingId, actorType: 'patient', reason });
      res.json(bookingPayload(db, bookingId));
    });
  });

  router.post('/api/manage/booking/reschedule', (req, res, next) => {
    withBooking(req, res, next, (bookingId) => {
      const parsedDate = dateStr((req.body || {}).date);
      const parsedTime = timeStr((req.body || {}).time);
      if (Object.keys(parsedDate.errors).length || Object.keys(parsedTime.errors).length) {
        throw validation({ ...parsedDate.errors, ...parsedTime.errors });
      }
      rescheduleBooking(db, {
        bookingId,
        date: parsedDate.value,
        time: parsedTime.value,
        actorType: 'patient',
      });
      res.json(bookingPayload(db, bookingId));
    });
  });

  return router;
}

module.exports = { manageRoutes };

'use strict';
const express = require('express');
const config = require('../config');
const { AppError } = require('../http/errors');
const { readKey, withIdempotency } = require('../http/idempotency');
const { listProviders, getProvider } = require('../payments');
const { signPayload } = require('../payments/provider');
const { getBookingByCode, bookingPayload, cancelBooking, rescheduleBooking, releaseExpiredHolds } = require('../domain/booking');
const { startDeposit, applyCallback, latestPayment } = require('../domain/deposit');
const { depositView } = require('../domain/deposit-state');
const { startManageSession, resolveManageToken } = require('../domain/manage');
const { setManageCookie, manageTokenFromRequest, csrfFor } = require('../domain/manage-cookie');
const { bookingPage, verifyPage, payPage } = require('../views/patient');
const { phone: vPhone } = require('../http/validate');

function depositPayload(db, bookingId) {
  const payload = bookingPayload(db, bookingId);
  const payment = latestPayment(db, bookingId);
  const view = depositView({
    bookingStatus: payload.status,
    payment,
    refunds: payment ? db.prepare('SELECT * FROM refunds WHERE payment_id = ?').all(payment.id) : [],
  });
  return {
    ...payload,
    deposit: {
      ...view,
      amountPiasters: payload.depositPiasters,
      deadline: payload.holdExpiresAt,
      deadlineDisplay: payload.holdExpiresAtDisplay,
      remainingMinutes: payload.holdRemainingMinutes,
    },
  };
}

function paymentRoutes(db) {
  const router = express.Router();

  // ---- API -------------------------------------------------------------
  router.post('/api/bookings/:code/deposit', (req, res, next) => {
    try {
      const key = readKey(req);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      const method = String(req.body.method || '');
      const result = withIdempotency(db, { key, scope: `create-payment:${booking.id}`, body: { method } }, () => {
        const started = startDeposit(db, { bookingId: booking.id, method });
        return {
          payment: {
            id: started.payment.id,
            provider: started.payment.provider,
            method: started.payment.method,
            amountPiasters: started.payment.amount_piasters,
            status: started.payment.status,
            providerRef: started.payment.provider_ref,
          },
          payUrl: started.redirectUrl || `${config.publicBaseUrl}/demo/pay/${started.payment.provider_ref}`,
          instructionsAr: started.instructionsAr || null,
          booking: depositPayload(db, booking.id),
        };
      });
      if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
      res.status(result.replayed ? 200 : 201).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/bookings/:code/deposit', (req, res, next) => {
    try {
      releaseExpiredHolds(db);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      res.json(depositPayload(db, booking.id));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/payments/:providerRef', (req, res, next) => {
    try {
      releaseExpiredHolds(db);
      const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ?').get(req.params.providerRef);
      if (!payment) throw new AppError('NOT_FOUND');
      const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(payment.booking_id);
      const refunds = db.prepare('SELECT * FROM refunds WHERE payment_id = ?').all(payment.id);
      res.json({
        providerRef: payment.provider_ref,
        status: payment.status,
        amountPiasters: payment.amount_piasters,
        // Same default the booking view applies: the column is nullable and the
        // clinic trades in EGP, but the page still reads the unit from the payload.
        currency: payment.currency || booking.currency || 'EGP',
        bookingCode: booking.code,
        bookingStatus: booking.status,
        deposit: depositView({ bookingStatus: booking.status, payment, refunds }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/payments/:provider/callback', (req, res, next) => {
    try {
      const provider = getProvider(req.params.provider);
      const result = applyCallback(db, { provider, rawBody: req.body, headers: req.headers });
      res.json({
        received: true,
        changed: result.changed,
        outcome: result.outcome,
        paymentStatus: result.payment ? result.payment.status : null,
        bookingStatus: result.booking ? result.booking.status : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---- patient pages ---------------------------------------------------
  function renderBooking(req, res, { notice = null, error = null, token } = {}) {
    const booking = getBookingByCode(db, req.params.code);
    if (!booking) {
      return res.status(404).type('html').send(verifyPage({ code: req.params.code, error: 'الحجز مش موجود.' }));
    }
    releaseExpiredHolds(db, Date.now(), { bookingId: booking.id });
    const payload = depositPayload(db, booking.id);
    return res.type('html').send(
      bookingPage({
        payload: { ...payload, csrf: csrfFor(token) },
        view: payload.deposit,
        methods: listProviders(),
        notice,
        error,
      }),
    );
  }

  function currentToken(req) {
    const token = manageTokenFromRequest(req);
    if (!token) return null;
    try {
      resolveManageToken(db, token);
      return token;
    } catch {
      return null;
    }
  }

  router.get('/b/:code', (req, res) => {
    const token = currentToken(req);
    if (!token) return res.type('html').send(verifyPage({ code: req.params.code }));
    return renderBooking(req, res, { token });
  });

  router.post('/b/:code/verify', (req, res, next) => {
    try {
      const tel = vPhone(req.body.phone, { field: 'phone' });
      if (Object.keys(tel.errors).length) {
        return res.status(422).type('html').send(verifyPage({ code: req.params.code, error: tel.errors.phone }));
      }
      const session = startManageSession(db, { code: req.params.code, phone: tel.value, otp: req.body.otp });
      setManageCookie(res, session.manageToken, Date.parse(session.expiresAt));
      return res.redirect(`/b/${req.params.code}`);
    } catch (err) {
      if (err instanceof AppError) {
        return res.status(err.status).type('html').send(verifyPage({ code: req.params.code, error: err.message }));
      }
      return next(err);
    }
  });

  function guardForm(req) {
    const token = currentToken(req);
    if (!token) throw new AppError('UNAUTHORIZED', { messageAr: 'الجلسة خلصت. افتح الحجز تاني.' });
    if (String(req.body.csrf || '') !== csrfFor(token)) {
      throw new AppError('FORBIDDEN', { messageAr: 'الطلب مش من الصفحة. حدّث الصفحة وجرّب تاني.' });
    }
    return token;
  }

  router.post('/b/:code/pay', (req, res, next) => {
    try {
      guardForm(req);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      const started = startDeposit(db, { bookingId: booking.id, method: String(req.body.method || '') });
      const payUrl = started.redirectUrl || `/demo/pay/${started.payment.provider_ref}`;
      return res.redirect(payUrl);
    } catch (err) {
      if (err instanceof AppError) return renderBooking(req, res, { error: err.message, token: manageTokenFromRequest(req) });
      return next(err);
    }
  });

  router.post('/b/:code/cancel', (req, res, next) => {
    try {
      guardForm(req);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      cancelBooking(db, { bookingId: booking.id, actorType: 'patient', reason: req.body.reason });
      return res.redirect(`/b/${req.params.code}`);
    } catch (err) {
      if (err instanceof AppError) return renderBooking(req, res, { error: err.message, token: manageTokenFromRequest(req) });
      return next(err);
    }
  });

  router.post('/b/:code/reschedule', (req, res, next) => {
    try {
      guardForm(req);
      const booking = getBookingByCode(db, req.params.code);
      if (!booking) throw new AppError('NOT_FOUND');
      rescheduleBooking(db, {
        bookingId: booking.id,
        date: String(req.body.date || ''),
        time: String(req.body.time || ''),
        actorType: 'patient',
      });
      return res.redirect(`/b/${req.params.code}`);
    } catch (err) {
      if (err instanceof AppError) return renderBooking(req, res, { error: err.message, token: manageTokenFromRequest(req) });
      return next(err);
    }
  });

  // ---- demo provider page ---------------------------------------------
  router.get('/demo/pay/:providerRef', (req, res) => {
    const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ?').get(req.params.providerRef);
    if (!payment) {
      return res.status(404).type('html').send(
        payPage({ providerRef: req.params.providerRef, providerLabel: 'مرجع غير موجود', amountPiasters: 0, bookingCode: '' }),
      );
    }
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(payment.booking_id);
    const provider = getProvider(payment.provider);
    return res.type('html').send(
      payPage({
        providerRef: payment.provider_ref,
        providerLabel: provider.labelAr,
        amountPiasters: payment.amount_piasters,
        // Same default the booking view applies: the column is nullable and the
        // clinic trades in EGP, but the page still reads the unit from the payload.
        currency: payment.currency || booking.currency || 'EGP',
        bookingCode: booking.code,
      }),
    );
  });

  /**
   * The demo provider's confirm button. It signs a callback exactly as a real provider
   * would and feeds it through the same verification path.
   */
  router.post('/demo/pay/:providerRef', (req, res, next) => {
    try {
      const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ?').get(req.params.providerRef);
      if (!payment) throw new AppError('NOT_FOUND');
      const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(payment.booking_id);
      const provider = getProvider(payment.provider);
      const status = req.body.outcome === 'failed' ? 'failed' : 'paid';
      const timestamp = Date.now();
      const payload = {
        providerRef: payment.provider_ref,
        status,
        amountPiasters: payment.amount_piasters,
        currency: payment.currency || 'EGP',
        timestamp,
        reason: req.body.outcome === 'failed' ? 'demo_declined' : null,
      };
      const signature = signPayload(
        config.webhookSecret,
        payload.providerRef,
        status,
        payload.amountPiasters,
        payload.currency,
        payload.timestamp,
      );
      applyCallback(db, { provider, rawBody: Buffer.from(JSON.stringify(payload)), headers: { 'x-demo-signature': signature } });
      return res.redirect(`/b/${booking.code}`);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { paymentRoutes, depositPayload };

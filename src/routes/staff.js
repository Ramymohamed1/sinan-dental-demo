'use strict';
const express = require('express');
const { AppError } = require('../http/errors');
const { requireStaff, requireCsrf, requireRole } = require('../auth/middleware');
const { getBookingByCode, bookingPayload, cancelBooking, releaseExpiredHolds } = require('../domain/booking');
const { agendaForDay, setBookingStatus, staffBookingView } = require('../domain/agenda');
const { patientFile } = require('../domain/patient-file');
const { setTooth } = require('../domain/tooth-chart');
const { verifyWithProvider, recordManualPayment, refundByStaff } = require('../domain/deposit');
const { getSettings } = require('../db/settings');
const { audit } = require('../audit');
const { agendaPage, bookingPage, patientPage } = require('../views/staff');
const { listDoctors } = require('../domain/catalog');
const { todayStr, addDays } = require('../domain/time');
const { egpToPiasters } = require('../domain/money');

function staffRoutes(db) {
  const router = express.Router();

  // A doctor may only open the file of a patient they have actually seen; the booking
  // route already applied that rule, the patient route did not.
  const requirePatientAccess = (req) => {
    if (req.staff.role !== 'doctor') return;
    const patientId = Number(req.params.id);
    const own = db
      .prepare('SELECT 1 FROM bookings WHERE patient_id = ? AND doctor_id = ? LIMIT 1')
      .get(patientId, req.staff.doctorId);
    if (!own) throw new AppError('FORBIDDEN', { messageAr: 'المريض ده مش عندك.' });
  };

  const requireBookingAccess = (req) => {
    const booking = getBookingByCode(db, req.params.code);
    if (!booking) throw new AppError('NOT_FOUND');
    if (req.staff.role === 'doctor' && req.staff.doctorId !== booking.doctor_id) {
      throw new AppError('FORBIDDEN', { messageAr: 'الحجز ده مش عندك.' });
    }
    return booking;
  };

  function scopedDoctor(req) {
    if (req.staff.role === 'doctor') return req.staff.doctorId;
    const requested = req.query.doctor ? Number(req.query.doctor) : null;
    return requested || null;
  }

  // ---- JSON API --------------------------------------------------------
  router.get('/api/staff/agenda', requireStaff, (req, res, next) => {
    try {
      const date = String(req.query.date || todayStr());
      res.json(agendaForDay(db, { dateStr: date, doctorId: scopedDoctor(req) }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/staff/bookings/:code', requireStaff, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      res.json(staffBookingView(db, booking.id));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/staff/patients/:id', requireStaff, (req, res, next) => {
    try {
      requirePatientAccess(req);
      res.json(patientFile(db, Number(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/verify-payment', requireStaff, requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(booking.id);
      if (!payment) throw new AppError('NOT_FOUND', { messageAr: 'مفيش دفعة على الحجز ده.' });
      const result = verifyWithProvider(db, { paymentId: payment.id, staffId: req.staff.id });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.verify', entity: 'payment', entityId: payment.id, meta: { providerStatus: result.providerStatus } });
      res.json({ changed: result.changed, providerStatus: result.providerStatus, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/manual-payment', requireStaff, requireRole('admin', 'reception'), requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const receiptNumber = String(req.body.receiptNumber || '').trim();
      const reason = String(req.body.reason || '').trim();
      const method = String(req.body.method || '').trim();
      const fields = {};
      if (!receiptNumber) fields.receiptNumber = 'رقم الإيصال مطلوب.';
      if (!reason) fields.reason = 'السبب مطلوب.';
      if (!method) fields.method = 'الطريقة مطلوبة.';
      if (Object.keys(fields).length) throw new AppError('VALIDATION', { fields });
      recordManualPayment(db, { bookingId: booking.id, staffId: req.staff.id, method, receiptNumber, reason });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.manual', entity: 'booking', entityId: booking.id, meta: { method, receiptNumber } });
      res.json({ ok: true, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/refund', requireStaff, requireRole('admin', 'reception'), requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const amount = req.body.amount ? egpToPiasters(req.body.amount) : null;
      const refund = refundByStaff(db, { bookingId: booking.id, staffId: req.staff.id, reason: String(req.body.reason || ''), amountPiasters: amount });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.refund', entity: 'booking', entityId: booking.id, meta: { amountPiasters: refund.amount_piasters } });
      res.json({ ok: true, refund: { id: refund.id, amountPiasters: refund.amount_piasters, kind: refund.kind }, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/status', requireStaff, requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const status = String(req.body.status || '').toUpperCase();
      setBookingStatus(db, { bookingId: booking.id, status, staffId: req.staff.id });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: `booking.${status.toLowerCase()}`, entity: 'booking', entityId: booking.id });
      res.json({ ok: true, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/cancel', requireStaff, requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const result = cancelBooking(db, { bookingId: booking.id, actorType: 'staff', staffId: req.staff.id, reason: String(req.body.reason || '') });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'booking.cancelled', entity: 'booking', entityId: booking.id, meta: { refund: result.refund ? result.refund.amount_piasters : 0 } });
      res.json({ ok: true, refund: result.refund ? { amountPiasters: result.refund.amount_piasters, kind: result.refund.kind } : null, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/bookings/:code/no-show', requireStaff, requireCsrf, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      const result = cancelBooking(db, { bookingId: booking.id, actorType: 'staff', staffId: req.staff.id, reason: 'no_show', noShow: true });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'booking.no_show', entity: 'booking', entityId: booking.id });
      res.json({ ok: true, refund: result.refund, booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/patients/:id/tooth', requireStaff, requireRole('admin', 'doctor'), requireCsrf, (req, res, next) => {
    try {
      requirePatientAccess(req);
      const tooth = setTooth(db, {
        patientId: Number(req.params.id),
        tooth: req.body.tooth,
        condition: String(req.body.condition || ''),
        surfaces: req.body.surfaces,
        note: req.body.note || null,
        staffId: req.staff.id,
      });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'tooth.updated', entity: 'patient', entityId: req.params.id, meta: { tooth: tooth.tooth, condition: tooth.condition } });
      res.json({ ok: true, tooth, chart: patientFile(db, Number(req.params.id)).toothChart });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/staff/settings', requireStaff, requireRole('admin'), (req, res) => {
    const settings = getSettings(db);
    res.json({ settings: settings.raw, effective: { ...settings, raw: undefined } });
  });

  // ---- server-rendered pages ------------------------------------------
  function renderPage(req, res, view, payload = {}) {
    try {
      res.type('html').send(view({ ...payload, staff: req.staff, csrfToken: req.staffSession.csrfToken }));
    } catch (err) {
      res.status(err instanceof AppError ? err.status : 500).type('html').send(
        `<html dir="rtl"><body style="font-family:system-ui;padding:40px"><h1>${err.message || 'خطأ'}</h1></body></html>`,
      );
    }
  }

  router.get('/staff', (req, res) => res.redirect('/staff/agenda'));

  router.get('/staff/agenda', requireStaff, (req, res) => {
    releaseExpiredHolds(db);
    const date = String(req.query.date || todayStr());
    const agenda = agendaForDay(db, { dateStr: date, doctorId: scopedDoctor(req) });
    renderPage(req, res, agendaPage, {
      agenda,
      prevDate: addDays(date, -1),
      nextDate: addDays(date, 1),
      doctors: req.staff.role === 'doctor' ? [] : listDoctors(db),
      doctorFilter: req.query.doctor || '',
    });
  });

  router.get('/staff/bookings/:code', requireStaff, (req, res, next) => {
    try {
      const booking = requireBookingAccess(req);
      renderPage(req, res, bookingPage, { booking: staffBookingView(db, booking.id) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/staff/patients/:id', requireStaff, (req, res, next) => {
    try {
      requirePatientAccess(req);
      renderPage(req, res, patientPage, { file: patientFile(db, Number(req.params.id)) });
    } catch (err) {
      next(err);
    }
  });

  // Form posts redirect back to the page they came from.
  const formAction = (handler, redirectTo) => (req, res, next) => {
    try {
      handler(req);
      res.redirect(redirectTo(req));
    } catch (err) {
      if (err instanceof AppError) {
        const booking = req.params.code ? getBookingByCode(db, req.params.code) : null;
        if (booking) return renderPage(req, res, bookingPage, { booking: staffBookingView(db, booking.id), error: err.message });
        return res.status(err.status).type('html').send(`<html dir="rtl"><body style="padding:40px;font-family:system-ui"><h1>${err.message}</h1></body></html>`);
      }
      return next(err);
    }
  };

  router.post(
    '/staff/bookings/:code/verify-payment',
    requireStaff,
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(booking.id);
      if (!payment) throw new AppError('NOT_FOUND', { messageAr: 'مفيش دفعة على الحجز ده.' });
      verifyWithProvider(db, { paymentId: payment.id, staffId: req.staff.id });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.verify', entity: 'booking', entityId: booking.id });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/bookings/:code/manual-payment',
    requireStaff,
    requireRole('admin', 'reception'),
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      const receiptNumber = String(req.body.receiptNumber || '').trim();
      const reason = String(req.body.reason || '').trim();
      const fields = {};
      if (!receiptNumber) fields.receiptNumber = 'مطلوب.';
      if (!reason) fields.reason = 'مطلوب.';
      if (Object.keys(fields).length) throw new AppError('VALIDATION', { fields, messageAr: 'رقم الإيصال والسبب مطلوبين.' });
      recordManualPayment(db, { bookingId: booking.id, staffId: req.staff.id, method: String(req.body.method || 'cash'), receiptNumber, reason });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.manual', entity: 'booking', entityId: booking.id, meta: { receiptNumber } });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/bookings/:code/refund',
    requireStaff,
    requireRole('admin', 'reception'),
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      const refund = refundByStaff(db, {
        bookingId: booking.id,
        staffId: req.staff.id,
        reason: String(req.body.reason || ''),
        amountPiasters: req.body.amount ? egpToPiasters(req.body.amount) : null,
      });
      audit(db, { actorType: 'staff', actorId: req.staff.id, action: 'payment.refund', entity: 'booking', entityId: booking.id, meta: { amountPiasters: refund.amount_piasters } });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/bookings/:code/status',
    requireStaff,
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      setBookingStatus(db, { bookingId: booking.id, status: String(req.body.status || '').toUpperCase(), staffId: req.staff.id });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/bookings/:code/cancel',
    requireStaff,
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      cancelBooking(db, { bookingId: booking.id, actorType: 'staff', staffId: req.staff.id, reason: String(req.body.reason || '') });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/bookings/:code/no-show',
    requireStaff,
    requireCsrf,
    formAction((req) => {
      const booking = requireBookingAccess(req);
      cancelBooking(db, { bookingId: booking.id, actorType: 'staff', staffId: req.staff.id, reason: 'no_show', noShow: true });
    }, (req) => `/staff/bookings/${req.params.code}`),
  );

  router.post(
    '/staff/patients/:id/tooth',
    requireStaff,
    requireRole('admin', 'doctor'),
    requireCsrf,
    formAction((req) => {
      requirePatientAccess(req);
      setTooth(db, {
        patientId: Number(req.params.id),
        tooth: req.body.tooth,
        condition: String(req.body.condition || ''),
        surfaces: req.body.surfaces,
        note: req.body.note || null,
        staffId: req.staff.id,
      });
    }, (req) => `/staff/patients/${req.params.id}`),
  );

  return router;
}

module.exports = { staffRoutes };

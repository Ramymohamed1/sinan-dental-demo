'use strict';
const crypto = require('node:crypto');
const { AppError } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { getBookingByCode, bookingPayload } = require('./booking');
const { sha256 } = require('../auth/sessions');

const MANAGE_TTL_MS = 2 * 60 * 60 * 1000;

/**
 * Patients reach their booking with the booking code plus the phone on the booking.
 * The verification code is a fixed demo code, flagged as such in the response so no
 * one mistakes it for a real OTP flow.
 */
function startManageSession(db, { code, phone, otp, now = Date.now() }) {
  const booking = getBookingByCode(db, code);
  if (!booking) throw new AppError('NOT_FOUND');
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(booking.patient_id);
  const onBooking = booking.contact_phone || (patient ? patient.phone : null);
  if (!onBooking || onBooking !== phone) {
    // Same answer for a wrong code and a wrong phone: never confirm a booking exists.
    throw new AppError('NOT_FOUND', { messageAr: 'كود الحجز أو رقم الموبايل مش مطابق.' });
  }
  const settings = getSettings(db);
  if (String(otp || '') !== String(settings.demoVerifyCode)) {
    throw new AppError('VALIDATION', { fields: { otp: 'كود التحقق غلط.' }, messageAr: 'كود التحقق غلط.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO manage_sessions (booking_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(booking.id, sha256(token), now, now + MANAGE_TTL_MS);
  return {
    manageToken: token,
    expiresAt: new Date(now + MANAGE_TTL_MS).toISOString(),
    demo: true,
    demoVerifyCode: settings.demoVerifyCode,
    booking: bookingPayload(db, booking.id, { now }),
  };
}

function resolveManageToken(db, token, now = Date.now()) {
  if (!token) throw new AppError('UNAUTHORIZED', { messageAr: 'افتح الرابط بكود الحجز ورقم الموبايل.' });
  const row = db.prepare('SELECT * FROM manage_sessions WHERE token_hash = ?').get(sha256(token));
  if (!row || row.expires_at <= now) {
    throw new AppError('UNAUTHORIZED', { messageAr: 'الجلسة خلصت. ادخل تاني بكود الحجز.' });
  }
  return row.booking_id;
}

module.exports = { startManageSession, resolveManageToken, MANAGE_TTL_MS };

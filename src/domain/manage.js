'use strict';
const crypto = require('node:crypto');
const config = require('../config');
const { AppError } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { getBookingByCode, bookingPayload } = require('./booking');
const { sha256 } = require('../auth/sessions');
const { normalizePhone } = require('../http/validate');

const MANAGE_TTL_MS = 2 * 60 * 60 * 1000;

/**
 * One refusal for every failed attempt to reach a booking: an unknown code, a known code
 * with the wrong phone, a known code with no phone at all. Same status, same body, same
 * words, so the answer never says whether a code exists.
 */
function bookingAccessDenied() {
  return new AppError('NOT_FOUND', { messageAr: 'كود الحجز أو رقم الموبايل مش مطابق.' });
}

function sameText(a, b) {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

/**
 * The two things a patient holds: the booking code and the phone number on the booking.
 * The code is printed in links and can end up in a browser history or a screenshot, so on
 * its own it must reveal nothing; the phone is the second factor.
 *
 * A booking with no phone on it (an old row, or one created by a caller that skipped the
 * phone) answers the same refusal to everyone: there is nothing to match, and inventing a
 * way to claim it would hand the booking to whoever holds the code.
 */
function requireBookingAccess(db, { code, phone }) {
  const booking = getBookingByCode(db, code);
  const onBooking = booking && booking.contact_phone ? normalizePhone(booking.contact_phone) : '';
  const given = phone ? normalizePhone(phone) : '';
  // Hash-and-compare always runs, so a wrong code and a wrong phone cost the same work.
  const match = sameText(given, onBooking || `no-phone-on-booking:${String(code || '')}`);
  if (!booking || !onBooking || !given || !match) throw bookingAccessDenied();
  return booking;
}

/** Where a code-scoped request carries the phone: a header, or ?phone= for a GET. */
function accessPhone(req) {
  const header = req.get ? req.get('x-booking-phone') : null;
  if (header) return header;
  const query = req.query && req.query.phone;
  return typeof query === 'string' ? query : null;
}

/**
 * Patients reach their booking with the booking code plus the phone on the booking.
 * The verification code is a fixed demo code, flagged as such in the response so no
 * one mistakes it for a real OTP flow; the flag is not sent in production.
 */
function startManageSession(db, { code, phone, otp, now = Date.now() }) {
  const booking = requireBookingAccess(db, { code, phone });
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
    demo: !config.isProd,
    demoVerifyCode: config.isProd ? undefined : settings.demoVerifyCode,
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

module.exports = {
  startManageSession,
  resolveManageToken,
  requireBookingAccess,
  accessPhone,
  bookingAccessDenied,
  MANAGE_TTL_MS,
};

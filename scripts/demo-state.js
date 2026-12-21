#!/usr/bin/env node
'use strict';
/**
 * Move one demo booking into a state that is hard to reach by hand, so the deposit
 * screens can be shown (and screenshotted) without waiting for real time to pass.
 *
 *   npm run demo:state -- SN-ABCD1234 processing
 *   npm run demo:state -- SN-ABCD1234 failed
 *   npm run demo:state -- SN-ABCD1234 paid-after-expiry
 *   npm run demo:state -- SN-ABCD1234 cancelled      (deposit forfeited)
 *   npm run demo:state -- SN-ABCD1234 refunded       (deposit returned)
 *   npm run demo:state -- SN-ABCD1234 expired        (hold released, nothing paid)
 *
 * This is a demo tool, not part of the product flow: it writes to the local SQLite
 * file and drives the same domain functions the app uses, so the events and rows are
 * the real ones.
 */
const config = require('../src/config');
const { openDb } = require('../src/db');
const { getProvider } = require('../src/payments');
const { signPayload } = require('../src/payments/provider');
const deposit = require('../src/domain/deposit');
const { getBookingByCode, getBooking, releaseExpiredHolds, cancelBooking } = require('../src/domain/booking');
const { getSettings } = require('../src/db/settings');

const STATES = ['processing', 'failed', 'paid-after-expiry', 'cancelled', 'refunded', 'expired'];

function usage() {
  console.error('usage: npm run demo:state -- <booking-code> <' + STATES.join('|') + '>');
  process.exit(2);
}

const [code, state] = process.argv.slice(2);
if (!code || !state) usage();
if (!STATES.includes(state)) {
  console.error(`unknown state: ${state}`);
  usage();
}

const db = openDb(config.dbFile);
const booking = getBookingByCode(db, code);
if (!booking) {
  console.error(`no booking with code ${code}`);
  process.exit(1);
}

function sendCallback(status) {
  const payment = deposit.latestPayment(db, booking.id);
  if (!payment) throw new Error('this booking has no payment intent yet; start the deposit first');
  const provider = getProvider(payment.provider);
  const timestamp = Date.now();
  const currency = payment.currency || 'EGP';
  const body = {
    providerRef: payment.provider_ref,
    status,
    amountPiasters: payment.amount_piasters,
    currency,
    timestamp,
    reason: null,
  };
  const signature = signPayload(config.webhookSecret, body.providerRef, status, body.amountPiasters, currency, timestamp);
  return deposit.applyCallback(db, {
    provider,
    rawBody: JSON.stringify(body),
    headers: { 'x-demo-signature': signature },
  });
}

function expireHold() {
  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?').run(Date.now() - 1000, booking.id);
  releaseExpiredHolds(db);
}

let result;
switch (state) {
  case 'processing':
    result = sendCallback('processing');
    break;
  case 'failed':
    result = sendCallback('failed');
    break;
  case 'paid-after-expiry':
    expireHold();
    result = sendCallback('paid');
    break;
  case 'cancelled': {
    // A no-show inside the refund window: the appointment was two hours ago, so the
    // deadline that follows from it was twenty-four hours before that, and the deposit
    // was paid before the deadline. The hook moves the clock, it never breaks a
    // derivation: refund_deadline_at is always starts_at minus the window.
    sendCallback('paid');
    const now = Date.now();
    const windowMs = getSettings(db).cancelWindowHours * 60 * 60 * 1000;
    const startsAt = now - 2 * 60 * 60 * 1000;
    const paidAt = startsAt - 2 * 24 * 60 * 60 * 1000;
    db.prepare('UPDATE bookings SET starts_at = ?, ends_at = ?, refund_deadline_at = ?, created_at = ? WHERE id = ?')
      .run(startsAt, startsAt + booking.duration_minutes * 60 * 1000, startsAt - windowMs, paidAt - 60 * 60 * 1000, booking.id);
    db.prepare('UPDATE payments SET paid_at = ?, created_at = ? WHERE booking_id = ?')
      .run(paidAt, paidAt, booking.id);
    result = cancelBooking(db, { bookingId: booking.id, actorType: 'patient' });
    break;
  }
  case 'refunded': {
    // Cancelled well outside the window, so the deposit comes back. The deadline stays
    // what the appointment makes it: start minus the window.
    sendCallback('paid');
    const now = Date.now();
    const windowMs = getSettings(db).cancelWindowHours * 60 * 60 * 1000;
    const paidAt = now - 2 * 24 * 60 * 60 * 1000;
    db.prepare('UPDATE bookings SET refund_deadline_at = ?, created_at = ? WHERE id = ?')
      .run(booking.starts_at - windowMs, paidAt - 60 * 60 * 1000, booking.id);
    db.prepare('UPDATE payments SET paid_at = ?, created_at = ? WHERE booking_id = ?')
      .run(paidAt, paidAt, booking.id);
    result = cancelBooking(db, { bookingId: booking.id, actorType: 'patient' });
    break;
  }
  case 'expired':
    expireHold();
    result = null;
    break;
}

const after = getBooking(db, booking.id);
const payment = deposit.latestPayment(db, booking.id);
console.log(`booking ${after.code}`);
console.log(`  status:  ${after.status}`);
console.log(`  deposit: ${payment ? payment.status : 'none'}`);
if (result && result.outcome) console.log(`  outcome: ${result.outcome}`);
if (result && result.refund) console.log(`  refund:  ${result.refund.kind} ${result.refund.amount_piasters}`);
console.log(`  page:    ${config.publicBaseUrl}/booking/${after.code}`);

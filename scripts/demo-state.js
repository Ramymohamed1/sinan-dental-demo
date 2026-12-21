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
    // Paid, then the refund deadline passed, then cancelled inside the window: the
    // deposit is forfeited. The times are moved so the three events still read in the
    // order they would really happen - a demo may compress time, it may not reverse it.
    sendCallback('paid');
    const now = Date.now();
    db.prepare('UPDATE payments SET paid_at = ?, created_at = ? WHERE booking_id = ?')
      .run(now - 2 * 24 * 60 * 60 * 1000, now - 2 * 24 * 60 * 60 * 1000, booking.id);
    db.prepare('UPDATE bookings SET created_at = ?, refund_deadline_at = ? WHERE id = ?')
      .run(now - 3 * 24 * 60 * 60 * 1000, now - 60 * 60 * 1000, booking.id);
    result = cancelBooking(db, { bookingId: booking.id, actorType: 'patient' });
    break;
  }
  case 'refunded':
    // Paid, then cancelled outside the refund window: the deposit comes back.
    sendCallback('paid');
    db.prepare('UPDATE bookings SET refund_deadline_at = ? WHERE id = ?').run(Date.now() + 60 * 60 * 1000, booking.id);
    result = cancelBooking(db, { bookingId: booking.id, actorType: 'patient' });
    break;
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

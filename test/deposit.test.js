'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, startServer, callback, openDate } = require('./helpers');
const { releaseExpiredHolds, getBooking, getBookingByCode } = require('../src/domain/booking');

async function bookAndPay(server, { date, time = '15:00', service = 'root-canal', key = 'k1' }) {
  const hold = await server.req('POST', '/api/bookings', {
    body: { service, date, time, phone: '01555555555' },
    headers: { 'idempotency-key': `hold-${key}-0000001` },
  });
  assert.equal(hold.status, 201, JSON.stringify(hold.body));
  const code = hold.body.code;
  await server.req('PATCH', `/api/bookings/${code}/details`, {
    body: { fullName: 'مريم فؤاد', phone: '01555555555' },
    headers: { 'x-booking-phone': '01555555555' },
  });
  const deposit = await server.req('POST', `/api/bookings/${code}/deposit`, {
    body: { method: 'instapay' },
    headers: { 'idempotency-key': `pay-${key}-0000001`, 'x-booking-phone': '01555555555' },
  });
  assert.equal(deposit.status, 201, JSON.stringify(deposit.body));
  return { code, deposit: deposit.body };
}

// One signed callback per (ref, status): the signature covers a timestamp, so the body
// and the header must be built from the same instant.
const pairs = new Map();
function pair(ref, amount, status = 'paid') {
  const key = `${ref}|${amount}|${status}`;
  if (!pairs.has(key)) {
    pairs.set(key, callback({ providerRef: ref, amountPiasters: amount, currency: 'EGP' }, status));
  }
  return pairs.get(key);
}
const cb = (ref, amount, status = 'paid') => pair(ref, amount, status).body;
const sig = (ref, amount, status = 'paid') => pair(ref, amount, status).headers;

test('a verified webhook confirms the booking and a replay changes nothing', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const { code, deposit } = await bookAndPay(server, { date });
  const ref = deposit.payment.providerRef;
  const amount = deposit.payment.amountPiasters;

  const first = await server.req('POST', '/api/payments/instapay/callback', { body: cb(ref, amount), headers: sig(ref, amount) });
  assert.equal(first.status, 200);
  assert.equal(first.body.outcome, 'confirmed');

  const second = await server.req('POST', '/api/payments/instapay/callback', { body: cb(ref, amount), headers: sig(ref, amount) });
  assert.equal(second.status, 200);
  assert.equal(second.body.changed, false);
  assert.equal(second.body.outcome, 'already_handled');

  assert.equal(db.prepare("SELECT count(*) AS c FROM booking_events WHERE type = 'payment.paid'").get().c, 1);

  const view = await server.req('GET', `/api/bookings/${code}/deposit`, { headers: { 'x-booking-phone': '01555555555' } });
  assert.equal(view.body.status, 'CONFIRMED');
  assert.equal(view.body.deposit.state, 'confirmed');
  await server.close();
});

test('a bad signature is refused and a redirect never confirms', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 4);
  const { code, deposit } = await bookAndPay(server, { date, time: '16:00', key: 'sig' });

  const bad = await server.req('POST', '/api/payments/instapay/callback', {
    body: cb(deposit.payment.providerRef, deposit.payment.amountPiasters),
    headers: { 'x-demo-signature': 'not-a-signature' },
  });
  assert.equal(bad.status, 403);

  const pending = await server.req('GET', `/api/bookings/${code}/deposit`, { headers: { 'x-booking-phone': '01555555555' } });
  assert.equal(pending.body.status, 'PENDING_DEPOSIT');
  assert.equal(pending.body.deposit.state, 'pending');
  await server.close();
});

test('an unpaid hold expires, frees the slot and keeps the patient record', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 5);
  const { code } = await bookAndPay(server, { date, time: '10:00', key: 'exp' });
  const booking = getBookingByCode(db, code);

  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?').run(Date.now() - 1000, booking.id);
  assert.ok(releaseExpiredHolds(db) >= 1);

  assert.equal(getBooking(db, booking.id).status, 'EXPIRED');
  assert.equal(db.prepare("SELECT count(*) AS c FROM booking_slots WHERE booking_id = ? AND state IN ('held','confirmed')").get(booking.id).c, 0);

  const view = await server.req('GET', `/api/bookings/${code}/deposit`, { headers: { 'x-booking-phone': '01555555555' } });
  assert.equal(view.body.deposit.state, 'expired');
  // The contact lived on the booking, not on the patient register: the provisional
  // patient row is gone and nothing was ever attached to a real person.
  assert.equal(getBooking(db, booking.id).contact_phone, '01555555555');
  assert.equal(db.prepare('SELECT count(*) AS c FROM patients WHERE phone = ?').get('01555555555').c, 0);

  const again = await server.req('POST', '/api/bookings', {
    body: { service: 'root-canal', date, time: '10:00', phone: '01033334444' },
    headers: { 'idempotency-key': 'rebook-after-expiry' },
  });
  assert.equal(again.status, 201);
  await server.close();
});

test('paid after expiry: the slot is recovered when it is still free', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 6);
  const { code, deposit } = await bookAndPay(server, { date, time: '10:00', key: 'pae1' });
  const booking = getBookingByCode(db, code);
  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?').run(Date.now() - 1000, booking.id);
  releaseExpiredHolds(db);
  assert.equal(getBooking(db, booking.id).status, 'EXPIRED');

  const late = await server.req('POST', '/api/payments/instapay/callback', {
    body: cb(deposit.payment.providerRef, deposit.payment.amountPiasters),
    headers: sig(deposit.payment.providerRef, deposit.payment.amountPiasters),
  });
  assert.equal(late.status, 200);
  assert.equal(late.body.outcome, 'paid_after_expiry_confirmed');
  assert.equal(getBooking(db, booking.id).status, 'CONFIRMED');
  assert.equal(db.prepare('SELECT count(*) AS c FROM refunds WHERE booking_id = ?').get(booking.id).c, 0);
  await server.close();
});

test('paid after expiry: the deposit is refunded when someone else took the slot', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 7);
  const { code, deposit } = await bookAndPay(server, { date, time: '11:00', key: 'pae2' });
  const booking = getBookingByCode(db, code);
  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?').run(Date.now() - 1000, booking.id);
  releaseExpiredHolds(db);

  const other = await server.req('POST', '/api/bookings', {
    body: { service: 'root-canal', date, time: '11:00', phone: '01055556666' },
    headers: { 'idempotency-key': 'other-takes-slot' },
  });
  assert.equal(other.status, 201);

  const late = await server.req('POST', '/api/payments/instapay/callback', {
    body: cb(deposit.payment.providerRef, deposit.payment.amountPiasters),
    headers: sig(deposit.payment.providerRef, deposit.payment.amountPiasters),
  });
  assert.equal(late.status, 200);
  assert.equal(late.body.outcome, 'paid_after_expiry_refunded');

  const refund = db.prepare('SELECT * FROM refunds WHERE booking_id = ?').get(booking.id);
  assert.ok(refund, 'a refund row exists');
  assert.equal(refund.kind, 'automatic');
  assert.equal(refund.amount_piasters, deposit.payment.amountPiasters);
  assert.equal(db.prepare('SELECT status FROM payments WHERE booking_id = ?').get(booking.id).status, 'REFUNDED');
  await server.close();
});

test('a failed payment is reported as failed with no money taken', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 8);
  const { code, deposit } = await bookAndPay(server, { date, time: '12:00', key: 'fail' });
  const failed = await server.req('POST', '/api/payments/instapay/callback', {
    body: cb(deposit.payment.providerRef, deposit.payment.amountPiasters, 'failed'),
    headers: sig(deposit.payment.providerRef, deposit.payment.amountPiasters, 'failed'),
  });
  assert.equal(failed.status, 200);
  assert.equal(failed.body.outcome, 'failed');
  const view = await server.req('GET', `/api/bookings/${code}/deposit`, { headers: { 'x-booking-phone': '01555555555' } });
  assert.equal(view.body.deposit.state, 'failed');
  assert.equal(view.body.status, 'PENDING_DEPOSIT');
  await server.close();
});

test('the deposit amount is a percentage with a floor, computed on the server', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const catalog = await server.req('GET', '/api/catalog');
  const byslug = Object.fromEntries(catalog.body.services.map((s) => [s.slug, s]));
  assert.equal(byslug['root-canal'].depositPiasters, 18000); // 20% of 900.00
  assert.equal(byslug['consultation'].depositPiasters, 5000); // floor of 50.00
  await server.close();
});

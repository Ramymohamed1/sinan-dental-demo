'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, startServer, callback, openDate } = require('./helpers');
const { getBooking, getBookingByCode, cancelBooking, rescheduleBooking, bookingPayload } = require('../src/domain/booking');
const { reconcileProcessing } = require('../src/domain/deposit');
const { bookingCode } = require('../src/auth/passwords');

async function hold(server, { date, time, service = 'root-canal', key, phone = '01000000001', headers = {} }) {
  return server.req('POST', '/api/bookings', {
    body: { service, date, time, phone },
    headers: { 'idempotency-key': `hold-${key}-0000001`, ...headers },
  });
}

test('an expired hold never blocks a live patient, even before the sweeper runs', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const first = await hold(server, { date, time: '10:00', key: 'dead' });
  assert.equal(first.status, 201, JSON.stringify(first.body));

  // Kill the hold without touching the slot rows: this is the state a crashed or
  // paused sweeper leaves behind.
  db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?').run(Date.now() - 1000, first.body.code);

  const second = await hold(server, { date, time: '10:00', key: 'live' });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(getBookingByCode(db, first.body.code).status, 'EXPIRED');
  await server.close();
});

test('a 45 minute service holds two grid cells', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const first = await hold(server, { date, time: '10:00', service: 'composite-filling', key: 'c1' });
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const overlapping = await hold(server, { date, time: '10:30', service: 'composite-filling', key: 'c2' });
  assert.equal(overlapping.status, 409, JSON.stringify(overlapping.body));
  assert.equal(overlapping.body.code, 'SLOT_TAKEN');
  await server.close();
});

test('a reschedule that hits a taken slot keeps the original cells', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 4);
  const a = await hold(server, { date, time: '10:00', key: 'ra' });
  const b = await hold(server, { date, time: '11:00', key: 'rb' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(b.status, 201, JSON.stringify(b.body));

  const bookingA = getBookingByCode(db, a.body.code);
  assert.throws(
    () => rescheduleBooking(db, { bookingId: bookingA.id, date, time: '11:00', actorType: 'patient' }),
    (err) => err.code === 'SLOT_TAKEN',
  );
  const cells = db
    .prepare("SELECT cell_start FROM booking_slots WHERE booking_id = ? AND state = 'held' ORDER BY cell_start")
    .all(bookingA.id);
  assert.equal(cells.length, 2, 'the 60 minute booking keeps both of its cells');
  assert.equal(getBooking(db, bookingA.id).starts_at, bookingA.starts_at);
  await server.close();
});

test('a reschedule to a free slot releases the old cells', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 5);
  const a = await hold(server, { date, time: '10:00', key: 'fa' });
  const booking = getBookingByCode(db, a.body.code);

  rescheduleBooking(db, { bookingId: booking.id, date, time: '12:00', actorType: 'patient' });
  const released = db
    .prepare("SELECT count(*) AS c FROM booking_slots WHERE booking_id = ? AND state = 'released'")
    .get(booking.id).c;
  assert.equal(released, 2);
  const free = await hold(server, { date, time: '10:00', key: 'fb' });
  assert.equal(free.status, 201, JSON.stringify(free.body));
  await server.close();
});

test('twenty thousand booking codes are unique and well formed', () => {
  const seen = new Set();
  for (let i = 0; i < 20000; i += 1) {
    const code = bookingCode();
    assert.match(code, /^SN-[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(seen.has(code), false, `duplicate code ${code}`);
    seen.add(code);
  }
  assert.equal(seen.size, 20000);
});

test('the phone cap and the address cap both stop a burst of holds', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 6);
  const phone = '01000000001';

  const one = await hold(server, { date, time: '10:00', key: 'p1', phone });
  const two = await hold(server, { date, time: '11:00', key: 'p2', phone });
  for (const r of [one, two]) assert.equal(r.status, 201, JSON.stringify(r.body));

  // The cap is on the phone and the phone is on the hold from the first row, so the third
  // hold for the same number is refused at the hold, not later at the details step.
  const three = await hold(server, { date, time: '12:00', key: 'p3', phone });
  assert.equal(three.status, 409, JSON.stringify(three.body));
  assert.equal(three.body.code, 'CONFLICT');

  for (const r of [one, two]) {
    const details = await server.req('PATCH', `/api/bookings/${r.body.code}/details`, {
      body: { fullName: 'سامي عبد الله', phone },
      headers: { 'x-booking-phone': phone },
    });
    assert.equal(details.status, 200, JSON.stringify(details.body));
  }

  // The address cap is checked before anything is written, so a script cannot carpet
  // the grid with holds from one machine.
  const { createHold } = require('../src/domain/booking');
  const ip = '203.0.113.9';
  const times = ['13:00', '14:00', '15:00', '16:00', '17:00'];
  for (const time of times) createHold(db, { serviceKey: 'root-canal', date, time, ip });
  assert.throws(
    () => createHold(db, { serviceKey: 'root-canal', date, time: '18:00', ip }),
    (err) => err.code === 'RATE_LIMITED',
  );
  await server.close();
});

test('the refund deadline decides both directions of a cancellation', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 7);

  async function confirmedBooking(time, key) {
    const r = await hold(server, { date, time, key, phone: '01111111111' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await server.req('PATCH', `/api/bookings/${r.body.code}/details`, {
      body: { fullName: 'هدى مصطفى', phone: '01111111111' },
      headers: { 'x-booking-phone': '01111111111' },
    });
    const deposit = await server.req('POST', `/api/bookings/${r.body.code}/deposit`, {
      body: { method: 'instapay' },
      headers: { 'idempotency-key': `pay-${key}-0000001`, 'x-booking-phone': '01111111111' },
    });
    assert.equal(deposit.status, 201, JSON.stringify(deposit.body));
    const signed = callback(deposit.body.payment, 'paid');
    const cb = await server.req('POST', '/api/payments/instapay/callback', {
      body: signed.body,
      headers: signed.headers,
    });
    assert.equal(cb.status, 200, JSON.stringify(cb.body));
    return getBookingByCode(db, r.body.code);
  }

  // The deadline has passed: cancelling now forfeits the deposit.
  const late = await confirmedBooking('10:00', 'rl');
  db.prepare('UPDATE bookings SET refund_deadline_at = ? WHERE id = ?').run(Date.now() - 3600 * 1000, late.id);
  cancelBooking(db, { bookingId: late.id, actorType: 'patient' });
  assert.equal(db.prepare('SELECT count(*) AS c FROM refunds WHERE booking_id = ?').get(late.id).c, 0);
  assert.equal(db.prepare('SELECT status FROM payments WHERE booking_id = ?').get(late.id).status, 'PAID');

  // The deadline is still ahead: the deposit comes back automatically.
  const early = await confirmedBooking('11:00', 're');
  db.prepare('UPDATE bookings SET refund_deadline_at = ? WHERE id = ?').run(Date.now() + 3600 * 1000, early.id);
  cancelBooking(db, { bookingId: early.id, actorType: 'patient' });
  const refund = db.prepare('SELECT * FROM refunds WHERE booking_id = ?').get(early.id);
  assert.ok(refund, 'an automatic refund exists');
  assert.equal(refund.kind, 'automatic');
  await server.close();
});

test('the price on a booking is a snapshot, not a lookup', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 8);
  const r = await hold(server, { date, time: '10:00', key: 'snap' });
  const booking = getBookingByCode(db, r.body.code);
  db.prepare("UPDATE services SET price_piasters = 120000 WHERE slug = 'root-canal'").run();
  const payload = bookingPayload(db, booking.id);
  assert.equal(payload.pricePiasters, 90000);
  assert.equal(payload.depositPiasters, 18000);
  await server.close();
});

test('a payment stuck in PROCESSING is re-queried, never guessed', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db, 9);
  const r = await hold(server, { date, time: '10:00', key: 'stuck', phone: '01222222222' });
  await server.req('PATCH', `/api/bookings/${r.body.code}/details`, {
    body: { fullName: 'نادر فتحي', phone: '01222222222' },
    headers: { 'x-booking-phone': '01222222222' },
  });
  const deposit = await server.req('POST', `/api/bookings/${r.body.code}/deposit`, {
    body: { method: 'instapay' },
    headers: { 'idempotency-key': 'pay-stuck-0000001', 'x-booking-phone': '01222222222' },
  });
  const processing = callback(deposit.body.payment, 'processing');
  const cb = await server.req('POST', '/api/payments/instapay/callback', {
    body: processing.body,
    headers: processing.headers,
  });
  assert.equal(cb.status, 200, JSON.stringify(cb.body));

  const payment = db.prepare('SELECT * FROM payments WHERE booking_id = ?').get(getBookingByCode(db, r.body.code).id);
  db.prepare('UPDATE payments SET updated_at = ? WHERE id = ?').run(Date.now() - 30 * 60 * 1000, payment.id);

  const results = reconcileProcessing(db, { olderThanMinutes: 10 });
  assert.equal(results.length, 1);
  assert.equal(results[0].providerStatus, 'processing');
  assert.equal(db.prepare('SELECT status FROM payments WHERE id = ?').get(payment.id).status, 'PROCESSING');
  assert.equal(getBookingByCode(db, r.body.code).status, 'PENDING_DEPOSIT');
  await server.close();
});

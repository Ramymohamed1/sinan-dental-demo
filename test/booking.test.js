'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, openDate, startServer } = require('./helpers');
const { createHold, updateDetails, cancelBooking, bookingPayload, getBooking } = require('../src/domain/booking');

test('a hold claims the slot and a second hold on it is refused with alternatives', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const body = { service: 'root-canal', date, time: '14:00', phone: '01000000001' };

  const first = await server.req('POST', '/api/bookings', { body, headers: { 'idempotency-key': 'hold-a-0001' } });
  assert.equal(first.status, 201);
  assert.equal(first.body.status, 'HELD');
  assert.ok(first.body.code.startsWith('SN-'));

  const second = await server.req('POST', '/api/bookings', { body, headers: { 'idempotency-key': 'hold-b-0002' } });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'SLOT_TAKEN');
  assert.ok(Array.isArray(second.body.alternatives) && second.body.alternatives.length > 0);

  // Overlapping start for a 60 minute service is also refused.
  const overlap = await server.req('POST', '/api/bookings', {
    body: { ...body, time: '14:30' },
    headers: { 'idempotency-key': 'hold-c-0003' },
  });
  assert.equal(overlap.status, 409);

  await server.close();
});

test('replaying the same Idempotency-Key returns the same booking, not a second one', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const body = { service: 'consultation', date, time: '11:00', phone: '01000000001' };
  const first = await server.req('POST', '/api/bookings', { body, headers: { 'idempotency-key': 'same-key-0001' } });
  const second = await server.req('POST', '/api/bookings', { body, headers: { 'idempotency-key': 'same-key-0001' } });
  assert.equal(first.body.code, second.body.code);
  assert.equal(second.headers.get('idempotency-replayed'), 'true');
  const count = db.prepare('SELECT count(*) AS c FROM bookings WHERE code = ?').get(first.body.code).c;
  assert.equal(count, 1);
  await server.close();
});

test('the missing Idempotency-Key is a validation error, not a booking', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const response = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '11:30' },
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.code, 'VALIDATION');
  await server.close();
});

test('details stay on the booking: the patient register is untouched before payment', () => {
  const { db } = freshDb();
  const date = openDate(db);
  const booking = createHold(db, { serviceKey: 'consultation', date, time: '12:00' });
  const placeholder = db.prepare('SELECT * FROM patients WHERE id = ?').get(booking.patient_id);
  assert.ok(placeholder.phone.startsWith('pending:'));

  // An existing patient with this phone, from an earlier visit.
  const existing = db
    .prepare('INSERT INTO patients (phone, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run('01098765432', 'نور حسن', Date.now(), Date.now()).lastInsertRowid;

  updateDetails(db, { bookingId: booking.id, fullName: 'نور حسن', phone: '01098765432', intake: { conditions: ['ضغط'] } });
  const after = getBooking(db, booking.id);

  assert.equal(after.contact_phone, '01098765432', 'the contact is on the booking');
  assert.equal(after.patient_id, booking.patient_id, 'the booking still points at its provisional row');
  assert.notEqual(after.patient_id, existing, 'an unverified visitor never attaches to an existing patient');
  const payload = bookingPayload(db, booking.id);
  assert.equal(payload.patient.name, 'نور حسن');
  assert.equal(payload.patient.verified, false);
});

test('cancel outside the window refunds automatically, inside it forfeits', () => {
  const { db } = freshDb();
  const date = openDate(db, 5);

  // Outside the 24h window: paid, then cancelled by the patient.
  const far = createHold(db, { serviceKey: 'root-canal', date, time: '10:00' });
  const farStart = getBooking(db, far.id).starts_at;
  db.prepare("UPDATE payments SET status = 'PAID' WHERE booking_id = ?").run(-1); // no payment yet, add one
  db.prepare(
    "INSERT INTO payments (booking_id, provider, method, amount_piasters, status, provider_ref, idempotency_key, created_at, updated_at, paid_at) VALUES (?, 'instapay','instapay',?, 'PAID', ?, ?, ?, ?, ?)",
  ).run(far.id, far.deposit_piasters, `far_${far.id}`, `far_${far.id}`, Date.now(), Date.now(), Date.now());
  const outside = cancelBooking(db, { bookingId: far.id, actorType: 'patient', now: farStart - 48 * 3600 * 1000 });
  assert.equal(outside.booking.status, 'CANCELLED');
  assert.ok(outside.refund, 'expected an automatic refund');
  assert.equal(outside.refund.kind, 'automatic');
  assert.equal(outside.refund.amount_piasters, far.deposit_piasters);
  assert.equal(db.prepare('SELECT status FROM payments WHERE booking_id = ?').get(far.id).status, 'REFUNDED');

  // Inside the window: forfeit, no refund row.
  const near = createHold(db, { serviceKey: 'root-canal', date, time: '10:00' });
  const nearStart = getBooking(db, near.id).starts_at;
  db.prepare(
    "INSERT INTO payments (booking_id, provider, method, amount_piasters, status, provider_ref, idempotency_key, created_at, updated_at, paid_at) VALUES (?, 'instapay','instapay',?, 'PAID', ?, ?, ?, ?, ?)",
  ).run(near.id, near.deposit_piasters, `near_${near.id}`, `near_${near.id}`, Date.now(), Date.now(), Date.now());
  const inside = cancelBooking(db, { bookingId: near.id, actorType: 'patient', now: nearStart - 2 * 3600 * 1000 });
  assert.equal(inside.booking.status, 'CANCELLED');
  assert.equal(inside.refund, null);
  assert.equal(db.prepare('SELECT count(*) AS c FROM refunds WHERE booking_id = ?').get(near.id).c, 0);
  assert.equal(db.prepare('SELECT status FROM payments WHERE booking_id = ?').get(near.id).status, 'PAID');
});

test('a clinic-side cancellation always refunds, even inside the window', () => {
  const { db } = freshDb();
  const date = openDate(db, 6);
  const booking = createHold(db, { serviceKey: 'root-canal', date, time: '10:00' });
  const start = getBooking(db, booking.id).starts_at;
  db.prepare(
    "INSERT INTO payments (booking_id, provider, method, amount_piasters, status, provider_ref, idempotency_key, created_at, updated_at, paid_at) VALUES (?, 'instapay','instapay',?, 'PAID', ?, ?, ?, ?, ?)",
  ).run(booking.id, booking.deposit_piasters, `cl_${booking.id}`, `cl_${booking.id}`, Date.now(), Date.now(), Date.now());
  const result = cancelBooking(db, { bookingId: booking.id, actorType: 'staff', staffId: 1, now: start - 3600 * 1000 });
  assert.ok(result.refund);
  assert.equal(result.refund.kind, 'manual');
});

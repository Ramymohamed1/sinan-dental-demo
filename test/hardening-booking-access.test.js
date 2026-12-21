'use strict';
/**
 * Fix 1: a booking code on its own must reach nothing.
 *
 * Every code-scoped endpoint needs the code *and* the phone on the booking, and a wrong
 * phone has to look exactly like a wrong code so the answer never confirms that a code
 * exists.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, startServer, openDate } = require('./helpers');
const { getBookingByCode } = require('../src/domain/booking');
const { csrfFor } = require('../src/domain/manage-cookie');

const PHONE = '01012345678';
const OTHER_PHONE = '01198765432';
const NAME = 'مريم فؤاد';

async function hold(server, { date, time = '10:00', service = 'consultation', phone = PHONE, key = 'acc' } = {}) {
  return server.req('POST', '/api/bookings', {
    body: { service, date, time, phone },
    headers: { 'idempotency-key': `hold-${key}-0000001` },
  });
}

/** The four ways into one booking, each as a function of (code, headers). */
function endpoints(code) {
  return [
    ['GET', `/api/bookings/${code}`, undefined],
    ['GET', `/api/bookings/${code}/deposit`, undefined],
    ['POST', `/api/bookings/${code}/deposit`, { body: { method: 'instapay' }, headers: { 'idempotency-key': 'probe-pay-0001' } }],
    ['PATCH', `/api/bookings/${code}/details`, { body: { fullName: NAME, phone: PHONE } }],
  ];
}

test('a booking code on its own reaches nothing, endpoint by endpoint', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await hold(server, { date });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const code = created.body.code;

  for (const [method, url, options] of endpoints(code)) {
    const response = await server.req(method, url, options || {});
    assert.equal(response.status, 404, `${method} ${url} with only the code: ${response.text}`);
    assert.equal(response.body.code, 'NOT_FOUND');
    // Nothing about the patient, the appointment or the deposit came back.
    assert.equal(response.text.includes(NAME), false, `${method} ${url} leaked the patient name`);
    assert.equal(response.text.includes(PHONE), false, `${method} ${url} leaked the phone`);
    assert.equal(response.text.includes('deposit'), false, `${method} ${url} leaked deposit state`);
  }

  // The session endpoint wants a phone too, and answers a validation error, not a booking.
  const session = await server.req('POST', '/api/manage/session', { body: { code } });
  assert.equal(session.status, 422, session.text);
  assert.equal(session.text.includes(NAME), false);

  // The booking itself is untouched: a refused read did not change its state.
  assert.equal(getBookingByCode(db, code).status, 'HELD');
  await server.close();
});

test('a wrong phone and a wrong code are the same answer, byte for byte', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await hold(server, { date });
  const code = created.body.code;

  for (const [method, url, options] of endpoints(code)) {
    const unknownCode = await server.req(method, url.replace(code, 'SN-ZZZZZZZZ'), options || {});
    const wrongPhone = await server.req(method, url, {
      ...(options || {}),
      headers: { ...((options || {}).headers || {}), 'x-booking-phone': OTHER_PHONE },
    });
    const noPhone = await server.req(method, url, options || {});
    assert.equal(unknownCode.status, wrongPhone.status, `${method} ${url}: status differs`);
    assert.equal(unknownCode.status, noPhone.status, `${method} ${url}: status differs`);
    assert.deepEqual(wrongPhone.body, unknownCode.body, `${method} ${url}: body differs for a wrong phone`);
    assert.deepEqual(noPhone.body, unknownCode.body, `${method} ${url}: body differs for a missing phone`);
    assert.equal(wrongPhone.text, unknownCode.text, `${method} ${url}: text differs for a wrong phone`);
  }

  // The same is true of the manage session: unknown code and wrong phone answer alike.
  const a = await server.req('POST', '/api/manage/session', { body: { code: 'SN-ZZZZZZZZ', phone: PHONE } });
  const b = await server.req('POST', '/api/manage/session', { body: { code, phone: OTHER_PHONE } });
  assert.equal(a.status, b.status);
  assert.deepEqual(a.body, b.body);
  await server.close();
});

test('the code and the phone together open the booking, and the phone can move with it', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await hold(server, { date });
  const code = created.body.code;
  const access = { 'x-booking-phone': PHONE };

  const view = await server.req('GET', `/api/bookings/${code}`, { headers: access });
  assert.equal(view.status, 200, view.text);
  assert.equal(view.body.code, code);

  const deposit = await server.req('GET', `/api/bookings/${code}/deposit`, { headers: access });
  assert.equal(deposit.status, 200, deposit.text);
  assert.equal(deposit.body.patient.phone, PHONE);

  // A patient who mistyped a digit fixes it: the header proves the old phone, the body
  // sets the new one, and from then on only the new phone opens the booking.
  const patched = await server.req('PATCH', `/api/bookings/${code}/details`, {
    body: { fullName: NAME, phone: OTHER_PHONE },
    headers: access,
  });
  assert.equal(patched.status, 200, patched.text);

  const oldPhone = await server.req('GET', `/api/bookings/${code}`, { headers: access });
  assert.equal(oldPhone.status, 404, 'the old phone no longer opens the booking');
  const newPhone = await server.req('GET', `/api/bookings/${code}`, { headers: { 'x-booking-phone': OTHER_PHONE } });
  assert.equal(newPhone.status, 200, newPhone.text);
  await server.close();
});

test('the phone is normalised, so +20 and 0020 forms open the same booking', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await hold(server, { date, phone: '+20 101 234 5678' });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const view = await server.req('GET', `/api/bookings/${created.body.code}`, {
    headers: { 'x-booking-phone': '01012345678' },
  });
  assert.equal(view.status, 200, view.text);
  await server.close();
});

test('a hold without a phone is refused: the second factor exists from the first row', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const response = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00' },
    headers: { 'idempotency-key': 'no-phone-hold-0001' },
  });
  assert.equal(response.status, 422, response.text);
  assert.equal(response.body.code, 'VALIDATION');
  assert.ok(response.body.fields.phone);
  await server.close();
});

test('a manage session is bound to its own booking, not to whatever code is in the URL', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);

  const mine = await hold(server, { date, time: '10:00', phone: PHONE, key: 'mine' });
  const theirs = await hold(server, { date, time: '12:00', phone: OTHER_PHONE, key: 'theirs' });
  assert.equal(mine.status, 201, JSON.stringify(mine.body));
  assert.equal(theirs.status, 201, JSON.stringify(theirs.body));

  // A real session for the first booking.
  const session = await server.req('POST', '/api/manage/session', {
    body: { code: mine.body.code, phone: PHONE, otp: '1234' },
  });
  assert.equal(session.status, 200, session.text);
  const token = session.body.manageToken;
  const cookie = `sinan_manage=${token}`;

  // The patient fills their own details so their name is on their booking.
  await server.req('PATCH', `/api/bookings/${mine.body.code}/details`, {
    body: { fullName: NAME, phone: PHONE },
    headers: { 'x-booking-phone': PHONE },
  });

  // With that session, the other booking's code must open nothing.
  const foreignPage = await server.req('GET', `/b/${theirs.body.code}`, { cookie });
  assert.equal(foreignPage.status, 200);
  assert.equal(foreignPage.text.includes('حجزك في سنان'), false, 'the session rendered another booking');
  assert.equal(foreignPage.text.includes('افتح حجزك'), true, 'a foreign code asks for the phone again');

  // And it must not be able to cancel it either.
  const cancelled = await server.req('POST', `/b/${theirs.body.code}/cancel`, {
    cookie,
    body: { csrf: csrfFor(token), reason: 'اختبار' },
  });
  assert.equal(cancelled.status, 401, cancelled.text);
  assert.equal(cancelled.text.includes('حجزك في سنان'), false, 'the refusal rendered the other booking');
  assert.equal(cancelled.text.includes('افتح حجزك'), true, 'the refusal asks for the phone again');
  assert.equal(getBookingByCode(db, theirs.body.code).status, 'HELD', 'the other booking was cancelled');

  // The same session still works on its own booking.
  const ownPage = await server.req('GET', `/b/${mine.body.code}`, { cookie });
  assert.equal(ownPage.status, 200);
  assert.equal(ownPage.text.includes('حجزك في سنان'), true);
  await server.close();
});

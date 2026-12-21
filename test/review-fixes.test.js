'use strict';
/**
 * Regression tests for the defects found in the independent review.
 *
 * Each one fails on 9fd23d7 (the shipped head) and passes on review-fixes. They are
 * written against the HTTP surface where possible, because that is where the defects
 * were observed.
 */
// COOKIE_SECURE has to be in place before src/config is first required, so it is set here
// and not in a test body. This file runs in its own process under node --test.
process.env.COOKIE_SECURE = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { freshDb, startServer, openDate, demoPassword } = require('./helpers');
const config = require('../src/config');

const PHONE = '01012345678';

async function login(server, email, password = demoPassword) {
  const response = await server.req('POST', '/api/staff/login', { body: { email, password } });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return {
    cookie: response.headers.get('set-cookie').split(';')[0],
    csrf: response.body.csrfToken,
    role: response.body.staff.role,
  };
}

test('the patient HTML verification form is rate limited, like the JSON one', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00', phone: PHONE },
    headers: { 'idempotency-key': 'verify-limit-0001' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const code = created.body.code;

  const statuses = [];
  for (let i = 0; i < 20; i += 1) {
    const response = await fetch(`${server.base}/b/${code}/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ phone: PHONE, otp: String(1000 + i) }).toString(),
      redirect: 'manual',
    });
    statuses.push(response.status);
  }
  assert.ok(statuses.includes(429), `no 429 in 20 attempts: ${statuses.join(',')}`);
  // And it never became a 500 while throttling.
  assert.equal(statuses.some((s) => s >= 500), false, statuses.join(','));
  await server.close();
});

test('the patient manage cookie honours COOKIE_SECURE', async () => {
  assert.equal(config.cookieSecure, true, 'the test needs COOKIE_SECURE=true');
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00', phone: PHONE },
    headers: { 'idempotency-key': 'manage-cookie-0001' },
  });
  const code = created.body.code;
  const response = await fetch(`${server.base}/b/${code}/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ phone: PHONE, otp: '1234' }).toString(),
    redirect: 'manual',
  });
  assert.equal(response.status, 302, `expected the redirect after a good code, got ${response.status}`);
  const cookies = response.headers.getSetCookie();
  const manage = cookies.find((c) => c.startsWith('sinan_manage='));
  assert.ok(manage, 'no manage cookie was set');
  assert.match(manage, /;\s*Secure/i, manage);
  assert.match(manage, /HttpOnly/i, manage);
  await server.close();
});

test('a negative or non-numeric refund amount is a 422, not a 500', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00', phone: PHONE },
    headers: { 'idempotency-key': 'refund-amount-0001' },
  });
  const code = created.body.code;
  await server.req('PATCH', `/api/bookings/${code}/details`, {
    body: { fullName: 'مريم فؤاد', phone: PHONE }, headers: { 'x-booking-phone': PHONE },
  });
  const deposit = await server.req('POST', `/api/bookings/${code}/deposit`, {
    body: { method: 'instapay' },
    headers: { 'x-booking-phone': PHONE, 'idempotency-key': 'refund-amount-pay-0001' },
  });
  assert.equal(deposit.status, 201, JSON.stringify(deposit.body));
  const { callback } = require('./helpers');
  const paid = callback(deposit.body.payment);
  await server.req('POST', '/api/payments/instapay/callback', { body: paid.body, headers: paid.headers });

  const admin = await login(server, 'admin@sinan.demo');
  for (const amount of ['-50', 'abc', '0', '-0.01']) {
    const response = await server.req('POST', `/api/staff/bookings/${code}/refund`, {
      body: { reason: 'test', amount }, cookie: admin.cookie, headers: { 'x-csrf-token': admin.csrf },
    });
    assert.equal(response.status, 422, `amount ${amount} gave ${response.status}: ${response.text}`);
    assert.equal(response.body.code, 'VALIDATION');
  }
  // Nothing was written for this booking (the seed ships one refund of its own).
  const bookingId = db.prepare('SELECT id FROM bookings WHERE code = ?').get(code).id;
  assert.equal(db.prepare('SELECT count(*) AS c FROM refunds WHERE booking_id = ?').get(bookingId).c, 0);
  // The honest request still works.
  const good = await server.req('POST', `/api/staff/bookings/${code}/refund`, {
    body: { reason: 'test', amount: '100' }, cookie: admin.cookie, headers: { 'x-csrf-token': admin.csrf },
  });
  assert.equal(good.status, 200, good.text);
  // 100 EGP was asked for; the deposit is smaller, so the refund is capped at it.
  assert.equal(good.body.refund.amountPiasters, deposit.body.payment.amountPiasters);
  await server.close();
});

test('availability rejects a date that is not a real calendar day', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  for (const bad of ['2026-02-30', '2026-13-45', '2026-1-1', 'garbage', "2026-12-23' OR '1'='1", '999999999999999999999']) {
    const one = await server.req('GET', `/api/availability?service=consultation&date=${encodeURIComponent(bad)}`);
    assert.equal(one.status, 422, `date ${bad} gave ${one.status}: ${one.text}`);
    assert.equal(one.body.code, 'VALIDATION');
    const strip = await server.req('GET', `/api/availability/days?service=consultation&from=${encodeURIComponent(bad)}&days=3`);
    assert.equal(strip.status, 422, `from ${bad} gave ${strip.status}: ${strip.text}`);
  }
  // An omitted date still means today, and a real date still answers.
  const today = await server.req('GET', '/api/availability?service=consultation');
  assert.equal(today.status, 200, today.text);
  const real = await server.req('GET', `/api/availability?service=consultation&date=${openDate(db)}`);
  assert.equal(real.status, 200, real.text);
  assert.ok(real.body.slots.length > 0);
  await server.close();
});

test('public responses are gzipped and patient paths are not', async () => {
  const { db } = freshDb();
  const server = await startServer(db);

  // node:http, not fetch: fetch transparently decompresses, which would hide both the
  // header and the wire size this test is about.
  const raw = (path, extra = {}) => new Promise((resolve, reject) => {
    const url = new URL(server.base + path);
    require('node:http').get({ hostname: url.hostname, port: url.port, path: url.pathname, headers: { 'accept-encoding': 'gzip', ...extra } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });

  const page = await raw('/');
  assert.equal(page.headers['content-encoding'], 'gzip');
  const inflated = zlib.gunzipSync(page.body).toString('utf8');
  assert.match(inflated, /<html/i, 'the gzipped body does not decode to the page');
  assert.ok(page.body.length < inflated.length, 'gzip did not make it smaller');

  const catalog = await raw('/api/catalog');
  assert.equal(catalog.headers['content-encoding'], 'gzip');
  JSON.parse(zlib.gunzipSync(catalog.body).toString('utf8'));

  // A client that does not offer gzip gets the plain body.
  const plain = await fetch(`${server.base}/`, { headers: { 'accept-encoding': 'identity' } });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.match(await plain.text(), /<html/i);

  // A private path is left uncompressed: it mixes a CSRF token with patient text.
  const staff = await raw('/staff/login');
  assert.equal(staff.headers['content-encoding'], undefined, 'a staff page must not be compressed');
  assert.match(staff.body.toString('utf8'), /<html/i);

  // A 404 is still a well-formed JSON body, gzipped or not.
  const missing = await raw('/api/nothing');
  assert.equal(missing.status, 404);
  const missingBody = missing.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(missing.body) : missing.body;
  assert.equal(JSON.parse(missingBody.toString('utf8')).code, 'NOT_FOUND');
  await server.close();
});

test('a booking on an existing patient phone does not rename that patient', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const { callback } = require('./helpers');
  const date = openDate(db);
  const phone = '01098765000';

  const first = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00', phone },
    headers: { 'idempotency-key': 'rename-0001' },
  });
  await server.req('PATCH', `/api/bookings/${first.body.code}/details`, {
    body: { fullName: 'الاسم الأصلي', phone }, headers: { 'x-booking-phone': phone },
  });
  const deposit = await server.req('POST', `/api/bookings/${first.body.code}/deposit`, {
    body: { method: 'instapay' }, headers: { 'x-booking-phone': phone, 'idempotency-key': 'rename-pay-0001' },
  });
  const paid = callback(deposit.body.payment);
  await server.req('POST', '/api/payments/instapay/callback', { body: paid.body, headers: paid.headers });
  const before = db.prepare('SELECT * FROM patients WHERE phone = ?').get(phone);
  assert.equal(before.full_name, 'الاسم الأصلي');

  const second = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '11:00', phone },
    headers: { 'idempotency-key': 'rename-0002' },
  });
  await server.req('PATCH', `/api/bookings/${second.body.code}/details`, {
    body: { fullName: 'اسم مختلف', phone }, headers: { 'x-booking-phone': phone },
  });
  const deposit2 = await server.req('POST', `/api/bookings/${second.body.code}/deposit`, {
    body: { method: 'instapay' }, headers: { 'x-booking-phone': phone, 'idempotency-key': 'rename-pay-0002' },
  });
  const paid2 = callback(deposit2.body.payment);
  await server.req('POST', '/api/payments/instapay/callback', { body: paid2.body, headers: paid2.headers });

  const after = db.prepare('SELECT * FROM patients WHERE phone = ?').get(phone);
  assert.equal(after.id, before.id, 'the second booking should join the same patient');
  assert.equal(after.full_name, 'الاسم الأصلي', 'the stored patient name was overwritten');
  // The booking itself still carries the name the patient typed.
  const view = await server.req('GET', `/api/staff/bookings/${second.body.code}`, { cookie: (await login(server, 'admin@sinan.demo')).cookie });
  assert.equal(view.body.patient.name, 'اسم مختلف');
  await server.close();
});

test('a code-scoped booking read is never cached', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const date = openDate(db);
  const created = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:00', phone: PHONE },
    headers: { 'idempotency-key': 'cache-0001' },
  });
  const code = created.body.code;
  for (const [method, url] of [
    ['GET', `/api/bookings/${code}`],
    ['GET', `/api/bookings/${code}/deposit`],
  ]) {
    const response = await server.req(method, url, { headers: { 'x-booking-phone': PHONE } });
    assert.equal(response.status, 200, response.text);
    assert.match(String(response.headers.get('cache-control')), /no-store/, `${url}: ${response.headers.get('cache-control')}`);
  }
  await server.close();
});

test('every seeded demo booking can be opened through the patient manage flow', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const rows = db.prepare('SELECT code, contact_phone FROM bookings').all();
  assert.ok(rows.length >= 7, `only ${rows.length} seeded bookings`);
  for (const row of rows) {
    assert.ok(row.contact_phone, `seeded booking ${row.code} has no contact phone`);
    const response = await server.req('POST', '/api/manage/session', {
      body: { code: row.code, phone: row.contact_phone, otp: '1234' },
    });
    assert.equal(response.status, 200, `${row.code}: ${response.status} ${response.text}`);
  }
  await server.close();
});

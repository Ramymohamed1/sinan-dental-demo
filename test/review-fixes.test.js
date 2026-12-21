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

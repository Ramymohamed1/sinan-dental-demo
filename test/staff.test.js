'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, startServer, openDate } = require('./helpers');

async function login(server, email, password = 'demo-pass-1234') {
  const response = await server.req('POST', '/api/staff/login', { body: { email, password } });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return { cookie: response.headers.get('set-cookie').split(';')[0], csrf: response.body.csrfToken, role: response.body.staff.role };
}

test('staff sign-in, wrong password, and CSRF on mutating requests', async () => {
  const { db } = freshDb();
  const server = await startServer(db);

  const wrong = await server.req('POST', '/api/staff/login', { body: { email: 'admin@sinan.demo', password: 'nope' } });
  assert.equal(wrong.status, 401);

  const admin = await login(server, 'admin@sinan.demo');
  assert.equal((await server.req('GET', '/api/staff/me', { cookie: admin.cookie })).body.staff.role, 'admin');
  assert.equal((await server.req('GET', '/api/staff/agenda', { cookie: admin.cookie })).status, 200);
  assert.equal((await server.req('GET', '/api/staff/agenda')).status, 401);

  const date = openDate(db);
  const hold = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '10:30', phone: '01000000001' },
    headers: { 'idempotency-key': 'staff-csrf-hold' },
  });
  const code = hold.body.code;

  assert.equal((await server.req('POST', `/api/staff/bookings/${code}/cancel`, { body: { reason: 'x' }, cookie: admin.cookie })).status, 403);
  const withCsrf = await server.req('POST', `/api/staff/bookings/${code}/cancel`, {
    body: { reason: 'تجربة' },
    cookie: admin.cookie,
    headers: { 'x-csrf-token': admin.csrf },
  });
  assert.equal(withCsrf.status, 200);
  assert.equal(withCsrf.body.booking.status, 'CANCELLED');
  await server.close();
});

test('a doctor sees only their own day and cannot record money', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const doctor = await login(server, 'omar@sinan.demo');
  const reception = await login(server, 'reception@sinan.demo');

  // A real booking on this doctor's day. It is HELD at first, so it must not appear
  // in the queue, and a doctor may not record money on it.
  //
  // The phone is a fresh number, not a demo patient's: the seed now puts the patient's
  // phone on every demo booking (so those bookings can be opened through the patient
  // manage flow), and the demo patient who owns the two open holds is already at the
  // MAX_ACTIVE_HOLDS_PER_PHONE cap.
  const date = openDate(db, 4);
  const hold = await server.req('POST', '/api/bookings', {
    body: { service: 'root-canal', date, time: '18:00', phone: '01055501234' },
    headers: { 'idempotency-key': 'doctor-scope-hold-0001' },
  });
  assert.equal(hold.status, 201, JSON.stringify(hold.body));
  const code = hold.body.code;

  const manual = await server.req('POST', `/api/staff/bookings/${code}/manual-payment`, {
    body: { method: 'cash', receiptNumber: 'R-1', reason: 'test' },
    cookie: doctor.cookie,
    headers: { 'x-csrf-token': doctor.csrf },
  });
  assert.equal(manual.status, 403);

  const manualReception = await server.req('POST', `/api/staff/bookings/${code}/manual-payment`, {
    body: { method: 'cash', receiptNumber: 'R-2', reason: 'دفع في الاستقبال' },
    cookie: reception.cookie,
    headers: { 'x-csrf-token': reception.csrf },
  });
  assert.equal(manualReception.status, 200, JSON.stringify(manualReception.body));
  assert.equal(manualReception.body.booking.deposit.state, 'confirmed');

  const agenda = await server.req('GET', `/api/staff/agenda?date=${date}`, { cookie: doctor.cookie });
  assert.equal(agenda.status, 200);
  const omarId = db.prepare("SELECT id FROM doctors WHERE slug = 'omar-lotfy'").get().id;
  assert.ok(agenda.body.items.length > 0, 'the doctor day is not empty');
  for (const item of agenda.body.items) assert.equal(item.doctorId, omarId);
  assert.ok(agenda.body.items.some((i) => i.code === code), 'the confirmed booking is in the queue');
  assert.equal(db.prepare("SELECT count(*) AS c FROM audit_log WHERE action = 'payment.manual'").get().c, 1);
  await server.close();
});

test('manual payment needs a receipt number and a reason', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const admin = await login(server, 'admin@sinan.demo');
  const date = openDate(db, 3);
  const hold = await server.req('POST', '/api/bookings', {
    body: { service: 'cleaning', date, time: '13:00', phone: '01000000003' },
    headers: { 'idempotency-key': 'manual-validate' },
  });
  const response = await server.req('POST', `/api/staff/bookings/${hold.body.code}/manual-payment`, {
    body: { method: 'cash' },
    cookie: admin.cookie,
    headers: { 'x-csrf-token': admin.csrf },
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.code, 'VALIDATION');
  await server.close();
});

test('the tooth chart accepts FDI numbers only and orders surfaces', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const admin = await login(server, 'admin@sinan.demo');
  const patientId = db.prepare('SELECT id FROM patients ORDER BY id LIMIT 1').get().id;

  const bad = await server.req('POST', `/api/staff/patients/${patientId}/tooth`, {
    body: { tooth: 99, condition: 'caries' },
    cookie: admin.cookie,
    headers: { 'x-csrf-token': admin.csrf },
  });
  assert.equal(bad.status, 422);

  const good = await server.req('POST', `/api/staff/patients/${patientId}/tooth`, {
    body: { tooth: 26, condition: 'caries', surfaces: 'dom' },
    cookie: admin.cookie,
    headers: { 'x-csrf-token': admin.csrf },
  });
  assert.equal(good.status, 200);
  assert.equal(good.body.tooth.surfaces, 'MOD');
  await server.close();
});

test('the agenda leaves held bookings out of the queue', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const admin = await login(server, 'admin@sinan.demo');
  const date = openDate(db, 2);
  const hold = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date, time: '17:00', phone: '01000000004' },
    headers: { 'idempotency-key': 'held-not-in-queue' },
  });
  const agenda = await server.req('GET', `/api/staff/agenda?date=${date}`, { cookie: admin.cookie });
  assert.equal(agenda.body.items.some((i) => i.code === hold.body.code), false);
  await server.close();
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, openDate, nextFriday } = require('./helpers');
const { slotsForDay } = require('../src/domain/availability');
const { findService } = require('../src/domain/catalog');
const { localToUtc, parseTimeToMinutes, weekdayOfDateStr, addDays } = require('../src/domain/time');

test('Friday is the clinic short day: it opens at 16:00, not in the morning', () => {
  const { db } = freshDb();
  const service = findService(db, 'consultation');
  const friday = nextFriday(db);
  const day = slotsForDay(db, { service, dateStr: friday });
  assert.equal(weekdayOfDateStr(friday), 5);
  assert.equal(day.isOpen, true);
  assert.equal(day.opens, '16:00');
  assert.equal(day.slots[0].start, '16:00');
});

test('a normal day opens at 10:00 and closes the grid before 21:00', () => {
  const { db } = freshDb();
  const service = findService(db, 'consultation');
  const date = openDate(db, 2);
  const day = slotsForDay(db, { service, dateStr: date });
  assert.equal(day.opens, '10:00');
  assert.equal(day.slots[0].start, '10:00');
  const last = day.slots[day.slots.length - 1].start;
  assert.ok(parseTimeToMinutes(last) + 30 <= 21 * 60, `last start ${last}`);
});

test('the last appointment is 20:30 and a longer service stops earlier', () => {
  const { db } = freshDb();
  const date = openDate(db, 2);
  const short = slotsForDay(db, { service: findService(db, 'consultation'), dateStr: date });
  const long = slotsForDay(db, { service: findService(db, 'root-canal'), dateStr: date });
  const lastShort = parseTimeToMinutes(short.slots[short.slots.length - 1].start);
  const lastLong = parseTimeToMinutes(long.slots[long.slots.length - 1].start);
  assert.ok(lastShort <= 20 * 60 + 30, `short last start ${lastShort}`);
  assert.ok(lastLong + 60 <= 21 * 60, `long last start ${lastLong} must end by 21:00`);
  assert.ok(lastLong < lastShort);
});

test('slots in the past are closed, not bookable', () => {
  const { db } = freshDb();
  const date = openDate(db, 2);
  const now = localToUtc(date, '13:00');
  const day = slotsForDay(db, { service: findService(db, 'consultation'), dateStr: date, now });
  assert.equal(day.slots.find((s) => s.start === '10:00').state, 'closed');
  assert.equal(day.slots.find((s) => s.start === '15:00').state, 'available');
});

test('a time off the clinic grid is refused, not silently accepted', async () => {
  const { db } = freshDb();
  const { startServer } = require('./helpers');
  const server = await startServer(db);
  const friday = nextFriday(db);

  // 12:00 on Friday is before the clinic opens; the API must say so.
  const offGrid = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date: friday, time: '12:00', phone: '01000000001' },
    headers: { 'idempotency-key': 'off-grid-friday-0001' },
  });
  assert.equal(offGrid.status, 409);
  assert.equal(offGrid.body.code, 'NO_AVAILABILITY');
  assert.ok(Array.isArray(offGrid.body.alternatives) && offGrid.body.alternatives.length > 0);

  // A time that is not on the 30 minute grid is refused too.
  const oddTime = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date: openDate(db, 2), time: '10:17', phone: '01000000001' },
    headers: { 'idempotency-key': 'off-grid-odd-0001' },
  });
  assert.equal(oddTime.status, 409);

  // And a real grid slot on the same Friday is accepted.
  const ok = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', date: friday, time: '16:00', phone: '01000000001' },
    headers: { 'idempotency-key': 'on-grid-friday-0001' },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  await server.close();
});

test('the contract carries no branch selection at all', async () => {
  const { db } = freshDb();
  const { startServer } = require('./helpers');
  const server = await startServer(db);

  const catalog = await server.req('GET', '/api/catalog');
  assert.equal(catalog.status, 200);
  assert.equal('branches' in catalog.body, false, 'the catalog must not offer branches');
  assert.equal(typeof catalog.body.clinic.addressAr, 'string');
  assert.equal(typeof catalog.body.clinic.phone, 'string');
  assert.ok(Array.isArray(catalog.body.clinic.hours) && catalog.body.clinic.hours.length === 7);
  for (const doctor of catalog.body.doctors) assert.equal('branchIds' in doctor, false);

  const availability = await server.req('GET', `/api/availability?service=consultation&date=${openDate(db, 2)}`);
  assert.equal('branch' in availability.body, false);
  assert.equal(availability.status, 200);

  // A booking that still sends a branch is ignored, not honoured.
  const hold = await server.req('POST', '/api/bookings', {
    body: { service: 'consultation', branch: 'geish', date: openDate(db, 2), time: '11:00', phone: '01000000001' },
    headers: { 'idempotency-key': 'no-branch-contract-0001' },
  });
  assert.equal(hold.status, 201, JSON.stringify(hold.body));
  assert.equal('branch' in hold.body, false);
  assert.equal(typeof hold.body.clinic.addressAr, 'string');

  await server.close();
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb, openDate } = require('./helpers');
const { slotsForDay } = require('../src/domain/availability');
const { findBranch, findService } = require('../src/domain/catalog');
const { localToUtc, weekdayOfDateStr, parseTimeToMinutes } = require('../src/domain/time');

test('Friday opens at 16:00 at الجمهورية and is closed at الجيش', () => {
  const { db } = freshDb();
  const service = findService(db, 'consultation');
  // Find a Friday inside the horizon.
  let date = openDate(db, 'gomhoria', 1);
  for (let i = 0; i < 7; i += 1) {
    if (weekdayOfDateStr(date) === 5) break;
    date = require('../src/domain/time').addDays(date, 1);
  }
  const gomhoria = slotsForDay(db, { branch: findBranch(db, 'gomhoria'), service, dateStr: date });
  const geish = slotsForDay(db, { branch: findBranch(db, 'geish'), service, dateStr: date });

  assert.equal(gomhoria.isOpen, true);
  assert.equal(gomhoria.opens, '16:00');
  assert.equal(gomhoria.slots[0].start, '16:00');
  assert.equal(geish.isOpen, false);
  assert.deepEqual(geish.slots, []);
});

test('the last appointment cannot start after 20:30 and a 60 minute service stops earlier', () => {
  const { db } = freshDb();
  const branch = findBranch(db, 'gomhoria');
  const date = openDate(db, 'gomhoria', 2);
  const short = slotsForDay(db, { branch, service: findService(db, 'consultation'), dateStr: date });
  const long = slotsForDay(db, { branch, service: findService(db, 'root-canal'), dateStr: date });
  const lastShort = parseTimeToMinutes(short.slots[short.slots.length - 1].start);
  const lastLong = parseTimeToMinutes(long.slots[long.slots.length - 1].start);
  assert.ok(lastShort <= 20 * 60 + 30, `short last start ${lastShort}`);
  assert.ok(lastLong + 60 <= 21 * 60, `long last start ${lastLong} must end by 21:00`);
  assert.ok(lastLong < lastShort);
});

test('a closed day has no slots at all', () => {
  const { db } = freshDb();
  const branch = findBranch(db, 'geish');
  let date = openDate(db, 'gomhoria', 1);
  for (let i = 0; i < 7; i += 1) {
    if (weekdayOfDateStr(date) === 5) break;
    date = require('../src/domain/time').addDays(date, 1);
  }
  const day = slotsForDay(db, { branch, service: findService(db, 'consultation'), dateStr: date });
  assert.equal(day.isOpen, false);
});

test('slots in the past are closed, not bookable', () => {
  const { db } = freshDb();
  const branch = findBranch(db, 'gomhoria');
  const date = openDate(db, 'gomhoria', 2);
  const now = localToUtc(date, '13:00');
  const day = slotsForDay(db, { branch, service: findService(db, 'consultation'), dateStr: date, now });
  assert.equal(day.slots.find((s) => s.start === '10:00').state, 'closed');
  assert.equal(day.slots.find((s) => s.start === '15:00').state, 'available');
});

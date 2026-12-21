'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { freshDb, openDate } = require('./helpers');

/**
 * The real double-booking test: eight separate workers, each with its own database
 * connection, race for one slot. Exactly one may win.
 */
test('eight parallel holds on one slot: exactly one wins', async () => {
  const { db, file } = freshDb();
  const date = openDate(db, 'gomhoria', 4);
  db.close();

  const params = { serviceKey: 'root-canal', branchKey: 'gomhoria', date, time: '14:00' };
  const results = await Promise.all(
    Array.from(
      { length: 8 },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(path.join(__dirname, 'worker-hold.js'), {
            workerData: { dbFile: file, params },
          });
          worker.once('message', resolve);
          worker.once('error', reject);
        }),
    ),
  );

  const winners = results.filter((r) => r.ok);
  const losers = results.filter((r) => !r.ok);
  assert.equal(winners.length, 1, `results: ${JSON.stringify(results)}`);
  assert.equal(losers.length, 7);
  for (const loser of losers) assert.equal(loser.code, 'SLOT_TAKEN');

  // Exactly one booking exists for the contested start (the seed has other rows).
  const { openDb } = require('../src/db');
  const { localToUtc } = require('../src/domain/time');
  const check = openDb(file);
  const start = localToUtc(date, '14:00');
  assert.equal(check.prepare('SELECT count(*) AS c FROM bookings WHERE starts_at = ?').get(start).c, 1);
  check.close();
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { freshDb, openDate } = require('./helpers');

/**
 * The real double-booking test: eight separate workers, each with its own database
 * connection, race for one slot. Exactly one may win.
 *
 * It runs the race many times on purpose. A lock conflict appears roughly one run in
 * three under contention, so a single race passes most of the time whether or not the
 * write path handles it. Ten rounds make a regression fail here instead of in front of
 * a patient.
 */
const ROUNDS = 10;
const RACERS = 8;

function race(dbFile, params) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'worker-hold.js'), { workerData: { dbFile, params } });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

test(`eight parallel holds on one slot: exactly one wins, ${ROUNDS} rounds running`, async () => {
  const { db, file } = freshDb();
  const date = openDate(db, 4);
  db.close();

  const params = { serviceKey: 'root-canal', date, time: '14:00' };
  const outcomes = [];

  for (let round = 0; round < ROUNDS; round += 1) {
    const results = await Promise.all(Array.from({ length: RACERS }, () => race(file, params)));
    const winners = results.filter((r) => r.ok);
    const losers = results.filter((r) => !r.ok);

    assert.equal(winners.length, 1, `round ${round + 1}: results ${JSON.stringify(results)}`);
    assert.equal(losers.length, RACERS - 1);
    for (const loser of losers) {
      assert.equal(loser.code, 'SLOT_TAKEN', `round ${round + 1}: ${loser.code}`);
    }
    outcomes.push(winners[0].code);

    // Free the cell again so the next round races for the same slot, and clean up the
    // rows the winner created. The last round's winner stays, so the final check below
    // has something to count.
    if (round === ROUNDS - 1) break;
    const { openDb } = require('../src/db');
    const reset = openDb(file);
    reset.prepare("UPDATE booking_slots SET state = 'released' WHERE booking_id = (SELECT id FROM bookings WHERE code = ?)").run(winners[0].code);
    reset.prepare("UPDATE bookings SET status = 'CANCELLED' WHERE code = ?").run(winners[0].code);
    reset.close();
  }

  assert.equal(new Set(outcomes).size, outcomes.length, 'each round produced a different winner');

  // Exactly one live booking exists for the contested start after the last round.
  const { openDb } = require('../src/db');
  const { localToUtc } = require('../src/domain/time');
  const check = openDb(file);
  const start = localToUtc(date, '14:00');
  const live = check
    .prepare("SELECT count(*) AS c FROM bookings WHERE starts_at = ? AND status IN ('HELD','PENDING_DEPOSIT','CONFIRMED')")
    .get(start).c;
  assert.equal(live, 1);
  check.close();
});

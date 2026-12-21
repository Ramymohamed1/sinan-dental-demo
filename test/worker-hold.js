'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { openDb } = require('../src/db');
const { createHold } = require('../src/domain/booking');

const db = openDb(workerData.dbFile);
try {
  const booking = createHold(db, workerData.params);
  parentPort.postMessage({ ok: true, id: booking.id, code: booking.code });
} catch (err) {
  parentPort.postMessage({ ok: false, code: err.code || err.message });
} finally {
  db.close();
}

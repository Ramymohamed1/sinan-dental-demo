'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const config = require('../config');

/**
 * Open a connection with the pragmas the demo relies on. WAL keeps readers working
 * while a booking transaction writes; busy_timeout lets concurrent processes wait
 * for the write lock instead of failing.
 */
function openDb(file = config.dbFile) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  try {
    db.pragma('journal_mode = WAL');
  } catch (err) {
    db.close();
    // The first PRAGMA needs to write; when it cannot, say why instead of printing a
    // better-sqlite3 stack trace at boot.
    throw new Error(
      `cannot open the database at ${file}: the file or its directory is not writable (${err && err.code ? err.code : err})`,
    );
  }
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  return db;
}

/**
 * SQLite says BUSY when another connection holds the write lock, and BUSY_SNAPSHOT when a
 * deferred transaction that has already read tries to upgrade to a writer after someone
 * else committed. The busy handler waits for the first; it cannot help with the second,
 * which is why the write paths open their transactions with .immediate() and why this
 * wrapper still retries a bounded number of times.
 */
const BUSY_CODES = new Set(['SQLITE_BUSY', 'SQLITE_BUSY_SNAPSHOT', 'SQLITE_BUSY_TIMEOUT']);

function isBusy(err) {
  return Boolean(err && BUSY_CODES.has(err.code));
}

// Synchronous pause: better-sqlite3 is synchronous, so a retry cannot yield to the loop.
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withBusyRetry(fn, { attempts = 6, baseDelayMs = 10 } = {}) {
  let last;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return fn();
    } catch (err) {
      if (!isBusy(err)) throw err;
      last = err;
      sleepSync(baseDelayMs * (i + 1) + Math.floor(Math.random() * 10));
    }
  }
  throw last;
}

module.exports = { openDb, withBusyRetry, isBusy };

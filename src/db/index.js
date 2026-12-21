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
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  return db;
}

module.exports = { openDb };

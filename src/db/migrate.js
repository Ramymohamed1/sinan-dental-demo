'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./index');
const config = require('../config');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function listMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: Number.parseInt(f.split('_')[0], 10), file: f }));
}

/** Apply every migration newer than PRAGMA user_version, each in its own transaction. */
function migrate(db) {
  const applied = [];
  for (const { version, file } of listMigrations()) {
    const current = db.pragma('user_version', { simple: true });
    if (version <= current) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const run = db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version}`);
    });
    run();
    applied.push(file);
  }
  return applied;
}

if (require.main === module) {
  const db = openDb();
  const applied = migrate(db);
  console.log(applied.length ? `applied: ${applied.join(', ')}` : 'already up to date');
  console.log(`database: ${config.dbFile}`);
  db.close();
}

module.exports = { migrate, listMigrations };

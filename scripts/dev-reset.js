'use strict';
/** Drop the local database, migrate and reseed. Safe: demo data only. */
const fs = require('node:fs');
const config = require('../src/config');
const { openDb } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { seed } = require('../src/db/seed');

for (const suffix of ['', '-wal', '-shm']) {
  const file = `${config.dbFile}${suffix}`;
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
const db = openDb();
migrate(db);
const result = seed(db);
console.log('database reset:', config.dbFile);
console.log('seeded:', result.counts);
console.log('staff accounts:');
for (const member of result.staff) console.log(`  ${member.email}  (${member.role})`);
if (result.generatedPassword) {
  console.log(`  password: ${result.password}`);
  console.log('  (generated once and stored only as a hash; set DEMO_STAFF_PASSWORD to choose your own)');
} else {
  console.log('  password: from DEMO_STAFF_PASSWORD');
}
db.close();

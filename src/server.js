'use strict';
const config = require('./config');
const { openDb } = require('./db');
const { migrate } = require('./db/migrate');
const { seed } = require('./db/seed');
const { createApp } = require('./app');
const { startReleaseSweeper, startPaymentReconciler } = require('./jobs/release');

const db = openDb();
const applied = migrate(db);
if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);

const empty = db.prepare('SELECT count(*) AS c FROM clinic').get().c === 0;
if (empty && config.seedDemo) {
  const result = seed(db);
  console.log(`seeded demo clinic: ${JSON.stringify(result.counts)}`);
}

if (config.webhookSecretGenerated) {
  console.log('PAYMENT_WEBHOOK_SECRET is not set: using a random secret for this process only.');
}

const app = createApp({ db });
const sweeper = startReleaseSweeper(db);
const reconciler = startPaymentReconciler(db);
const server = app.listen(config.port, () => {
  console.log(`سنان demo listening on http://localhost:${config.port} (${config.env})`);
});

function shutdown() {
  clearInterval(sweeper);
  clearInterval(reconciler);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server, db };

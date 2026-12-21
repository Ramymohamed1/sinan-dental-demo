'use strict';
const path = require('node:path');
const { assertStartup, ProductionRefusal } = require('./production');

function fatal(err) {
  if (err && err.name === 'ProductionRefusal') {
    process.stderr.write(
      'refusing to start: NODE_ENV=production\n' + err.problems.map((problem) => `  - ${problem}`).join('\n') + '\n',
    );
  } else {
    process.stderr.write(`refusing to start: ${err && err.message ? err.message : err}\n`);
  }
  process.exit(1);
}

let server = null;
let db = null;

try {
  const config = require('./config');
  const { openDb } = require('./db');
  const { migrate } = require('./db/migrate');
  const { seed } = require('./db/seed');
  const { getSettings } = require('./db/settings');
  const { createApp } = require('./app');
  const { startReleaseSweeper, startPaymentReconciler } = require('./jobs/release');

  if (config.envFile && !config.isProd) {
    console.log(`env: loaded ${path.relative(config.repoRoot, config.envFile)}`);
  }

  db = openDb();
  const applied = migrate(db);
  if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);

  // Production refuses the demo affordances before anything is served: the fixed
  // verification code, the sandbox providers, the demo seed, placeholder secrets.
  assertStartup({ config, settings: getSettings(db) });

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
  server = app.listen(config.port, () => {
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
} catch (err) {
  fatal(err);
}

module.exports = { server, db, ProductionRefusal };

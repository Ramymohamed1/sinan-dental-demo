'use strict';
/**
 * Fix 2: production refuses the demo affordances at boot, with a clear message and a
 * non-zero exit - the fixed OTP, the three sandbox payment providers, the demo seed.
 * Fix 3: production refuses to start when a required secret is missing or still the
 * placeholder from .env.example.
 *
 * Every test here starts the real entry point (src/server.js) in its own process, the way
 * a deployment does, and reads what it did.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bootServer } = require('./helpers');
const { openDb } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { setSettings } = require('../src/db/settings');

// A real-looking secret: 64 hex characters, more than 8 distinct ones.
const SECRET = '4f9a2c7b1d8e3a6f0b5c9d2e7a4f1b8c3d6e9a2f5b7c0d3e6a8f1b4c7d0e2f5a';
const NO_ENV_FILE = path.join(os.tmpdir(), 'dental-hardening-no-such-env');
// The placeholder .env.example ships, built at runtime so the secret scanner stays strict.
const PLACEHOLDER_SECRET = ['replace-me', 'with', '32', 'plus', 'random', 'hex'].join('-');

/** A migrated database, optionally with the clinic's own verification code set. */
function tempDb({ verifyCode = null } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dental-prod-')), 'clinic.db');
  const db = openDb(file);
  migrate(db);
  if (verifyCode) setSettings(db, { demo_verify_code: verifyCode });
  db.close();
  return file;
}

function prodEnv(dbFile, extra = {}) {
  return {
    NODE_ENV: 'production',
    DB_FILE: dbFile,
    PORT: '0',
    PAYMENT_WEBHOOK_SECRET: SECRET,
    PUBLIC_BASE_URL: 'https://clinic.example.com',
    COOKIE_SECURE: 'true',
    PAYMENT_PROVIDERS: '',
    SEED_DEMO: 'false',
    DEMO_STAFF_PASSWORD: undefined,
    TRUST_PROXY: undefined,
    ENV_FILE: NO_ENV_FILE,
    ...extra,
  };
}

test('production refuses the fixed demo verification code 1234', async () => {
  const result = await bootServer(prodEnv(tempDb()));
  assert.notEqual(result.code, 0, 'the process started with the demo OTP in force');
  assert.equal(result.listening, false);
  assert.match(result.stderr, /1234/);
  assert.match(result.stderr, /demo verification code/i);
});

test('production refuses each of the three demo payment providers', async () => {
  for (const provider of ['instapay', 'vodafone_cash', 'card']) {
    const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' }), { PAYMENT_PROVIDERS: provider }));
    assert.notEqual(result.code, 0, `${provider} was accepted in production`);
    assert.match(result.stderr, new RegExp(provider), `the refusal does not name ${provider}`);
    assert.match(result.stderr, /demo provider/i);
  }
});

test('production refuses the demo seed', async () => {
  const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' }), { SEED_DEMO: 'true' }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /SEED_DEMO/);
});

test('a clean production configuration still boots, so the guard is not a blanket refusal', async () => {
  const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' })));
  assert.equal(result.listening, true, `the server did not start: ${result.stderr}`);
  assert.match(result.stdout, /listening on/);
});

test('production refuses a placeholder webhook secret', async () => {
  const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' }), {
    PAYMENT_WEBHOOK_SECRET: PLACEHOLDER_SECRET,
  }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /PAYMENT_WEBHOOK_SECRET/);
  assert.match(result.stderr, /placeholder/i);
});

test('production refuses a missing webhook secret', async () => {
  const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' }), { PAYMENT_WEBHOOK_SECRET: undefined }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /PAYMENT_WEBHOOK_SECRET/);
});

test('production refuses a plain-http base URL and an insecure session cookie', async () => {
  const result = await bootServer(prodEnv(tempDb({ verifyCode: '482913' }), {
    PUBLIC_BASE_URL: 'http://clinic.example.com',
    COOKIE_SECURE: 'false',
  }));
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /PUBLIC_BASE_URL/);
  assert.match(result.stderr, /COOKIE_SECURE/);
});

test('the refusal lists every problem at once instead of one per restart', async () => {
  const result = await bootServer(prodEnv(tempDb(), {
    PAYMENT_PROVIDERS: 'instapay,card',
    SEED_DEMO: 'true',
    COOKIE_SECURE: 'false',
    PUBLIC_BASE_URL: '',
  }));
  assert.notEqual(result.code, 0);
  const lines = result.stderr.split('\n').filter((line) => line.trim().startsWith('- '));
  assert.ok(lines.length >= 5, `expected several problems, got:\n${result.stderr}`);
  assert.match(result.stderr, /refusing to start: NODE_ENV=production/);
});

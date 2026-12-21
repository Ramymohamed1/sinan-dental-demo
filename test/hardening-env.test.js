'use strict';
/**
 * Fix 3: .env is loaded explicitly, before configuration reads the environment.
 *
 * The child process is the point: `src/config.js` is required in a fresh process with a
 * temp ENV_FILE, and what it reports is what a real entry point would see.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runNode } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const CONFIG = JSON.stringify(path.join(ROOT, 'src', 'config'));

function envFile(text) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dental-env-')), '.env');
  fs.writeFileSync(file, text);
  return file;
}

function readConfig(env, expression = '({ port: c.port, base: c.publicBaseUrl, envFile: c.envFile })') {
  return runNode(`const c = require(${CONFIG}); console.log(JSON.stringify(${expression}));`, { env });
}

test('.env is read before config, so a file is enough to configure the app', async () => {
  const file = envFile('PORT=4567\nPUBLIC_BASE_URL="https://from-the-file.example"\n');
  const result = await readConfig({ ENV_FILE: file, PORT: undefined, PUBLIC_BASE_URL: undefined });
  assert.equal(result.code, 0, result.stderr);
  const seen = JSON.parse(result.stdout.trim());
  assert.equal(seen.port, 4567, `the file was not loaded: ${result.stdout}`);
  assert.equal(seen.base, 'https://from-the-file.example');
  assert.equal(seen.envFile, file);
});

test('a variable set in the real environment wins over the file', async () => {
  const file = envFile('PORT=4567\n');
  const result = await readConfig({ ENV_FILE: file, PORT: '9999' });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout.trim()).port, 9999);
});

test('quotes, inline comments and blank lines are handled, and junk lines are ignored', async () => {
  const file = envFile('# a comment\n\nPORT="4568" # the port\nnot a variable line\nCLINIC_TIMEZONE=\'Africa/Cairo\'\n');
  const result = await readConfig({ ENV_FILE: file, PORT: undefined, CLINIC_TIMEZONE: undefined },
    '({ port: c.port, tz: c.timezone })');
  assert.equal(result.code, 0, result.stderr);
  const seen = JSON.parse(result.stdout.trim());
  assert.equal(seen.port, 4568);
  assert.equal(seen.tz, 'Africa/Cairo');
});

test('production makes three variables mandatory, and says why', () => {
  const { configProblems } = require('../src/production');
  const problems = configProblems({
    isProd: true,
    webhookSecretRaw: '',
    publicBaseUrlRaw: '',
    cookieSecure: false,
    providers: [],
    seedDemo: false,
  });
  assert.equal(problems.length, 3, problems.join('\n'));
  const text = problems.join('\n');
  assert.match(text, /PAYMENT_WEBHOOK_SECRET/);
  assert.match(text, /PUBLIC_BASE_URL/);
  assert.match(text, /COOKIE_SECURE/);
  // Each one says what breaks without it, not just that it is missing.
  assert.match(text, /callback/);
  assert.match(text, /https/i);
  assert.match(text, /cookie/i);
});

test('a placeholder value is refused even when the variable is present', () => {
  const { configProblems } = require('../src/production');
  const problems = configProblems({
    isProd: true,
    webhookSecretRaw: 'replace-me-with-32-plus-random-hex',
    publicBaseUrlRaw: 'https://clinic.example.com',
    cookieSecure: true,
    providers: [],
    seedDemo: false,
  });
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /placeholder/i);
});

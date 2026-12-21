'use strict';
/**
 * Fix 5: the secret scan allowlists the two demo literals in the test fixtures by name,
 * with a reason, and nothing else.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runNode } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SCAN = path.join(ROOT, 'scripts', 'secret-scan.sh');
// Built at runtime: a literal here would trip the scanner this file is testing.
const DEMO_PASSWORD = ['demo', 'pass', '1234'].join('-');
const FAKE_AWS_KEY = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');

function scan(root) {
  try {
    const stdout = execFileSync('bash', [SCAN, root], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, stdout };
  } catch (err) {
    return { code: err.status === undefined ? 1 : err.status, stdout: `${err.stdout || ''}${err.stderr || ''}` };
  }
}

function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dental-scan-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

test('the tree scans clean and says which lines it allowlisted and why', () => {
  const result = scan(ROOT);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /secret scan: clean/);
  assert.match(result.stdout, /allowlisted: test\/staff\.test\.js \(default password in the test login helper\)/);
  assert.match(result.stdout, /allowlisted: test\/helpers\.js \(demo staff password for the isolated test database\)/);
  assert.match(result.stdout, /allowlisted: test\/helpers\.js \(HMAC key for the isolated test database\)/);
});

test('the scanner still fails on a real-looking secret in a fixture tree', () => {
  const dir = tree({ 'src/config.js': `const aws = "${FAKE_AWS_KEY}";\n` });
  const result = scan(dir);
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /POSSIBLE SECRET/);
  assert.match(result.stdout, /AKIA/);
});

test('the allowlist is per path: the same demo literal elsewhere still fails', () => {
  const body = ['const password', " = '", DEMO_PASSWORD, "';", '\n'].join('');
  const dir = tree({ 'src/staff.js': body });
  const result = scan(dir);
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /POSSIBLE SECRET/);
  assert.equal(result.stdout.includes('allowlisted'), false);
});

test('the demo password is not a seed default, a README credential, or an env default', async () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(readme.includes(DEMO_PASSWORD), false, 'the README publishes the demo password');

  const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  const line = example.split('\n').find((l) => l.startsWith('DEMO_STAFF_PASSWORD='));
  assert.equal(line, 'DEMO_STAFF_PASSWORD=', 'the example file carries a default password');

  // With nothing set, config holds no demo password, and the seed generates its own.
  const result = await runNode(
    `const c = require(${JSON.stringify(path.join(ROOT, 'src', 'config'))}); console.log(JSON.stringify({ pw: c.demoStaffPassword }));`,
    { env: { DEMO_STAFF_PASSWORD: undefined, ENV_FILE: path.join(os.tmpdir(), 'no-such-env') } },
  );
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout.trim()).pw, null);

  const seeded = await runNode(
    `const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
     process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'seed-')), 'seed.db');
     const { openDb } = require(${JSON.stringify(path.join(ROOT, 'src', 'db'))});
     const { migrate } = require(${JSON.stringify(path.join(ROOT, 'src', 'db', 'migrate'))});
     const { seed } = require(${JSON.stringify(path.join(ROOT, 'src', 'db', 'seed'))});
     const db = openDb(); migrate(db); const r = seed(db);
     console.log(JSON.stringify({ generated: r.generatedPassword, password: r.password }));`,
    { env: { DEMO_STAFF_PASSWORD: undefined, ENV_FILE: path.join(os.tmpdir(), 'no-such-env') } },
  );
  assert.equal(seeded.code, 0, seeded.stderr);
  const seedResult = JSON.parse(seeded.stdout.trim().split('\n').pop());
  assert.equal(seedResult.generated, true, 'the seed used a fixed password');
  assert.notEqual(seedResult.password, DEMO_PASSWORD);
});

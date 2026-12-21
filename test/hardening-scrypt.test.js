'use strict';
/**
 * Fix 6: scrypt parameters, and the migration path for hashes made under the old ones.
 *
 * The point of these tests is that raising the cost cannot lock anyone out: an old hash
 * verifies with the parameters stored inside it, and is rewritten at the new cost on the
 * next successful sign-in.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { freshDb, startServer } = require('./helpers');
const { hashPassword, verifyPassword, needsRehash } = require('../src/auth/passwords');

const PASSWORD = 'correct-horse-battery';
// Built at runtime so the secret scanner, which this suite also tests, stays strict.
const WRONG = ['nope', 'nope', 'nope'].join('-');

/** A hash exactly as the old code wrote it: N = 2^14, r = 8, p = 1. */
function legacyHash(password, { N = 16384, r = 8, p = 1 } = {}) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

test('new hashes use the OWASP scrypt parameters', () => {
  const stored = hashPassword(PASSWORD);
  const [scheme, N, r, p] = stored.split('$');
  assert.equal(scheme, 'scrypt');
  assert.equal(Number(N), 131072, `a new hash is made with N=${N}, below the OWASP figure`);
  assert.equal(Number(r), 8);
  assert.equal(Number(p), 1);
  assert.equal(verifyPassword(PASSWORD, stored), true);
  assert.equal(typeof needsRehash, 'function', 'there is no way to tell an old hash from a current one');
  assert.equal(needsRehash(stored), false);
});

test('a hash made with the old parameters still verifies and is marked for upgrade', () => {
  assert.equal(typeof needsRehash, 'function', 'there is no upgrade path for existing hashes');
  const stored = legacyHash(PASSWORD);
  assert.equal(verifyPassword(PASSWORD, stored), true, 'an existing staff account would be locked out');
  assert.equal(verifyPassword(WRONG, stored), false);
  assert.equal(needsRehash(stored), true);
});

test('a successful sign-in rewrites an old hash at the new cost, and the password still works', async () => {
  const { db } = freshDb();
  const server = await startServer(db);
  const email = 'legacy@sinan.demo';
  db.prepare('INSERT INTO staff (email, name_ar, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(email, 'حساب قديم', legacyHash(PASSWORD), 'admin', Date.now());

  const before = db.prepare('SELECT password_hash FROM staff WHERE email = ?').get(email).password_hash;
  assert.match(before, /^scrypt\$16384\$/, 'the fixture must start at the old cost');

  const login = await server.req('POST', '/api/staff/login', { body: { email, password: PASSWORD } });
  assert.equal(login.status, 200, login.text);

  const after = db.prepare('SELECT password_hash FROM staff WHERE email = ?').get(email).password_hash;
  assert.match(after, /^scrypt\$131072\$8\$1\$/, 'the hash was not upgraded on sign-in');
  assert.equal(verifyPassword(PASSWORD, after), true, 'the upgraded hash rejects the real password');
  assert.equal(verifyPassword(WRONG, after), false);

  // The next sign-in works against the upgraded hash.
  const again = await server.req('POST', '/api/staff/login', { body: { email, password: PASSWORD } });
  assert.equal(again.status, 200, again.text);

  const wrong = await server.req('POST', '/api/staff/login', { body: { email, password: WRONG } });
  assert.equal(wrong.status, 401);
  await server.close();
});

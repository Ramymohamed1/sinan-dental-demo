'use strict';
const crypto = require('node:crypto');

/**
 * Staff passwords.
 *
 * Current parameters: N = 2^17 (131072), r = 8, p = 1, 32-byte key, 16-byte random salt.
 * That is the OWASP Password Storage Cheat Sheet's scrypt setting (N=2^17, r=8, p=1,
 * 128 MiB of memory); the previous N = 2^14 was below it.
 *
 * The cost is stored inside every hash, in the `scrypt$N$r$p$salt$hash` string, so a
 * stored password is verified with the parameters it was made with. Raising the target
 * therefore cannot lock anyone out: an old hash still verifies, and the login path
 * rewrites it at the new cost the first time that account signs in (needsRehash below).
 * A wrong change - recomputing with the new N against an old hash - would reject every
 * existing password, which is why nothing here derives a hash from the current constants
 * unless it is creating or upgrading one.
 */
const SCRYPT = {
  N: 131072,
  r: 8,
  p: 1,
  keylen: 32,
  // scrypt needs 128 * N * r bytes; Node's default cap is 32 MiB and would refuse N=2^17.
  maxmem: 256 * 1024 * 1024,
};
// A stored hash is attacker-reachable only through the database, but a corrupt row must
// not make a login attempt allocate gigabytes.
const MAX_N = 1 << 20;

function derive(password, salt, { N, r, p, keylen }) {
  return crypto.scryptSync(password, salt, keylen, {
    N,
    r,
    p,
    maxmem: Math.max(SCRYPT.maxmem, 128 * N * r * 2),
  });
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = derive(password, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function parse(stored) {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
  if (N < 2 || N > MAX_N || r < 1 || p < 1) return null;
  const salt = Buffer.from(parts[4], 'hex');
  const hash = Buffer.from(parts[5], 'hex');
  if (!salt.length || !hash.length) return null;
  return { N, r, p, salt, hash };
}

function verifyPassword(password, stored) {
  const parsed = parse(stored);
  if (!parsed) return false;
  let derived;
  try {
    derived = derive(password, parsed.salt, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      keylen: parsed.hash.length,
    });
  } catch {
    return false;
  }
  return derived.length === parsed.hash.length && crypto.timingSafeEqual(derived, parsed.hash);
}

/** True when a stored hash was made with weaker parameters than the current target. */
function needsRehash(stored) {
  const parsed = parse(stored);
  if (!parsed) return true;
  return parsed.N < SCRYPT.N || parsed.r < SCRYPT.r || parsed.p < SCRYPT.p || parsed.hash.length < SCRYPT.keylen;
}

/**
 * Patient-facing booking code. Eight symbols from a 32-symbol alphabet, which is 32^8 =
 * 2^40 (about 1.1e12) possibilities, generated from CSPRNG bytes. The code alone is never
 * enough: managing a booking also needs the phone on it plus the verification code.
 */
function bookingCode(random = crypto.randomBytes) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = random(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return `SN-${out}`;
}

module.exports = { hashPassword, verifyPassword, needsRehash, bookingCode, SCRYPT };

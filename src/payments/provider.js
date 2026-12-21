'use strict';
/**
 * Payment provider interface.
 *
 * A provider is a plain object with four methods; the rest of the code never knows
 * which one is in use:
 *
 *   name                 stable id, also stored on the payment row
 *   labelAr              Arabic label for the checkout
 *   createIntent({payment, booking, amountPiasters})
 *                        -> { providerRef, redirectUrl, instructionsAr }
 *   verifyCallback({rawBody, headers})
 *                        -> { ok, providerRef, status: 'paid'|'processing'|'failed', amountPiasters, reason }
 *   queryStatus({payment})
 *                        -> { status, amountPiasters }   (staff "verify payment" re-check)
 *   refund({payment, amountPiasters})
 *                        -> { refundRef }
 *
 * The demo implementations below never contact a network and never hold credentials.
 * Their webhook signature is a real HMAC so the verification path is the same one a
 * production provider would take.
 */
const crypto = require('node:crypto');

/**
 * The signed string covers everything the server checks: which intent, what happened, how
 * much, in which currency, and when the provider says it happened. The timestamp is what
 * makes a captured callback expire.
 */
function signPayload(secret, providerRef, status, amountPiasters, currency = 'EGP', timestamp = '') {
  return crypto
    .createHmac('sha256', secret)
    .update(`${providerRef}.${status}.${amountPiasters}.${currency}.${timestamp}`)
    .digest('hex');
}

/** Constant-time comparison of two hex signatures. */
function timingSafeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

module.exports = { signPayload, timingSafeEqualHex };

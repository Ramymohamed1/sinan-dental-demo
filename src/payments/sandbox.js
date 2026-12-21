'use strict';
const crypto = require('node:crypto');
const config = require('../config');
const { signPayload, timingSafeEqualHex } = require('./provider');

/**
 * Shared behaviour of the three demo providers. Everything is local: an intent is a
 * reference plus a page on this server that pretends to be the provider.
 */
function createSandboxProvider({ name, labelAr, instructionsAr }) {
  return {
    name,
    labelAr,
    isDemo: true,

    createIntent({ payment, amountPiasters }) {
      const providerRef = `${name}_${crypto.randomBytes(9).toString('hex')}`;
      return {
        providerRef,
        redirectUrl: `${config.publicBaseUrl}/demo/pay/${providerRef}`,
        instructionsAr,
        amountPiasters,
      };
    },

    /** Parse and verify a webhook body. Throws nothing; returns ok:false on bad input. */
    verifyCallback({ rawBody, headers }) {
      let payload;
      try {
        payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || ''));
      } catch {
        return { ok: false, reason: 'bad_json' };
      }
      const { providerRef, status, amountPiasters } = payload;
      if (!providerRef || !status) return { ok: false, reason: 'missing_fields' };
      const signature = headers['x-demo-signature'];
      const expected = signPayload(config.webhookSecret, providerRef, status, amountPiasters);
      if (!timingSafeEqualHex(signature, expected)) return { ok: false, reason: 'bad_signature' };
      if (!providerRef.startsWith(`${name}_`)) return { ok: false, reason: 'wrong_provider' };
      return {
        ok: true,
        providerRef,
        status,
        amountPiasters,
        reason: payload.reason || null,
        receivedAt: Date.now(),
      };
    },

    /**
     * Staff "verify payment" re-query. The demo provider has no upstream, so it
     * reports what it recorded for the reference; a real provider would call its API.
     */
    queryStatus({ payment }) {
      const map = {
        PAID: 'paid',
        REFUNDED: 'paid',
        REFUND_PENDING: 'paid',
        FAILED: 'failed',
        PROCESSING: 'processing',
        INITIATED: 'pending',
      };
      return { status: map[payment.status] || 'pending', amountPiasters: payment.amount_piasters };
    },

    refund({ payment, amountPiasters }) {
      return { refundRef: `${name}_rf_${crypto.randomBytes(6).toString('hex')}`, amountPiasters };
    },
  };
}

module.exports = { createSandboxProvider };

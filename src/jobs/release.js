'use strict';
const config = require('../config');
const { releaseExpiredHolds } = require('../domain/booking');
const { reconcileProcessing } = require('../domain/deposit');

/**
 * Releases unpaid holds. Availability already ignores expired holds, so this is the
 * cleanup that keeps records and the staff queue honest.
 */
function startReleaseSweeper(db, intervalMs = config.releaseSweepSeconds * 1000) {
  const timer = setInterval(() => {
    try {
      const released = releaseExpiredHolds(db);
      if (released) process.stdout.write(`released ${released} expired hold(s)\n`);
    } catch (err) {
      process.stderr.write(`release sweep failed: ${err.message}\n`);
    }
  }, intervalMs);
  timer.unref?.();
  return timer;
}

/**
 * A payment that sat in PROCESSING past the reconciliation window is re-queried at the
 * provider, so a lost callback cannot leave a booking unconfirmed for ever.
 */
function startPaymentReconciler(db, intervalMs = config.reconcileSweepSeconds * 1000) {
  const timer = setInterval(() => {
    try {
      const results = reconcileProcessing(db, { olderThanMinutes: config.reconcileAfterMinutes });
      if (results.length) process.stdout.write(`reconciled ${results.length} processing payment(s)\n`);
    } catch (err) {
      process.stderr.write(`reconcile sweep failed: ${err.message}\n`);
    }
  }, intervalMs);
  timer.unref?.();
  return timer;
}

module.exports = { startReleaseSweeper, startPaymentReconciler };

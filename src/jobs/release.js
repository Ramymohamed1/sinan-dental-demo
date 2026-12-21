'use strict';
const config = require('../config');
const { releaseExpiredHolds } = require('../domain/booking');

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

module.exports = { startReleaseSweeper };

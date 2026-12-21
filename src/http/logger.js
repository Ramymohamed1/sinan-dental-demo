'use strict';
/**
 * Request log: method, path, status and duration only. No bodies, no query strings,
 * no phone numbers and no names - the demo handles patient data.
 */
function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    // Codes are SN- plus eight symbols; matching only six left the last two in the log.
    const path = req.path.replace(/\/SN-[A-Z0-9]{8}/g, '/:code');
    process.stdout.write(`${req.method} ${path} ${res.statusCode} ${ms.toFixed(0)}ms\n`);
  });
  next();
}

module.exports = { requestLogger };

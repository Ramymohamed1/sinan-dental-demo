'use strict';
const { AppError } = require('./errors');
const { clientKey } = require('./client-ip');

/**
 * Small in-memory sliding-window limiter. Good enough for a single-node demo and
 * for slowing down credential stuffing; a real deployment puts this in Redis.
 *
 * The bucket key is the client address as Express resolved it: behind a trusted proxy
 * that is the forwarded patient address (so two patients behind one NAT keep two
 * buckets), and with no proxy it is the socket address (so a header cannot mint a new
 * bucket). See src/http/client-ip.js for the rule.
 */
function createLimiter({ windowMs = 60_000, max = 30, key = (req) => clientKey(req), name = 'default' } = {}) {
  const hits = new Map();

  function middleware(req, res, next) {
    const now = Date.now();
    const id = `${name}:${key(req)}`;
    const bucket = (hits.get(id) || []).filter((t) => now - t < windowMs);
    if (bucket.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return next(new AppError('RATE_LIMITED'));
    }
    bucket.push(now);
    hits.set(id, bucket);
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
    }
    return next();
  }

  middleware.reset = () => hits.clear();
  return middleware;
}

module.exports = { createLimiter };

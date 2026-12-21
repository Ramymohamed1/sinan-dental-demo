'use strict';
const { AppError } = require('./errors');

/**
 * Small in-memory sliding-window limiter. Good enough for a single-node demo and
 * for slowing down credential stuffing; a real deployment puts this in Redis.
 */
function createLimiter({ windowMs = 60_000, max = 30, key = (req) => req.ip, name = 'default' } = {}) {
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

'use strict';
const crypto = require('node:crypto');
const { AppError, validation } = require('./errors');

function hashRequest(body) {
  const stable = JSON.stringify(body ?? {}, Object.keys(body ?? {}).sort());
  return crypto.createHash('sha256').update(stable).digest('hex');
}

function readKey(req) {
  const key = req.get('idempotency-key');
  if (!key || key.length < 8 || key.length > 200) {
    throw validation({ 'Idempotency-Key': 'لازم تبعت Idempotency-Key (8 حروف على الأقل) مع الطلب ده.' });
  }
  return key;
}

function replay(db, key, scope, requestHash) {
  const row = db.prepare('SELECT * FROM idempotency_keys WHERE key = ?').get(key);
  if (!row) return null;
  if (row.scope !== scope || row.request_hash !== requestHash) {
    throw new AppError('CONFLICT', { messageAr: 'نفس المفتاح اتبعت بطلب مختلف. استخدم مفتاح جديد.' });
  }
  return JSON.parse(row.response_json);
}

function remember(db, key, scope, requestHash, body) {
  try {
    db.prepare('INSERT INTO idempotency_keys (key, scope, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(key, scope, requestHash, JSON.stringify(body), Date.now());
  } catch (err) {
    if (!(err && typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT'))) throw err;
  }
}

/** Run fn once per Idempotency-Key and replay the stored response afterwards. */
function withIdempotency(db, { key, scope, body }, fn) {
  const requestHash = hashRequest(body);
  const existing = replay(db, key, scope, requestHash);
  if (existing) return { replayed: true, body: existing };
  const result = fn();
  remember(db, key, scope, requestHash, result);
  return { replayed: false, body: result };
}

module.exports = { readKey, hashRequest, replay, remember, withIdempotency };

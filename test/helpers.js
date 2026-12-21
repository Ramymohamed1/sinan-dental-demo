'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// Isolated database per test file, and a stable webhook secret before config loads.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dental-test-'));
process.env.DB_FILE = path.join(dir, 'test.db');
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
process.env.DEMO_STAFF_PASSWORD = 'demo-pass-1234';
process.env.NODE_ENV = 'test';

const { openDb } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { seed } = require('../src/db/seed');
const { createApp } = require('../src/app');
const config = require('../src/config');
const time = require('../src/domain/time');

function freshDb() {
  const file = path.join(dir, `db-${crypto.randomUUID()}.db`);
  const db = openDb(file);
  migrate(db);
  seed(db, { staffPassword: 'demo-pass-1234' });
  return { db, file };
}

const openServers = new Set();
// A failed assertion must never leave a listening server behind: node:test would wait
// on the open handle and the whole suite would hang instead of reporting the failure.
const { after } = require('node:test');
after(async () => {
  for (const server of openServers) await new Promise((resolve) => server.close(resolve));
  openServers.clear();
});

async function startServer(db) {
  const app = createApp({ db });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  openServers.add(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    close: async () => {
      if (!openServers.has(server)) return;
      openServers.delete(server);
      await new Promise((resolve) => server.close(resolve));
    },
    async req(method, url, { body, headers = {}, cookie } = {}) {
      const response = await fetch(`${base}${url}`, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return { status: response.status, body: json, text, headers: response.headers };
    },
  };
}

function sign(providerRef, status, amountPiasters, currency = 'EGP', timestamp = Date.now()) {
  return crypto
    .createHmac('sha256', config.webhookSecret)
    .update(`${providerRef}.${status}.${amountPiasters}.${currency}.${timestamp}`)
    .digest('hex');
}

/** A complete, correctly signed provider callback for one payment. */
function callback(payment, status = 'paid', overrides = {}) {
  const timestamp = overrides.timestamp ?? Date.now();
  const currency = overrides.currency ?? (payment.currency || 'EGP');
  const amountPiasters = overrides.amountPiasters ?? payment.amountPiasters;
  return {
    body: { providerRef: payment.providerRef, status, amountPiasters, currency, timestamp, reason: overrides.reason || null },
    headers: { 'x-demo-signature': sign(payment.providerRef, status, amountPiasters, currency, timestamp) },
  };
}

/** A future clinic-local date on a normal clinic day (Saturday to Thursday). */
function openDate(db, daysAhead = 3) {
  let date = time.addDays(time.todayStr(), daysAhead);
  for (let i = 0; i < 10; i += 1) {
    const weekday = time.weekdayOfDateStr(date);
    const row = db.prepare('SELECT * FROM clinic_hours WHERE weekday = ?').get(weekday);
    if (row && !row.is_closed && weekday !== 5) return date;
    date = time.addDays(date, 1);
  }
  throw new Error('no open day');
}

/** The next Friday, which is the clinic's short day. */
function nextFriday(db, daysAhead = 1) {
  let date = time.addDays(time.todayStr(), daysAhead);
  for (let i = 0; i < 8; i += 1) {
    if (time.weekdayOfDateStr(date) === 5) return date;
    date = time.addDays(date, 1);
  }
  throw new Error('no friday');
}

module.exports = { freshDb, startServer, sign, callback, openDate, nextFriday, config, time, dir };

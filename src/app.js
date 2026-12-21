'use strict';
const express = require('express');
const path = require('node:path');
const config = require('./config');
const { AppError } = require('./http/errors');
const { requestLogger } = require('./http/logger');
const { attachStaff } = require('./auth/middleware');
const { staffAuthRoutes } = require('./routes/staff-auth');
const { publicRoutes } = require('./routes/public');
const { bookingRoutes } = require('./routes/bookings');
const { manageRoutes } = require('./routes/manage');
const { paymentRoutes } = require('./routes/payments');
const { staffRoutes } = require('./routes/staff');

function createApp({ db, conf = config } = {}) {
  if (!db) throw new Error('createApp needs a database');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use(requestLogger);
  // Webhooks are verified against the raw body, so they bypass the JSON parser.
  app.use('/api/payments/:provider/callback', express.raw({ type: '*/*', limit: '64kb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(attachStaff(db));

  app.get('/health', (req, res) => {
    const clinic = db.prepare('SELECT name_ar FROM clinic WHERE id = 1').get();
    res.json({ ok: true, clinic: clinic ? clinic.name_ar : null, time: new Date().toISOString(), timezone: conf.timezone });
  });

  // The clinic's public site, served from the same origin as the API so the booking
  // page calls it without CORS and the demo is one command. public/ is generated from
  // site/ by `npm run site:build`; never edit it by hand.
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: 0 }));

  app.use(publicRoutes(db));
  app.use(bookingRoutes(db));
  app.use(manageRoutes(db));
  app.use(paymentRoutes(db));
  app.use(staffAuthRoutes(db));
  app.use(staffRoutes(db));

  app.use((req, res, next) => next(new AppError('NOT_FOUND')));

  // One error envelope for JSON, one readable page for the browser.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    // A lock conflict that survived the retries inside the write path is contention, not
    // a server fault: answer with the retryable conflict the contract already has rather
    // than a 500 the caller cannot act on.
    if (err && typeof err.code === 'string' && err.code.startsWith('SQLITE_BUSY')) {
      err = new AppError('CONFLICT', { messageAr: 'الموقع مشغول بلحظة. جرّب تاني.' });
    }
    // A body the parser could not read is the caller's mistake, not ours.
    if (err && err.type === 'entity.parse.failed') err = new AppError('BAD_JSON');
    if (err && err.type === 'entity.too.large') err = new AppError('PAYLOAD_TOO_LARGE');
    // The database cannot be written (read-only file, full disk, failing IO): say so with
    // a retryable 503 instead of an opaque INTERNAL.
    if (err && typeof err.code === 'string' && /^SQLITE_(READONLY|FULL|IOERR|CANTOPEN|PERM)/.test(err.code)) {
      err = new AppError('UNAVAILABLE');
    }
    const error = err instanceof AppError ? err : new AppError('INTERNAL');
    if (!(err instanceof AppError)) {
      process.stderr.write(`unhandled: ${err && err.stack ? err.stack.split('\n')[0] : err}\n`);
    }
    const wantsHtml = req.accepts(['html', 'json']) === 'html' && !req.path.startsWith('/api/');
    if (wantsHtml) {
      return res
        .status(error.status)
        .type('html')
        .send(
          `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${error.code}</title></head>` +
            `<body style="font-family:system-ui;padding:40px;text-align:center">` +
            `<h1>${error.message}</h1><p style="color:#666">${error.code}</p>` +
            `<p><a href="/">رجوع</a></p></body></html>`,
        );
    }
    return res.status(error.status).json(error.toBody());
  });

  return app;
}

module.exports = { createApp };

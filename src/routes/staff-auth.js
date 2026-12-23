'use strict';
const express = require('express');
const { unauthorized } = require('../http/errors');
const { createLimiter } = require('../http/ratelimit');
const { verifyPassword, hashPassword, needsRehash } = require('../auth/passwords');
const {
  createSession,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  tokenFromRequest,
} = require('../auth/sessions');
const { requireStaff } = require('../auth/middleware');
const { audit } = require('../audit');
const { loginPage } = require('../views/login');

function staffAuthRoutes(db) {
  const router = express.Router();
  const loginLimiter = createLimiter({ name: 'staff-login', windowMs: 60_000, max: 8 });

  const loginFailures = new Map();
function attempt(email, password) {
  const now = Date.now();
  const rec = loginFailures.get(email);
  if (rec && rec.lockedUntil > now) { const e = new Error('Account temporarily locked. Try again later.'); e.status = 429; e.code = 'account_locked'; throw e; }
    const row = db.prepare('SELECT * FROM staff WHERE lower(email) = ? AND is_active = 1').get(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
      audit(db, { actorType: 'staff', actorId: email, action: 'staff.login_failed', entity: 'staff' });
      const fails = (loginFailures.get(email)?.count || 0) + 1;
      loginFailures.set(email, { count: fails, lockedUntil: fails >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
      return null;
    }
    // The hash carries its own cost, so a password made under the old scrypt settings
    // still verifies. Now that the password has proved itself, rewrite it at today's cost;
    // this is the whole migration, and it can never lock anyone out.
    if (needsRehash(row.password_hash)) {
      db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(hashPassword(password), row.id);
      audit(db, { actorType: 'staff', actorId: row.id, action: 'staff.password_rehashed', entity: 'staff', entityId: row.id });
    }
    loginFailures.delete(email);
    const session = createSession(db, row.id);
    audit(db, { actorType: 'staff', actorId: row.id, action: 'staff.login', entity: 'staff', entityId: row.id });
    return { row, session };
  }

  // JSON API sign-in (used by the front end and the tests).
  router.post('/api/staff/login', loginLimiter, (req, res, next) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');
      const result = attempt(email, password);
      if (!result) throw unauthorized('الإيميل أو الباسورد غلط.');
      setSessionCookie(res, result.session.token, result.session.expiresAt);
      res.json({
        staff: {
          id: result.row.id,
          email: result.row.email,
          nameAr: result.row.name_ar,
          role: result.row.role,
          doctorId: result.row.doctor_id,
        },
        csrfToken: result.session.csrfToken,
        expiresAt: new Date(result.session.expiresAt).toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/staff/logout', requireStaff, (req, res) => {
    destroySession(db, tokenFromRequest(req));
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/api/staff/me', requireStaff, (req, res) => {
    res.json({ staff: req.staff, csrfToken: req.staffSession.csrfToken });
  });

  // Browser form sign-in for the server-rendered staff pages.
  router.get('/staff/login', (req, res) => {
    if (req.staff) return res.redirect('/staff/agenda');
    return res.type('html').send(loginPage());
  });

  router.post('/staff/login', loginLimiter, (req, res, next) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');
      const result = attempt(email, password);
      if (!result) {
        return res.status(401).type('html').send(loginPage({ error: 'الإيميل أو الباسورد غلط.' }));
      }
      setSessionCookie(res, result.session.token, result.session.expiresAt);
      return res.redirect('/staff/agenda');
    } catch (err) {
      return next(err);
    }
  });

  router.get('/staff/logout', (req, res) => {
    destroySession(db, tokenFromRequest(req));
    clearSessionCookie(res);
    res.redirect('/staff/login');
  });

  return router;
}

module.exports = { staffAuthRoutes };

'use strict';
const { unauthorized, forbidden } = require('../http/errors');
const { findSession, tokenFromRequest } = require('./sessions');

/** Load the staff session from the cookie onto the request. */
function attachStaff(db) {
  return (req, res, next) => {
    const found = findSession(db, tokenFromRequest(req));
    if (found) {
      req.staff = found.staff;
      req.staffSession = found.session;
    }
    next();
  };
}

function requireStaff(req, res, next) {
  if (!req.staff) return next(unauthorized());
  return next();
}

/** CSRF: every mutating staff request must echo the session's CSRF token. */
function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.staffSession) return next(unauthorized());
  const sent = req.get('x-csrf-token') || (req.body && req.body.csrf);
  if (!sent || sent !== req.staffSession.csrfToken) {
    return next(forbidden('رمز الحماية مش مظبوط. حدّث الصفحة وجرّب تاني.'));
  }
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.staff) return next(unauthorized());
    if (!roles.includes(req.staff.role)) return next(forbidden());
    return next();
  };
}

module.exports = { attachStaff, requireStaff, requireCsrf, requireRole };

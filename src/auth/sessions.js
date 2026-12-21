'use strict';
const crypto = require('node:crypto');
const config = require('../config');

const COOKIE = 'sinan_staff';
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function createSession(db, staffId, now = Date.now()) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = now + config.sessionTtlHours * 60 * 60 * 1000;
  db.prepare(
    `INSERT INTO staff_sessions (staff_id, token_hash, csrf_token, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(staffId, sha256(token), csrfToken, now, expiresAt, now);
  return { token, csrfToken, expiresAt };
}

function findSession(db, token, now = Date.now()) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.*, st.email, st.name_ar, st.role, st.doctor_id, st.is_active
         FROM staff_sessions s JOIN staff st ON st.id = s.staff_id
        WHERE s.token_hash = ?`,
    )
    .get(sha256(token));
  if (!row) return null;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM staff_sessions WHERE id = ?').run(row.id);
    return null;
  }
  if (!row.is_active) return null;
  db.prepare('UPDATE staff_sessions SET last_seen_at = ? WHERE id = ?').run(now, row.id);
  return {
    session: { id: row.id, csrfToken: row.csrf_token, expiresAt: row.expires_at },
    staff: {
      id: row.staff_id,
      email: row.email,
      nameAr: row.name_ar,
      role: row.role,
      doctorId: row.doctor_id,
    },
  };
}

function destroySession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM staff_sessions WHERE token_hash = ?').run(sha256(token));
}

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (key) out[key] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token, expiresAt) {
  const parts = [
    `${COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${new Date(expiresAt).toUTCString()}`,
  ];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function tokenFromRequest(req) {
  return parseCookies(req.headers.cookie)[COOKIE] || null;
}

module.exports = {
  COOKIE,
  sha256,
  createSession,
  findSession,
  destroySession,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  tokenFromRequest,
};

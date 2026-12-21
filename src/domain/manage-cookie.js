'use strict';
const config = require('../config');
const { parseCookies, sha256 } = require('../auth/sessions');

const COOKIE = 'sinan_manage';

/**
 * The patient's manage session. This cookie is the only thing that lets a browser read or
 * change a booking, so it gets the same flags as the staff session cookie: the staff path
 * honoured COOKIE_SECURE and this one did not, which left a patient token able to travel
 * in clear text over http:// on a host that is served over https.
 */
function attributes(expiry) {
  const parts = [`Path=/`, 'HttpOnly', 'SameSite=Lax', expiry];
  if (config.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

function setManageCookie(res, token, expiresAt) {
  res.append(
    'Set-Cookie',
    `${COOKIE}=${token}; ${attributes(`Expires=${new Date(expiresAt).toUTCString()}`)}`,
  );
}

function clearManageCookie(res) {
  res.append('Set-Cookie', `${COOKIE}=; ${attributes('Max-Age=0')}`);
}

function manageTokenFromRequest(req) {
  return parseCookies(req.headers.cookie)[COOKIE] || null;
}

/** Double-submit check for the patient forms: the token never appears in the page. */
function csrfFor(token) {
  return sha256(String(token)).slice(0, 16);
}

module.exports = { COOKIE, setManageCookie, clearManageCookie, manageTokenFromRequest, csrfFor };

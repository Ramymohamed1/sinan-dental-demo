'use strict';
const { parseCookies, sha256 } = require('../auth/sessions');

const COOKIE = 'sinan_manage';

function setManageCookie(res, token, expiresAt) {
  res.append(
    'Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expiresAt).toUTCString()}`,
  );
}

function clearManageCookie(res) {
  res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function manageTokenFromRequest(req) {
  return parseCookies(req.headers.cookie)[COOKIE] || null;
}

/** Double-submit check for the patient forms: the token never appears in the page. */
function csrfFor(token) {
  return sha256(String(token)).slice(0, 16);
}

module.exports = { COOKIE, setManageCookie, clearManageCookie, manageTokenFromRequest, csrfFor };

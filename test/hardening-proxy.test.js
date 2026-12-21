'use strict';
/**
 * Fix 4: X-Forwarded-For is honoured only when the request comes from a configured
 * trusted proxy, and ignored otherwise.
 *
 * The limiter (12 manage sessions a minute) is the visible consequence: one bucket per
 * client address. These tests drive it with different headers and count the 429s.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { freshDb, startServer, runNode, config } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const CONFIG = JSON.stringify(path.join(ROOT, 'src', 'config'));

function conf(trustProxy) {
  return { ...config, trustProxy };
}

async function attempt(server, forwardedFor) {
  const headers = forwardedFor === null ? {} : { 'x-forwarded-for': forwardedFor };
  const response = await server.req('POST', '/api/manage/session', {
    body: { code: 'SN-ZZZZZZZZ', phone: '01012345678' },
    headers,
  });
  return response.status;
}

test('TRUST_PROXY=true is refused: it trusts a header from every peer', async () => {
  const result = await runNode(`require(${CONFIG});`, { env: { TRUST_PROXY: 'true' } });
  assert.notEqual(result.code, 0, 'the app started while trusting every peer');
  assert.match(result.stderr, /TRUST_PROXY/);
  assert.match(result.stderr, /X-Forwarded-For/);
});

test('a TRUST_PROXY entry that is not an address is refused at startup', async () => {
  const result = await runNode(`require(${CONFIG});`, { env: { TRUST_PROXY: '10.0.0.0/8, the-proxy' } });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /TRUST_PROXY/);
  assert.match(result.stderr, /the-proxy/);
});

test('with no proxy configured, X-Forwarded-For is ignored: one bucket per socket', async () => {
  const { db } = freshDb();
  const server = await startServer(db, conf(false));
  const statuses = [];
  for (let i = 0; i < 13; i += 1) statuses.push(await attempt(server, `203.0.113.${i + 1}`));
  assert.equal(statuses.slice(0, 12).includes(429), false, statuses.join(','));
  assert.equal(statuses[12], 429, 'thirteen distinct header values shared one bucket');
  await server.close();
});

test('behind a trusted proxy, different forwarded clients get different buckets', async () => {
  const { db } = freshDb();
  const server = await startServer(db, conf('loopback'));
  const statuses = [];
  for (let i = 0; i < 13; i += 1) statuses.push(await attempt(server, `203.0.113.${i + 1}`));
  assert.equal(statuses.includes(429), false, `patients behind one proxy shared a bucket: ${statuses.join(',')}`);
  await server.close();
});

test('behind a trusted proxy, one forwarded client still has one bucket', async () => {
  const { db } = freshDb();
  const server = await startServer(db, conf('loopback'));
  const statuses = [];
  for (let i = 0; i < 13; i += 1) statuses.push(await attempt(server, '203.0.113.7'));
  assert.equal(statuses[12], 429, 'the same forwarded client escaped the limit');
  await server.close();
});

test('a client-supplied left-most entry cannot mint a bucket behind a trusted proxy', async () => {
  const { db } = freshDb();
  const server = await startServer(db, conf('loopback'));
  // The proxy appends the real address on the right; the left-hand entry is the client's
  // own claim and must not be what the limiter counts.
  for (let i = 0; i < 12; i += 1) await attempt(server, `1.1.1.${i + 1}, 203.0.113.5`);
  const last = await attempt(server, '2.2.2.2, 203.0.113.5');
  assert.equal(last, 429, 'a spoofed left-most entry opened a new bucket');
  await server.close();
});

test('a proxy that is not the configured one is not trusted', async () => {
  const { db } = freshDb();
  // The test connects from 127.0.0.1; only 10.0.0.0/8 is trusted, so the header is noise.
  const server = await startServer(db, conf('10.0.0.0/8'));
  const statuses = [];
  for (let i = 0; i < 13; i += 1) statuses.push(await attempt(server, `203.0.113.${i + 1}`));
  assert.equal(statuses[12], 429, 'an untrusted peer was allowed to set its own address');
  await server.close();
});

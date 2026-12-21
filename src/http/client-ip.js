'use strict';
/**
 * Who is the caller?
 *
 * X-Forwarded-For is a claim written by whoever sent the request. Behind a proxy it is
 * the only way to see the patient's real address; with no proxy in front it is simply a
 * header the patient chose. So the header is read only when the *direct peer* is a proxy
 * we were told to trust, and never otherwise.
 *
 * Express implements that rule once `trust proxy` is set to a list of trusted addresses
 * (it walks the forwarded chain right to left and stops at the first address that is not
 * one of ours). What this module adds is the part Express does not do: it refuses the
 * value that turns the rule off (`true`, `*`), rejects junk so a typo cannot silently
 * widen the trust, and normalises the resulting address so one client cannot hold two
 * buckets.
 *
 * The rule in one sentence: X-Forwarded-For is honoured only when the request arrives
 * from a configured trusted proxy, and ignored when it does not.
 */
const net = require('node:net');

const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isAddressOrSubnet(entry) {
  const [address, prefix, extra] = String(entry).split('/');
  if (extra !== undefined) return false;
  const version = net.isIP(address);
  if (!version) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits >= 0 && bits <= (version === 4 ? 32 : 128);
}

/**
 * Turn TRUST_PROXY into a value Express can use: `false` (no proxy) or a comma-separated
 * list of addresses, CIDRs and named ranges. Anything that would trust the whole
 * internet is refused here, at startup, instead of quietly at request time.
 */
function normalizeTrustProxy(raw) {
  if (raw === undefined || raw === null) return false;
  const value = String(raw).trim();
  if (value === '' || /^(false|off|no|0)$/i.test(value)) return false;
  if (/^(true|yes|on|1|\*|all)$/i.test(value)) {
    throw new Error(
      'TRUST_PROXY=' + value + ' trusts X-Forwarded-For from every peer, so any caller can ' +
        'choose its own rate-limit bucket and its own per-address hold allowance. List the ' +
        'proxies instead: TRUST_PROXY=loopback, or the proxy subnet such as TRUST_PROXY=10.0.0.0/8.',
    );
  }
  const entries = value.split(',').map((part) => part.trim()).filter(Boolean);
  if (!entries.length) return false;
  for (const entry of entries) {
    if (NAMED_RANGES.has(entry.toLowerCase())) continue;
    if (!isAddressOrSubnet(entry)) {
      throw new Error(
        `TRUST_PROXY has an entry that is not an address, a CIDR subnet or one of ` +
          `${[...NAMED_RANGES].join(', ')}: ${entry}`,
      );
    }
  }
  return entries.join(',');
}

/**
 * The rate-limit bucket key. `req.ip` is Express's answer after the trust rule above, so
 * this only tidies it: an IPv4 client that reaches us over IPv6 keeps one bucket, and a
 * request with no address at all still gets a stable key.
 */
function clientKey(req) {
  const address = (req && (req.ip || (req.socket && req.socket.remoteAddress))) || '';
  return String(address).replace(/^::ffff:/i, '') || 'unknown';
}

module.exports = { normalizeTrustProxy, clientKey, isAddressOrSubnet };

'use strict';
/**
 * Configuration is read once from the environment. Defaults are safe for a local
 * demo; nothing secret has a default value in code.
 *
 * `.env` is loaded first, here, so every entry point (the server, the migrator, the seed,
 * the scripts and the tests) sees the same file. A variable already present in the real
 * environment wins over the file.
 */
const path = require('node:path');
const crypto = require('node:crypto');
const envFile = require('./env');
const { normalizeTrustProxy } = require('./http/client-ip');
const { configProblems } = require('./production');

function int(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}
function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
}

const repoRoot = path.join(__dirname, '..');
const env = process.env;

const webhookSecret = env.PAYMENT_WEBHOOK_SECRET || '';
const generatedSecret = webhookSecret.length < 16;

const config = {
  env: env.NODE_ENV || 'development',
  isProd: (env.NODE_ENV || 'development') === 'production',
  repoRoot,
  envFile: envFile.loaded ? envFile.file : null,
  port: int(env.PORT, 3000),
  publicBaseUrl: (env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  publicBaseUrlRaw: env.PUBLIC_BASE_URL || '',
  dbFile: path.resolve(repoRoot, env.DB_FILE || 'data/clinic.db'),
  timezone: env.CLINIC_TIMEZONE || 'Africa/Cairo',
  slotStepMinutes: int(env.SLOT_STEP_MINUTES, 30),
  horizonDays: int(env.BOOKING_HORIZON_DAYS, 14),
  minLeadMinutes: int(env.BOOKING_MIN_LEAD_MINUTES, 60),
  sessionTtlHours: int(env.SESSION_TTL_HOURS, 12),
  cookieSecure: bool(env.COOKIE_SECURE, false),
  // Express "trust proxy" setting. Default off: a header a client can set is not an
  // identity. Set TRUST_PROXY=loopback (or your proxy's subnet) only behind a real proxy;
  // `true` is refused because it trusts every peer. See src/http/client-ip.js.
  trustProxy: normalizeTrustProxy(env.TRUST_PROXY),
  holdMinutes: int(env.DEPOSIT_HOLD_MINUTES, 30),
  cancelWindowHours: int(env.CANCELLATION_WINDOW_HOURS, 24),
  rescheduleMinLeadMinutes: int(env.RESCHEDULE_MIN_LEAD_MINUTES, 120),
  depositMode: env.DEPOSIT_MODE === 'fixed' ? 'fixed' : 'percent',
  depositPercent: int(env.DEPOSIT_PERCENT, 20),
  depositFixedPiasters: int(env.DEPOSIT_FIXED_PIASTERS, 20000),
  depositMinPiasters: int(env.DEPOSIT_MIN_PIASTERS, 5000),
  providers: String(env.PAYMENT_PROVIDERS === undefined ? 'instapay,vodafone_cash,card' : env.PAYMENT_PROVIDERS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  webhookSecretRaw: webhookSecret,
  webhookSecret: generatedSecret ? crypto.randomBytes(32).toString('hex') : webhookSecret,
  webhookSecretGenerated: generatedSecret,
  releaseSweepSeconds: int(env.RELEASE_SWEEP_SECONDS, 60),
  maxActiveHoldsPerPhone: int(env.MAX_ACTIVE_HOLDS_PER_PHONE, 2),
  maxActiveHoldsPerIp: int(env.MAX_ACTIVE_HOLDS_PER_IP, 5),
  webhookToleranceSeconds: int(env.WEBHOOK_TOLERANCE_SECONDS, 300),
  reconcileAfterMinutes: int(env.RECONCILE_AFTER_MINUTES, 10),
  reconcileSweepSeconds: int(env.RECONCILE_SWEEP_SECONDS, 120),
  seedDemo: bool(env.SEED_DEMO, true),
  demoStaffPassword: env.DEMO_STAFF_PASSWORD || null,
};

// Collected, not thrown: the boot path prints them as a list and exits non-zero, so an
// operator sees every problem at once instead of one stack trace per restart.
config.productionProblems = configProblems(config);

module.exports = config;

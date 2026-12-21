'use strict';
/**
 * Configuration is read once from the environment. Defaults are safe for a local
 * demo; nothing secret has a default value in code.
 */
const path = require('node:path');
const crypto = require('node:crypto');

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
  port: int(env.PORT, 3000),
  publicBaseUrl: (env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  dbFile: path.resolve(repoRoot, env.DB_FILE || 'data/clinic.db'),
  timezone: env.CLINIC_TIMEZONE || 'Africa/Cairo',
  slotStepMinutes: int(env.SLOT_STEP_MINUTES, 30),
  horizonDays: int(env.BOOKING_HORIZON_DAYS, 14),
  minLeadMinutes: int(env.BOOKING_MIN_LEAD_MINUTES, 60),
  sessionTtlHours: int(env.SESSION_TTL_HOURS, 12),
  cookieSecure: bool(env.COOKIE_SECURE, false),
  // Express "trust proxy" setting. Default off: a header a client can set is not an
  // identity. Set TRUST_PROXY=loopback (or a subnet list) only behind a real proxy.
  trustProxy: (() => {
    const v = env.TRUST_PROXY;
    if (v === undefined || v === '' || v === 'false') return false;
    if (v === 'true') return true;
    return v;
  })(),
  holdMinutes: int(env.DEPOSIT_HOLD_MINUTES, 30),
  cancelWindowHours: int(env.CANCELLATION_WINDOW_HOURS, 24),
  rescheduleMinLeadMinutes: int(env.RESCHEDULE_MIN_LEAD_MINUTES, 120),
  depositMode: env.DEPOSIT_MODE === 'fixed' ? 'fixed' : 'percent',
  depositPercent: int(env.DEPOSIT_PERCENT, 20),
  depositFixedPiasters: int(env.DEPOSIT_FIXED_PIASTERS, 20000),
  depositMinPiasters: int(env.DEPOSIT_MIN_PIASTERS, 5000),
  providers: String(env.PAYMENT_PROVIDERS || 'instapay,vodafone_cash,card')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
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

if (config.isProd && generatedSecret) {
  throw new Error('PAYMENT_WEBHOOK_SECRET must be set in production');
}

module.exports = config;

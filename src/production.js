'use strict';
/**
 * The production guard.
 *
 * This repository is a demo: a fixed verification code, three sandbox payment providers
 * and a seed of fictional patients. Those are fine on a laptop and unacceptable in front
 * of real patients, so with NODE_ENV=production they are not merely documented as off -
 * the process refuses to start, names the offending setting, and exits non-zero.
 *
 * The guard runs twice: once over configuration (before the database is opened) and once
 * over the effective settings (after migrations, before the server listens).
 */

// The three sandbox providers in src/payments/providers/. Kept as a literal here so this
// module stays free of the config -> production -> payments -> config require cycle; the
// test suite asserts it matches the providers that declare isDemo.
const DEMO_PROVIDERS = new Set(['instapay', 'vodafone_cash', 'card']);

// The fixed verification code the demo ships with.
const DEMO_VERIFY_CODE = '1234';

// Values that are obviously the placeholder from .env.example, or a fill-in-the-blank.
const PLACEHOLDER = /(change[-_ ]?me|replace[-_ ]?me|your[-_ ]?(secret|token|key)|placeholder|example|dummy|sample|todo|fixme|secret[-_ ]?here|test[-_ ]?secret|demo[-_ ]?secret)/i;

class ProductionRefusal extends Error {
  constructor(problems) {
    super(`refusing to start in production: ${problems.length} problem(s)`);
    this.name = 'ProductionRefusal';
    this.problems = problems;
  }
}

function isPlaceholder(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return true;
  if (PLACEHOLDER.test(text)) return true;
  // One character repeated, or a value with fewer than 8 distinct characters, is not a
  // secret anyone generated.
  return new Set(text).size < 8;
}

function configProblems(config) {
  if (!config || !config.isProd) return [];
  const problems = [];

  // 1. The webhook secret. Without it, a random one is generated per process: every
  //    callback from a previous process fails verification, and a restart silently
  //    changes the key that decides whether a payment is real.
  const secret = config.webhookSecretRaw || '';
  if (!secret) {
    problems.push(
      'PAYMENT_WEBHOOK_SECRET is not set. It is the HMAC key that decides whether a provider callback is genuine; ' +
        'with it unset the app would generate a new key at every boot and reject the previous process\u2019s callbacks. ' +
        'Generate one: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
  } else if (secret.length < 32) {
    problems.push(`PAYMENT_WEBHOOK_SECRET is ${secret.length} characters. Use at least 32 random characters; a short key is guessable and signs real money.`);
  } else if (isPlaceholder(secret)) {
    problems.push('PAYMENT_WEBHOOK_SECRET is still a placeholder value from .env.example. Replace it with 32+ random characters before serving anyone.');
  }

  // 2. The public base URL. Payment links and the provider redirect are built from it, so
  //    a default of localhost in production sends patients to a dead host over plain HTTP.
  const base = config.publicBaseUrlRaw || '';
  if (!base) {
    problems.push('PUBLIC_BASE_URL must be set in production, and must be an https:// address: the deposit redirect and every absolute link are built from it.');
  } else if (!/^https:\/\//i.test(base)) {
    problems.push(`PUBLIC_BASE_URL is ${base}; it must be an https:// address in production, because the deposit page is reached from a payment redirect.`);
  } else if (/(^https:\/\/(localhost|127\.0\.0\.1|\[::1\])|\.local)(:|\/|$)/i.test(base)) {
    problems.push(`PUBLIC_BASE_URL is ${base}; that is a local address, not the clinic's public host.`);
  }

  // 3. The staff session cookie. Over HTTPS without Secure, the cookie can travel in clear
  //    text on any plain-http request to the same host.
  if (config.cookieSecure !== true) {
    problems.push('COOKIE_SECURE must be true in production: the staff session cookie must never travel over plain HTTP.');
  }

  // 4. The demo payment providers. They accept a locally signed callback and move no
  //    money, so in production they would confirm bookings for free.
  const demo = (config.providers || []).filter((name) => DEMO_PROVIDERS.has(name));
  if (demo.length) {
    problems.push(
      `PAYMENT_PROVIDERS enables the demo provider(s) ${demo.join(', ')}. They are sandbox implementations that confirm a payment from a ` +
        'locally signed callback. Set PAYMENT_PROVIDERS to a real provider, or empty until one is wired.',
    );
  }

  // 5. The demo seed. It writes fictional patients and a known staff account into whatever
  //    database it finds, and prints a password.
  if (config.seedDemo) {
    problems.push('SEED_DEMO is true. The seed writes fictional patients, fictional bookings and a demo staff account; set SEED_DEMO=false in production.');
  }

  return problems;
}

/**
 * The fixed verification code lives in the database (settings.demo_verify_code) with the
 * demo value as its default, so a production database that never set it is in demo mode
 * without saying so.
 */
function settingsProblems(settings) {
  const code = String((settings && settings.demoVerifyCode) == null ? '' : settings.demoVerifyCode);
  if (!code) {
    return ['settings.demo_verify_code is empty: the patient verification step would accept an empty code.'];
  }
  if (code === DEMO_VERIFY_CODE) {
    return [
      'the fixed demo verification code 1234 is in force (settings.demo_verify_code). Anyone who knows a booking code and phone can open it. ' +
        'Set settings.demo_verify_code to the clinic\u2019s own code before serving patients.',
    ];
  }
  if (!/^\d{6,}$/.test(code)) {
    return [
      `settings.demo_verify_code is ${code.length} characters. In production it must be at least 6 digits, so a fixed code cannot be guessed in a few tries.`,
    ];
  }
  return [];
}

function assertStartup({ config, settings }) {
  if (!config || !config.isProd) return;
  const problems = [...(config.productionProblems || configProblems(config)), ...settingsProblems(settings)];
  if (problems.length) throw new ProductionRefusal(problems);
}

module.exports = { ProductionRefusal, configProblems, settingsProblems, assertStartup, isPlaceholder, DEMO_PROVIDERS, DEMO_VERIFY_CODE };

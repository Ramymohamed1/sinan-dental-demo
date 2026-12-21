'use strict';
const config = require('../config');

/**
 * Effective settings = code defaults overridden by the settings table. The table is
 * what a clinic edits; nothing here is hard-coded into a view.
 */
function defaults() {
  return {
    clinic_name_ar: 'سنان',
    clinic_tagline_ar: 'عيادة أسنان · المنصورة',
    clinic_phone: '050 000 0000',
    deposit_mode: config.depositMode,
    deposit_percent: String(config.depositPercent),
    deposit_fixed_piasters: String(config.depositFixedPiasters),
    deposit_min_piasters: String(config.depositMinPiasters),
    hold_minutes: String(config.holdMinutes),
    cancel_window_hours: String(config.cancelWindowHours),
    policy_text_ar:
      'الإيداع بيترجع كامل لو ألغيت قبل الميعاد بأكتر من 24 ساعة.\n' +
      'الإلغاء في آخر 24 ساعة أو عدم الحضور بيتحسب الإيداع.',
    demo_verify_code: '1234',
  };
}

function readAll(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...defaults() };
  for (const row of rows) out[row.key] = row.value;
  return out;
}

function getSettings(db) {
  const raw = readAll(db);
  return {
    raw,
    clinicNameAr: raw.clinic_name_ar,
    clinicTaglineAr: raw.clinic_tagline_ar,
    clinicPhone: raw.clinic_phone,
    depositMode: raw.deposit_mode === 'fixed' ? 'fixed' : 'percent',
    depositPercent: Number.parseInt(raw.deposit_percent, 10),
    depositFixedPiasters: Number.parseInt(raw.deposit_fixed_piasters, 10),
    depositMinPiasters: Number.parseInt(raw.deposit_min_piasters, 10),
    holdMinutes: Number.parseInt(raw.hold_minutes, 10),
    cancelWindowHours: Number.parseInt(raw.cancel_window_hours, 10),
    policyTextAr: raw.policy_text_ar,
    policyLines: String(raw.policy_text_ar).split('\n').filter(Boolean).slice(0, 2),
    demoVerifyCode: raw.demo_verify_code,
  };
}

function setSettings(db, patch, staffId = null) {
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  );
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(patch)) stmt.run(key, String(value), now, staffId);
  });
  tx();
}

module.exports = { defaults, getSettings, setSettings, readAll };

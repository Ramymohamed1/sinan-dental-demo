'use strict';
const config = require('../config');
const { getSettings } = require('../db/settings');
const { computeDepositPiasters } = require('./money');

const PAYMENT_METHODS = [
  { id: 'instapay', labelAr: 'إنستاباي', provider: 'instapay', noteAr: 'تحويل فوري على رقم الموبايل' },
  { id: 'vodafone_cash', labelAr: 'فودافون كاش', provider: 'vodafone_cash', noteAr: 'محفظة موبايل' },
  { id: 'card', labelAr: 'كارت بنكي (تجريبي)', provider: 'card', noteAr: 'صفحة دفع تجريبية، مفيش بيانات كارت' },
];

function listBranches(db) {
  const branches = db.prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY is_primary DESC, id').all();
  const hoursStmt = db.prepare('SELECT * FROM branch_hours WHERE branch_id = ? ORDER BY weekday');
  return branches.map((b) => ({
    id: b.id,
    slug: b.slug,
    nameAr: b.name_ar,
    addressAr: b.address_ar,
    landmarkAr: b.landmark_ar,
    floorNoteAr: b.floor_note_ar,
    phone: b.phone,
    isPrimary: !!b.is_primary,
    lastAppointment: b.last_appointment_local,
    hours: hoursStmt.all(b.id).map((h) => ({
      weekday: h.weekday,
      isClosed: !!h.is_closed,
      opens: h.opens_local,
      closes: h.closes_local,
    })),
  }));
}

function listServices(db, settings) {
  const rows = db.prepare('SELECT * FROM services WHERE is_active = 1 ORDER BY sort, id').all();
  return rows.map((s) => ({
    id: s.id,
    slug: s.slug,
    titleAr: s.title_ar,
    noteAr: s.note_ar,
    durationMinutes: s.duration_minutes,
    pricePiasters: s.price_piasters,
    depositPiasters: computeDepositPiasters({
      pricePiasters: s.price_piasters,
      service: s,
      settings,
    }),
  }));
}

function listDoctors(db) {
  const rows = db.prepare('SELECT * FROM doctors WHERE is_active = 1 ORDER BY sort, id').all();
  const branches = db.prepare('SELECT branch_id FROM doctor_branches WHERE doctor_id = ?');
  return rows.map((d) => ({
    id: d.id,
    slug: d.slug,
    nameAr: d.name_ar,
    specialtyAr: d.specialty_ar,
    noteAr: d.note_ar,
    yearsExperience: d.years_experience,
    branchIds: branches.all(d.id).map((r) => r.branch_id),
  }));
}

function listTreatments(db) {
  const rows = db.prepare('SELECT * FROM treatments WHERE is_active = 1 ORDER BY sort, id').all();
  const prices = db.prepare('SELECT * FROM treatment_prices WHERE treatment_id = ? ORDER BY sort, id');
  return rows.map((t) => ({
    id: t.id,
    slug: t.slug,
    categoryAr: t.category_ar,
    titleAr: t.title_ar,
    summaryAr: t.summary_ar,
    forWhomAr: t.for_whom_ar,
    priceFromPiasters: t.price_from_piasters,
    priceUnitAr: t.price_unit_ar,
    timeTextAr: t.time_text_ar,
    branchNoteAr: t.branch_note_ar,
    includes: JSON.parse(t.includes_json || '[]'),
    prices: prices.all(t.id).map((p) => ({
      nameAr: p.name_ar,
      noteAr: p.note_ar,
      pricePiasters: p.price_piasters,
    })),
  }));
}

function getCatalog(db) {
  const settings = getSettings(db);
  return {
    clinic: {
      nameAr: settings.clinicNameAr,
      taglineAr: settings.clinicTaglineAr,
      phone: settings.clinicPhone,
      timezone: config.timezone,
    },
    policy: { textAr: settings.policyTextAr, lines: settings.policyLines },
    depositSettings: {
      mode: settings.depositMode,
      percent: settings.depositPercent,
      fixedPiasters: settings.depositFixedPiasters,
      minPiasters: settings.depositMinPiasters,
      holdMinutes: settings.holdMinutes,
      cancelWindowHours: settings.cancelWindowHours,
    },
    paymentMethods: PAYMENT_METHODS,
    branches: listBranches(db),
    services: listServices(db, settings),
    doctors: listDoctors(db),
    treatments: listTreatments(db),
    slotStepMinutes: config.slotStepMinutes,
    bookingHorizonDays: config.horizonDays,
    minLeadMinutes: config.minLeadMinutes,
  };
}

function findService(db, key) {
  if (key == null || key === '') return null;
  const bySlug = db.prepare('SELECT * FROM services WHERE slug = ? AND is_active = 1').get(String(key));
  if (bySlug) return bySlug;
  if (/^\d+$/.test(String(key))) {
    return db.prepare('SELECT * FROM services WHERE id = ? AND is_active = 1').get(Number(key)) || null;
  }
  return null;
}

function findBranch(db, key) {
  if (key == null || key === '') return null;
  const bySlug = db.prepare('SELECT * FROM branches WHERE slug = ? AND is_active = 1').get(String(key));
  if (bySlug) return bySlug;
  if (/^\d+$/.test(String(key))) {
    return db.prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1').get(Number(key)) || null;
  }
  return null;
}

/** Doctors who can deliver a service at a branch. */
function eligibleDoctors(db, branchId, serviceId) {
  return db
    .prepare(
      `SELECT d.* FROM doctors d
         JOIN service_doctors sd ON sd.doctor_id = d.id
         JOIN doctor_branches db2 ON db2.doctor_id = d.id
        WHERE sd.service_id = ? AND db2.branch_id = ? AND d.is_active = 1
        ORDER BY d.sort, d.id`,
    )
    .all(serviceId, branchId);
}

module.exports = {
  PAYMENT_METHODS,
  getCatalog,
  listBranches,
  listServices,
  listDoctors,
  listTreatments,
  findService,
  findBranch,
  eligibleDoctors,
};

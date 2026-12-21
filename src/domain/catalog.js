'use strict';
const config = require('../config');
const { getSettings } = require('../db/settings');
const { computeDepositPiasters } = require('./money');

const PAYMENT_METHODS = [
  { id: 'instapay', labelAr: 'إنستاباي', provider: 'instapay', noteAr: 'تحويل فوري على رقم الموبايل' },
  { id: 'vodafone_cash', labelAr: 'فودافون كاش', provider: 'vodafone_cash', noteAr: 'محفظة موبايل' },
  { id: 'card', labelAr: 'كارت بنكي (تجريبي)', provider: 'card', noteAr: 'صفحة دفع تجريبية، مفيش بيانات كارت' },
];

function getClinic(db) {
  const row = db.prepare('SELECT * FROM clinic WHERE id = 1').get();
  if (!row) return null;
  const hours = db.prepare('SELECT * FROM clinic_hours ORDER BY weekday').all();
  return {
    nameAr: row.name_ar,
    taglineAr: row.tagline_ar,
    addressAr: row.address_ar,
    landmarkAr: row.landmark_ar,
    floorNoteAr: row.floor_note_ar,
    phone: row.phone,
    lastAppointment: row.last_appointment_local,
    timezone: row.timezone,
    hours: hours.map((h) => ({
      weekday: h.weekday,
      isClosed: !!h.is_closed,
      opens: h.opens_local,
      closes: h.closes_local,
    })),
  };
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
  return rows.map((d) => ({
    id: d.id,
    slug: d.slug,
    nameAr: d.name_ar,
    specialtyAr: d.specialty_ar,
    noteAr: d.note_ar,
    yearsExperience: d.years_experience,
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
    locationNoteAr: t.location_note_ar,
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
  const clinic = getClinic(db) || {};
  return {
    clinic: {
      ...clinic,
      nameAr: settings.clinicNameAr || clinic.nameAr,
      taglineAr: settings.clinicTaglineAr || clinic.taglineAr,
      phone: settings.clinicPhone || clinic.phone,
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

/** Doctors who can deliver a service. */
function eligibleDoctors(db, serviceId) {
  return db
    .prepare(
      `SELECT d.* FROM doctors d
         JOIN service_doctors sd ON sd.doctor_id = d.id
        WHERE sd.service_id = ? AND d.is_active = 1
        ORDER BY d.sort, d.id`,
    )
    .all(serviceId);
}

module.exports = {
  PAYMENT_METHODS,
  getCatalog,
  getClinic,
  listServices,
  listDoctors,
  listTreatments,
  findService,
  eligibleDoctors,
};

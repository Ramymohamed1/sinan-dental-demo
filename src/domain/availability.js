'use strict';
const config = require('../config');
const { AppError } = require('../http/errors');
const { getSettings } = require('../db/settings');
const { findService, eligibleDoctors } = require('./catalog');
const {
  DAY,
  localToUtc,
  weekdayOfDateStr,
  parseTimeToMinutes,
  minutesToTime,
  addDays,
  todayStr,
} = require('./time');

const ACTIVE_STATUSES = "('HELD','PENDING_DEPOSIT','CONFIRMED','ARRIVED','IN_CHAIR','DONE')";

/** The slot-grid cells a booking occupies. */
function cellsBetween(startsAt, endsAt, stepMinutes = config.slotStepMinutes) {
  const cells = [];
  for (let t = startsAt; t < endsAt; t += stepMinutes * 60 * 1000) cells.push(t);
  return cells;
}

/**
 * Taken cells for a day, keyed by doctor. Expired holds are ignored here even if the
 * sweeper has not run yet, so availability never shows a dead hold as busy.
 */
function takenCellsForDay(db, dayStart, dayEnd, now) {
  const rows = db
    .prepare(
      `SELECT s.doctor_id, s.cell_start
         FROM booking_slots s JOIN bookings b ON b.id = s.booking_id
        WHERE s.state IN ('held','confirmed')
          AND s.cell_start >= ? AND s.cell_start < ?
          AND b.status IN ${ACTIVE_STATUSES}
          AND (b.status NOT IN ('HELD','PENDING_DEPOSIT') OR b.hold_expires_at > ?)`,
    )
    .all(dayStart, dayEnd, now);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.doctor_id)) map.set(row.doctor_id, new Set());
    map.get(row.doctor_id).add(row.cell_start);
  }
  return map;
}

function timeOffFor(db, doctorIds, dayStart, dayEnd) {
  if (!doctorIds.length) return new Map();
  const placeholders = doctorIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT doctor_id, starts_at, ends_at FROM doctor_time_off
        WHERE doctor_id IN (${placeholders}) AND starts_at < ? AND ends_at > ?`,
    )
    .all(...doctorIds, dayEnd, dayStart);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.doctor_id)) map.set(row.doctor_id, []);
    map.get(row.doctor_id).push(row);
  }
  return map;
}

function doctorWindow(db, doctorId, weekday) {
  return db.prepare('SELECT * FROM doctor_hours WHERE doctor_id = ? AND weekday = ?').get(doctorId, weekday);
}

/** The clinic's hours for one weekday. The clinic is a single location, so these are
 * the only opening hours the grid knows about. */
function clinicHours(db, weekday) {
  return db.prepare('SELECT * FROM clinic_hours WHERE weekday = ?').get(weekday) || null;
}

function clinicRow(db) {
  return db.prepare('SELECT * FROM clinic WHERE id = 1').get() || null;
}

/**
 * Slot grid for one service and day.
 * States follow the front end: available, booked, closed.
 */
function slotsForDay(db, { service, dateStr, now = Date.now(), settings }) {
  const s = settings || getSettings(db);
  const weekday = weekdayOfDateStr(dateStr);
  const hours = clinicHours(db, weekday);
  if (!hours || hours.is_closed) {
    return { date: dateStr, weekday, isOpen: false, opens: null, closes: null, slots: [] };
  }

  const clinic = clinicRow(db);
  const doctors = eligibleDoctors(db, service.id);
  const openMin = parseTimeToMinutes(hours.opens_local);
  const closeMin = parseTimeToMinutes(hours.closes_local);
  const lastStartCap = parseTimeToMinutes((clinic && clinic.last_appointment_local) || '20:30');
  const lastStart = Math.min(closeMin - service.duration_minutes, lastStartCap);
  const step = config.slotStepMinutes;

  const dayStart = localToUtc(dateStr, '00:00');
  const dayEnd = dayStart + DAY;
  const taken = takenCellsForDay(db, dayStart, dayEnd, now);
  const off = timeOffFor(db, doctors.map((d) => d.id), dayStart, dayEnd);
  const minStart = now + config.minLeadMinutes * 60 * 1000;

  const slots = [];
  for (let minutes = openMin; minutes <= lastStart; minutes += step) {
    const startUtc = localToUtc(dateStr, minutesToTime(minutes));
    const endUtc = startUtc + service.duration_minutes * 60 * 1000;
    const cells = cellsBetween(startUtc, endUtc, step);

    let doctor = null;
    if (startUtc >= minStart) {
      doctor =
        doctors.find((candidate) => {
          const window = doctorWindow(db, candidate.id, weekday);
          if (window && window.is_closed) return false;
          if (window) {
            const doctorOpen = parseTimeToMinutes(window.opens_local);
            const doctorClose = parseTimeToMinutes(window.closes_local);
            if (minutes < doctorOpen || minutes + service.duration_minutes > doctorClose) return false;
          }
          const timeOff = off.get(candidate.id) || [];
          if (timeOff.some((entry) => entry.starts_at < endUtc && entry.ends_at > startUtc)) return false;
          const busy = taken.get(candidate.id);
          if (busy && cells.some((cell) => busy.has(cell))) return false;
          return true;
        }) || null;
    }

    slots.push({
      start: minutesToTime(minutes),
      startUtc,
      startLocal: `${dateStr}T${minutesToTime(minutes)}:00`,
      state: doctor ? 'available' : startUtc < minStart ? 'closed' : 'booked',
      doctorId: doctor ? doctor.id : null,
      doctorNameAr: doctor ? doctor.name_ar : null,
    });
  }

  return {
    date: dateStr,
    weekday,
    isOpen: true,
    opens: hours.opens_local,
    closes: hours.closes_local,
    durationMinutes: service.duration_minutes,
    slots,
  };
}

/** Day strip: open/closed and how many slots are actually bookable. */
function daysOverview(db, { service, from, days = 7, now = Date.now() }) {
  const out = [];
  let dateStr = from || todayStr();
  for (let i = 0; i < days; i += 1) {
    const day = slotsForDay(db, { service, dateStr, now });
    out.push({
      date: dateStr,
      weekday: day.weekday,
      isOpen: day.isOpen,
      opens: day.opens,
      closes: day.closes,
      availableCount: day.slots.filter((slot) => slot.state === 'available').length,
    });
    dateStr = addDays(dateStr, 1);
  }
  return out;
}

/** Next free slots, used for the SLOT_TAKEN and NO_AVAILABILITY alternatives. */
function nextAvailable(db, { service, dateStr, now = Date.now(), limit = 3 }) {
  const out = [];
  let cursor = dateStr;
  for (let i = 0; i < 14 && out.length < limit; i += 1) {
    const day = slotsForDay(db, { service, dateStr: cursor, now });
    for (const slot of day.slots) {
      if (slot.state === 'available') {
        out.push({ date: cursor, start: slot.start, startUtc: slot.startUtc, doctorId: slot.doctorId });
        if (out.length >= limit) break;
      }
    }
    cursor = addDays(cursor, 1);
  }
  return out;
}

function resolveAvailabilityQuery(db, { service: serviceKey, date }) {
  const service = findService(db, serviceKey);
  const fields = {};
  if (!service) fields.service = 'الخدمة مش موجودة.';
  if (!date) fields.date = 'التاريخ مطلوب.';
  if (Object.keys(fields).length) throw new AppError('VALIDATION', { fields });
  return { service };
}

module.exports = {
  ACTIVE_STATUSES,
  cellsBetween,
  takenCellsForDay,
  clinicHours,
  slotsForDay,
  daysOverview,
  nextAvailable,
  resolveAvailabilityQuery,
};

'use strict';
/**
 * Time handling. Everything is stored as UTC epoch milliseconds; everything the
 * clinic sees is rendered in the clinic timezone (Africa/Cairo by default).
 *
 * The clinic week runs Saturday..Thursday with Friday on its own rule, so weekday
 * numbering is the JavaScript one: 0 = Sunday ... 6 = Saturday.
 */
const { timezone: DEFAULT_TZ } = require('../config');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function tzOffsetMs(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map = {};
  for (const part of dtf.formatToParts(date)) map[part.type] = part.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(+map.year, +map.month - 1, +map.day, +hour, +map.minute, +map.second);
  return asUtc - date.getTime();
}

/** Local calendar parts of a UTC instant. */
function localParts(ms, tz = DEFAULT_TZ) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map = {};
  for (const part of dtf.formatToParts(new Date(ms))) map[part.type] = part.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  const year = +map.year;
  const month = +map.month;
  const day = +map.day;
  return {
    year,
    month,
    day,
    hour: +hour,
    minute: +map.minute,
    second: +map.second,
    dateStr: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    timeStr: `${hour}:${map.minute}`,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
    minutesOfDay: +hour * 60 + +map.minute,
  };
}

/** Convert a clinic-local date and time to a UTC instant. */
function localToUtc(dateStr, timeStr, tz = DEFAULT_TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  let offset = tzOffsetMs(new Date(guess), tz);
  let utc = guess - offset;
  const offset2 = tzOffsetMs(new Date(utc), tz);
  if (offset2 !== offset) utc = guess - offset2;
  return utc;
}

function weekdayOfDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function todayStr(tz = DEFAULT_TZ, now = Date.now()) {
  return localParts(now, tz).dateStr;
}

function parseTimeToMinutes(timeStr) {
  const [hh, mm] = timeStr.split(':').map(Number);
  return hh * 60 + mm;
}

function minutesToTime(minutes) {
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Arabic display of a UTC instant in the clinic timezone. */
function formatLocal(ms, tz = DEFAULT_TZ, opts = {}) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: tz,
    weekday: opts.weekday === false ? undefined : 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

function formatLocalDate(ms, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: tz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatLocalTime(ms, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

/** ISO 8601 for the clinic-local wall clock, used in API payloads. */
function isoLocal(ms, tz = DEFAULT_TZ) {
  const p = localParts(ms, tz);
  return `${p.dateStr}T${p.timeStr}:00`;
}

module.exports = {
  MINUTE,
  DAY,
  tzOffsetMs,
  localParts,
  localToUtc,
  weekdayOfDateStr,
  addDays,
  todayStr,
  parseTimeToMinutes,
  minutesToTime,
  formatLocal,
  formatLocalDate,
  formatLocalTime,
  isoLocal,
};

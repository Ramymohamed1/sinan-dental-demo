'use strict';
const { validation } = require('./errors');

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/** Convert Arabic-Indic and Persian digits to ASCII. */
function toAsciiDigits(input) {
  return String(input ?? '').replace(/[٠-٩۰-۹]/g, (ch) => {
    const i = ARABIC_INDIC.indexOf(ch);
    return String(i >= 0 ? i : EXTENDED_ARABIC_INDIC.indexOf(ch));
  });
}

/**
 * Normalise an Egyptian mobile number to the stored 10-digit local form.
 * Accepts Arabic-Indic digits, spaces, dashes, +20 / 0020 / 20 prefixes.
 */
function normalizePhone(input) {
  let digits = toAsciiDigits(input).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length > 10) digits = digits.slice(2);
  if (digits.startsWith('0')) return digits;
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

function isEgyptianMobile(phone) {
  return /^01[0125]\d{8}$/.test(phone);
}

function field(errors, name, messageAr) {
  errors[name] = messageAr;
}

function string(value, { field: name, min = 1, max = 200, required = true } = {}) {
  const errors = {};
  if (value == null || value === '') {
    if (required) field(errors, name, 'الحقل ده مطلوب.');
    return { value: null, errors };
  }
  if (typeof value !== 'string') {
    field(errors, name, 'القيمة لازم تكون نص.');
    return { value: null, errors };
  }
  const trimmed = value.trim();
  if (trimmed.length < min) field(errors, name, `أقصر من ${min} حرف.`);
  if (trimmed.length > max) field(errors, name, `أطول من ${max} حرف.`);
  return { value: trimmed, errors };
}

function phone(value, { field: name = 'phone' } = {}) {
  const errors = {};
  const normalised = normalizePhone(value);
  if (!normalised) field(errors, name, 'رقم الموبايل مطلوب.');
  else if (!isEgyptianMobile(normalised)) field(errors, name, 'اكتب رقم موبايل مصري صحيح، مثال 01012345678.');
  return { value: normalised, errors };
}

function dateStr(value, { field: name = 'date' } = {}) {
  const errors = {};
  const text = toAsciiDigits(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    field(errors, name, 'التاريخ لازم يكون بالشكل YYYY-MM-DD.');
    return { value: null, errors };
  }
  const [y, m, d] = text.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    field(errors, name, 'التاريخ مش موجود في التقويم.');
  }
  return { value: text, errors };
}

function timeStr(value, { field: name = 'time' } = {}) {
  const errors = {};
  const text = toAsciiDigits(value || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) field(errors, name, 'الوقت لازم يكون بالشكل HH:MM.');
  return { value: text, errors };
}

function oneOf(value, allowed, { field: name, messageAr = 'اختار قيمة من القايمة.' } = {}) {
  const errors = {};
  if (!allowed.includes(value)) field(errors, name, messageAr);
  return { value, errors };
}

function boolean(value) {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return null;
}

/** Merge field error maps; throw one VALIDATION error if anything is wrong. */
function assertValid(...maps) {
  const errors = Object.assign({}, ...maps.filter(Boolean));
  if (Object.keys(errors).length) throw validation(errors);
}

module.exports = {
  // Re-exported so a route can raise one VALIDATION error from a field map; bookings.js
  // imports it from here and used to get undefined, which turned every invalid patient
  // detail into a 500.
  validation,
  toAsciiDigits,
  normalizePhone,
  isEgyptianMobile,
  string,
  phone,
  dateStr,
  timeStr,
  oneOf,
  boolean,
  assertValid,
};

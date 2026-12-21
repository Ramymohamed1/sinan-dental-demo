'use strict';
/**
 * Money is integer piasters everywhere. Amounts are always computed on the server.
 */
const config = require('../config');

const MIN_DEPOSIT_PIASTERS = 100;

/**
 * Deposit for a booking: a percentage of the service price or a fixed sum, with a
 * configurable floor and a cap at the service price. Service-level overrides win.
 */
function computeDepositPiasters({ pricePiasters, service = {}, settings }) {
  const s = settings || {
    depositMode: config.depositMode,
    depositPercent: config.depositPercent,
    depositFixedPiasters: config.depositFixedPiasters,
    depositMinPiasters: config.depositMinPiasters,
  };
  const mode = service.deposit_mode || s.depositMode;
  let amount;
  if (mode === 'fixed') {
    amount = service.deposit_mode === 'fixed' && service.deposit_value != null
      ? service.deposit_value
      : s.depositFixedPiasters;
  } else {
    const percent = service.deposit_mode === 'percent' && service.deposit_value != null
      ? service.deposit_value
      : s.depositPercent;
    amount = Math.round((pricePiasters * percent) / 100);
  }
  amount = Math.max(amount, s.depositMinPiasters ?? MIN_DEPOSIT_PIASTERS);
  amount = Math.min(amount, pricePiasters);
  amount = Math.ceil(amount / 100) * 100; // whole pounds only
  return Math.max(Math.min(amount, pricePiasters), MIN_DEPOSIT_PIASTERS);
}

function formatEgp(piasters, locale = 'ar-EG') {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 0,
  }).format(piasters / 100);
}

function egpToPiasters(egp) {
  return Math.round(Number(egp) * 100);
}

module.exports = { computeDepositPiasters, formatEgp, egpToPiasters, MIN_DEPOSIT_PIASTERS };

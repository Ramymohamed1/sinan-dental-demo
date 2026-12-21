'use strict';
const config = require('../config');
const { AppError } = require('../http/errors');

const REGISTRY = {
  instapay: require('./providers/instapay'),
  vodafone_cash: require('./providers/vodafone-cash'),
  card: require('./providers/card'),
};

function getProvider(name) {
  const provider = REGISTRY[name];
  if (!provider || !config.providers.includes(name)) {
    throw new AppError('PROVIDER_UNAVAILABLE', { messageAr: 'طريقة الدفع دي مش متاحة دلوقتي. اختار طريقة تانية.' });
  }
  return provider;
}

function listProviders() {
  return config.providers.filter((name) => REGISTRY[name]).map((name) => ({
    id: name,
    labelAr: REGISTRY[name].labelAr,
    isDemo: true,
  }));
}

module.exports = { getProvider, listProviders, REGISTRY };

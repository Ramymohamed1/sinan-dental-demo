'use strict';
const { createSandboxProvider } = require('../sandbox');

module.exports = createSandboxProvider({
  name: 'card',
  labelAr: 'كارت بنكي (تجريبي)',
  instructionsAr: 'صفحة دفع تجريبية: مفيش بيانات كارت حقيقية ومفيش مبلغ بيتخصم.',
});

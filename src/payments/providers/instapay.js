'use strict';
const { createSandboxProvider } = require('../sandbox');

module.exports = createSandboxProvider({
  name: 'instapay',
  labelAr: 'إنستاباي',
  instructionsAr: 'افتح تطبيق إنستاباي وحوّل المبلغ على رقم العيادة، وبعدها ارجع للصفحة دي.',
});

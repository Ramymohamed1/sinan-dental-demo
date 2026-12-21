'use strict';
const { createSandboxProvider } = require('../sandbox');

module.exports = createSandboxProvider({
  name: 'vodafone_cash',
  labelAr: 'فودافون كاش',
  instructionsAr: 'حوّل المبلغ من محفظة فودافون كاش على رقم العيادة، وبعدها ارجع للصفحة دي.',
});

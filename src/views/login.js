'use strict';
const { page, esc } = require('./layout');

function loginPage({ error = null } = {}) {
  const body = `
<h1>دخول فريق العيادة</h1>
<p class="muted">الجلسة بتفضل مفتوحة ١٢ ساعة. الحسابات دي تجريبية.</p>
${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/staff/login">
  <label for="email">الإيميل</label>
  <input id="email" name="email" type="email" required autocomplete="username" dir="ltr">
  <label for="password">الباسورد</label>
  <input id="password" name="password" type="password" required autocomplete="current-password" dir="ltr">
  <p style="margin-top:16px"><button class="btn" type="submit">دخول</button></p>
</form>
<p class="muted" style="margin-top:20px">الحسابات التجريبية: admin@sinan.demo (مديرة)، reception@sinan.demo (استقبال)، omar@sinan.demo (دكتور). الباسورد بيطلع مرة واحدة وقت <code>npm run seed</code>.</p>`;
  return page({ title: 'دخول فريق العيادة', body });
}

module.exports = { loginPage };

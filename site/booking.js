/* سنان — booking page controller.
   Step 1 service, step 2 day + time against the API, step 3 details, then the
   hold is created and the patient goes to their own page (/b/:code) where the
   deposit states live. In demo mode (file://, no API) the same picker renders
   sample data and the button hands off to WhatsApp. */
(function (w, d) {
  'use strict';

  var WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var MO = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو',
            'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var $ = function (id) { return d.getElementById(id); };

  var S = {
    services: [], methods: [], days: [], service: null, day: null, slot: null,
    catalog: null, busy: false, waDigits: ''
  };

  /* ------------------------------------------------------------- rendering */
  function num(t) {
    var s = d.createElement('span'); s.className = 'num'; s.textContent = t; return s;
  }
  function el(tag, cls, text) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function renderServices() {
    var box = $('svcList');
    if (!box || !S.services.length) return;
    box.innerHTML = '';
    S.services.forEach(function (s, i) {
      var o = el('button', 'opt' + (i === 0 ? ' on' : ''));
      o.type = 'button'; o.setAttribute('data-slug', s.slug);

      var l = el('span', 'l'), rd = el('span', 'rd');
      var t = el('span', 't', s.titleAr);
      var meta = [];
      if (s.durationMinutes) meta.push(s.durationMinutes + ' دقيقة');
      if (s.noteAr) meta.push(s.noteAr);
      if (meta.length) t.appendChild(el('span', 'd', meta.join(' · ')));
      l.appendChild(rd); l.appendChild(t);

      var p = el('span', 'p');
      p.appendChild(num(s.price));
      var u = el('i', 'u', 'ج.م'); p.appendChild(d.createTextNode(' ')); p.appendChild(u);

      o.appendChild(l); o.appendChild(p);
      o.addEventListener('click', function () { pickService(s); });
      box.appendChild(o);
    });
    if (!S.service && S.services[0]) pickService(S.services[0], true);
  }

  function pickService(s, silent) {
    S.service = s;
    Array.prototype.forEach.call(d.querySelectorAll('#svcList .opt'), function (x) {
      x.classList.toggle('on', x.getAttribute('data-slug') === s.slug);
    });
    $('sumSvc').textContent = s.titleAr;
    $('sumPrice').textContent = s.price;
    $('sumDur').textContent = s.durationMinutes ? s.durationMinutes + ' دقيقة' : '';
    var dep = $('sumDep');
    if (dep) dep.textContent = s.deposit || '';
    if (!silent) { S.slot = null; renderSlots(); }
    paint();
  }

  function renderDaysSkeleton() {
    var box = $('dayStrip');
    box.innerHTML = '';
    box.setAttribute('aria-busy', 'true');
    for (var i = 0; i < 7; i++) box.appendChild(el('span', 'skel skel-day'));
  }

  function renderDays() {
    var box = $('dayStrip');
    box.innerHTML = '';
    box.removeAttribute('aria-busy');
    S.days.forEach(function (day, i) {
      var b = el('button', 'day' + (S.day && S.day.iso === day.iso ? ' on' : ''));
      b.type = 'button';
      if (!day.isOpen) b.classList.add('shut');
      b.appendChild(el('span', 'w', WD[day.weekday]));
      b.appendChild(num(day.day));
      b.appendChild(el('span', 'm', MO[day.month]));
      b.setAttribute('aria-label', WD[day.weekday] + ' ' + day.day + ' ' + MO[day.month] +
                     (day.isOpen ? (day.count ? '' : ' — مفيش مواعيد') : ' — مقفول'));
      if (!day.isOpen) b.disabled = true;
      b.addEventListener('click', function () { pickDay(day); });
      box.appendChild(b);
    });
    if (!S.day && S.days.length) pickDay(S.days[0]);
  }

  function pickDay(day) {
    S.day = day;
    Array.prototype.forEach.call(d.querySelectorAll('#dayStrip .day'), function (b, i) {
      b.classList.toggle('on', S.days[i] === day);
    });
    var head = $('dayHead');
    if (head) {
      head.innerHTML = '';
      head.appendChild(d.createTextNode(WD[day.weekday] + ' '));
      head.appendChild(num(day.day));
      head.appendChild(d.createTextNode(' ' + MO[day.month]));
      if (day.opens) {
        head.appendChild(d.createTextNode(' · '));
        head.appendChild(num(day.opens));
        head.appendChild(d.createTextNode(' – '));
        head.appendChild(num(day.closes));
      }
    }
    S.slot = null;
    loadSlots();
  }

  function panel(kind, title, sentence, actionLabel, action) {
    var box = el('div', 'bstate ' + kind);
    box.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    box.appendChild(el('div', 'bs-t', title));
    if (sentence) box.appendChild(el('div', 'bs-s', sentence));
    if (actionLabel && action) {
      var b = el('button', 'btn ghost sm', actionLabel);
      b.type = 'button';
      b.addEventListener('click', action);
      box.appendChild(b);
    }
    return box;
  }

  function renderSlotsSkeleton() {
    var area = $('slotArea');
    area.innerHTML = '';
    area.setAttribute('aria-busy', 'true');
    var g = el('div', 'grid');
    for (var i = 0; i < 9; i++) g.appendChild(el('span', 'skel skel-slot'));
    area.appendChild(g);
  }

  function loadSlots() {
    if (!S.service || !S.day) return;
    renderSlotsSkeleton();
    API.availability({ service: S.service.slug, date: S.day.iso }).then(function (res) {
      S.slots = res;
      renderSlots();
    }, function (e) {
      var area = $('slotArea');
      area.innerHTML = '';
      area.removeAttribute('aria-busy');
      area.appendChild(panel('err', 'مش قادرين نجيب مواعيد اليوم ده.',
        e && e.message ? e.message : 'جرّب تاني بعد شوية.', 'جرّب تاني', loadSlots));
    });
  }

  function renderSlots() {
    var area = $('slotArea');
    area.innerHTML = '';
    area.removeAttribute('aria-busy');
    if (!S.slots) { return; }

    if (!S.slots.isOpen) {
      area.appendChild(panel('warn', 'العيادة مقفولة اليوم ده.',
        'اختار يوم تاني من الشريط فوق.', 'أقرب يوم مفتوح', function () {
          var open = S.days.filter(function (x) { return x.isOpen; })[0];
          if (open) pickDay(open);
        }));
      paint();
      return;
    }

    var free = S.slots.slots.filter(function (s) { return s.state === 'available'; });
    if (!free.length) {
      area.appendChild(panel('warn', 'مفيش مواعيد فاضية في اليوم ده.',
        'كل المواعيد محجوزة. شوف يوم تاني أو كلّمنا على واتساب.', 'اليوم اللي بعده', function () {
          var i = S.days.indexOf(S.day);
          if (S.days[i + 1]) pickDay(S.days[i + 1]);
        }));
      paint();
      return;
    }

    var groups = [
      { label: 'الصبح', test: function (t) { return parseInt(t, 10) < 15; } },
      { label: 'بعد الضهر', test: function (t) { return parseInt(t, 10) >= 15; } }
    ];
    groups.forEach(function (g) {
      var list = S.slots.slots.filter(function (s) { return g.test(s.time); });
      if (!list.length) return;
      var head = el('div', 'per');
      head.appendChild(el('span', 't', g.label));
      head.appendChild(el('span', 'l'));
      area.appendChild(head);

      var grid = el('div', 'grid');
      list.forEach(function (s) {
        var b = el('button', 'slot');
        b.type = 'button';
        b.appendChild(num(s.time));
        if (s.state === 'available') {
          if (S.slot === s.time) b.classList.add('on');
          b.addEventListener('click', function () { pickSlot(s); });
        } else {
          b.disabled = true;
          b.classList.add(s.state === 'booked' ? 'busy' : 'shut');
          b.appendChild(el('span', 'lab', s.state === 'booked' ? 'محجوز' : 'مقفول'));
        }
        grid.appendChild(b);
      });
      area.appendChild(grid);
    });
    paint();
  }

  function pickSlot(s) {
    S.slot = s.time;
    Array.prototype.forEach.call(d.querySelectorAll('#slotArea .slot'), function (b) {
      b.classList.toggle('on', b.textContent.indexOf(s.time) === 0);
    });
    var t = $('sumTime');
    if (t) t.textContent = s.time;
    paint();
  }

  function t12(t) {
    var p = String(t).split(':'), h = parseInt(p[0], 10), s = h < 12 ? 'ص' : 'م';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + p[1] + ' ' + s;
  }

  function paint() {
    var btn = $('submitBk'), dayEl = $('sumDay'), timeEl = $('sumTime');
    if (dayEl) {
      dayEl.innerHTML = '';
      if (S.day) {
        dayEl.appendChild(d.createTextNode(WD[S.day.weekday] + ' '));
        dayEl.appendChild(num(S.day.day));
        dayEl.appendChild(d.createTextNode(' ' + MO[S.day.month]));
      }
    }
    if (timeEl) timeEl.textContent = S.slot ? S.slot : '—';
    var ready = !!(S.service && S.day && S.slot) && !S.busy;
    if (btn) {
      btn.hidden = !API.live;              // demo mode hands off to WhatsApp instead
      btn.disabled = !ready;
      btn.textContent = S.busy ? 'بنحجز لك...' : 'تأكيد الميعاد';
    }
    if (API.live) waLink(false); else waLink(true);
  }

  /* ------------------------------------------------------- demo WhatsApp */
  function waLink(on) {
    var a = $('sendWa');
    if (!a) return;
    a.hidden = !on;
    if (!on) return;
    if (!on) return;
    var msg = 'أهلاً، عايز أحجز في عيادة سنان.\n' +
      'الخدمة: ' + (S.service ? S.service.titleAr : '') + '\n' +
      'اليوم: ' + (S.day ? WD[S.day.weekday] + ' ' + S.day.day + ' ' + MO[S.day.month] : '') + '\n' +
      'الساعة: ' + (S.slot ? t12(S.slot) : '') + '\n' +
      'السعر التقديري: ' + (S.service ? S.service.price : '') + ' جنيه';
    var n = $('fName'), t = $('fTel'), no = $('fNote');
    if (n && n.value.trim()) msg += '\nالاسم: ' + n.value.trim();
    if (t && t.value.trim()) msg += '\nالموبايل: ' + t.value.trim();
    if (no && no.value.trim()) msg += '\nملاحظة: ' + no.value.trim();
    a.href = 'https://wa.me/' + S.waDigits + '?text=' + encodeURIComponent(msg);
  }

  /* -------------------------------------------------------------- errors */
  function showError(e, retry) {
    var box = $('formErr');
    if (!box) return;
    box.innerHTML = '';
    box.hidden = false;
    var msg = (e && e.message) ? e.message : 'حصلت مشكلة. جرّب تاني.';
    box.appendChild(el('div', 'bs-t', msg));

    if (e && e.code === 'SLOT_TAKEN') {
      var alts = (e.alternatives || []).slice(0, 3);
      if (alts.length) {
        box.appendChild(el('div', 'bs-s', 'الأوقات دي فاضية:'));
        var row = el('div', 'alts');
        alts.forEach(function (a) {
          var b = el('button', 'chip', a.start);
          b.type = 'button';
          b.addEventListener('click', function () {
            var day = S.days.filter(function (x) { return x.iso === a.date; })[0];
            if (day) { pickDay(day); S.slot = a.start; }
            box.hidden = true;
            paint();
          });
          row.appendChild(b);
        });
        box.appendChild(row);
      }
      loadSlots();
      return;
    }
    if (e && e.code === 'HOLD_EXPIRED') {
      box.appendChild(el('div', 'bs-s', 'الميعاد رجع متاح. اختار وقت تاني.'));
      S.slot = null; paint(); loadSlots();
      return;
    }
    if (e && e.fields) {
      var keys = Object.keys(e.fields), s = keys.map(function (k) { return e.fields[k]; }).join(' · ');
      if (s) box.appendChild(el('div', 'bs-s', s));
    }
    if (retry) {
      var r = el('button', 'btn ghost sm', 'جرّب تاني');
      r.type = 'button'; r.addEventListener('click', retry);
      box.appendChild(r);
    }
  }

  function clearError() { var b = $('formErr'); if (b) { b.hidden = true; b.innerHTML = ''; } }

  /* -------------------------------------------------------------- submit */
  function submit() {
    clearError();
    var name = ($('fName') || {}).value || '', tel = ($('fTel') || {}).value || '',
        note = ($('fNote') || {}).value || '';
    if (name.trim().length < 2) { showError({ message: 'اكتب اسمك الأول.', code: 'VALIDATION' }); $('fName').focus(); return; }
    if (!/^01[0-9]{9}$/.test(tel.replace(/\s|-/g, ''))) {
      showError({ message: 'رقم الموبايل لازم يبقى 11 رقم ويبدأ بـ 01.', code: 'VALIDATION' });
      $('fTel').focus(); return;
    }
    if (!S.service || !S.day || !S.slot) { showError({ message: 'اختار الخدمة والميعاد الأول.' }); return; }

    S.busy = true; paint();
    var key = API.uid(), phone = tel.replace(/\s|-/g, '');
    API.hold({ service: S.service.slug, date: S.day.iso, time: S.slot, phone: phone, key: key })
      .then(function (b) {
        return API.details(b.code, { fullName: name.trim(), phone: phone, accessPhone: phone, notes: note.trim() })
          .then(function () { return b; });
      })
      .then(function (b) { w.location.href = API.patientUrl(b.code); })
      .catch(function (e) {
        S.busy = false; paint();
        showError(e, submit);
      });
  }

  /* ----------------------------------------------------------------- boot */
  function boot() {
    var a = d.querySelector('a[data-wa]');
    S.waDigits = a ? a.getAttribute('data-wa') : '';

    var btn = $('submitBk');
    if (btn) {
      btn.addEventListener('click', function () {
        if (API.live) submit();
      });
    }
    ['fName', 'fTel', 'fNote'].forEach(function (id) {
      var f = $(id);
      if (f) f.addEventListener('input', function () { if (!API.live) paint(); });
    });

    renderDaysSkeleton();
    renderSlotsSkeleton();

    var rowDep = $('rowDep'), badge = $('slotBadge');
    if (!API.live) {
      if (rowDep) rowDep.hidden = true;
      if (badge) badge.textContent = 'مواعيد تجريبية';
      S.services = Array.prototype.map.call(d.querySelectorAll('#svcList .opt'), function (o) {
        return { slug: o.getAttribute('data-slug'), titleAr: o.querySelector('.t').firstChild.textContent,
                 price: o.querySelector('.num').textContent,
                 durationMinutes: (o.getAttribute('data-dur') || '').replace(/[^0-9]/g, ''),
                 noteAr: '', deposit: '' };
      });
      pickService(S.services[0], true);
      API.days({}).then(function (days) { S.days = days; renderDays(); });
      return;
    }

    API.catalog().then(function (c) {
      S.catalog = c;
      S.services = c.services;
      S.methods = c.methods;
      renderServices();
      if (badge) badge.textContent = 'مواعيد العيادة';
      var note = $('depositNote');
      if (note && c.depositSettings) {
        var pct = c.depositSettings.percent, hold = c.depositSettings.holdMinutes;
        note.textContent = 'الدفع عند التأكيد: عربون ' + pct + '% من سعر الخدمة، والميعاد بيتحجز لك ' + hold + ' دقيقة.';
      }
      return API.days({ service: (S.service || {}).slug });
    }).then(function (days) { S.days = days; renderDays(); })
      .catch(function (e) {
        var area = $('slotArea');
        if (area) {
          area.innerHTML = '';
          area.appendChild(panel('err', 'مش قادرين نوصل للحجز دلوقتي.',
            e && e.message ? e.message : 'افتح الصفحة تاني أو كلّمنا على واتساب.', 'جرّب تاني',
            function () { w.location.reload(); }));
        }
      });
  }

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window, document);

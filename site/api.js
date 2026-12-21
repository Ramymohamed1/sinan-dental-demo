/* سنان — booking adapter.
   The only file that knows the API's paths and its field names. Bound to the
   shapes published in docs/api.md and docs/openapi.yaml of the demo backend
   (tag v0.1.1-demo). Everything the pages render comes through here.

   Live mode: the page is served over http(s), so the API is same-origin, or
   <meta name="api-base" content="https://host"> points somewhere else.
   Demo mode: the bundle is opened from file:// — the day strip and slots come
   from the sample table below and the booking hands off to WhatsApp, exactly
   as the offline static build did.

   The contract is single-clinic: no branch parameter on availability,
   availability/days or the booking body (docs/openapi.yaml, zero occurrences).
*/
(function (w, d) {
  'use strict';

  var meta = d.querySelector('meta[name="api-base"]'),
      BASE = (meta && meta.getAttribute('content')) || '',
      BRANCH = null,          // the single-clinic contract has no branch parameter
      EP = {
        catalog:      '/api/catalog',
        days:         '/api/availability/days',
        availability: '/api/availability',
        bookings:     '/api/bookings',
        booking:      '/api/bookings/{code}',
        details:      '/api/bookings/{code}/details',
        deposit:      '/api/bookings/{code}/deposit',
        payment:      '/api/payments/{ref}',
        manage:       '/api/manage/booking'
      };

  /* ------------------------------------------------------------------ utils */
  var AR = '٠١٢٣٤٥٦٧٨٩';
  function latin(s) {                       // the site uses Latin numerals throughout
    return String(s == null ? '' : s).replace(/[٠-٩]/g, function (c) { return String(AR.indexOf(c)); });
  }
  function egp(piasters) {                  // money is integer piasters on the wire
    var v = (Number(piasters) || 0) / 100;
    return (v % 1 === 0 ? String(v) : v.toFixed(2));
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(dt) { return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()); }
  function dayParts(iso) {
    var p = String(iso).split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return { dt: dt, day: dt.getDate(), month: dt.getMonth() };
  }
  function uid() {
    if (w.crypto && w.crypto.randomUUID) return w.crypto.randomUUID();
    var s = '', i;
    for (i = 0; i < 24; i++) s += 'abcdef0123456789'[Math.floor(Math.random() * 16)];
    return s;
  }
  function qs(obj) {
    var out = [], k;
    for (k in obj) {
      if (obj[k] === null || obj[k] === undefined || obj[k] === '') continue;
      out.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    }
    return out.length ? '?' + out.join('&') : '';
  }

  /* --------------------------------------------------------- normalisation */
  /* Each function takes the API's payload and returns only what the pages use.
     API field names appear nowhere else in the front end. */
  var N = {
    catalog: function (j) {
      return {
        services: (j.services || []).map(function (s) {
          return { slug: s.slug, titleAr: s.titleAr, noteAr: s.noteAr || '',
                   durationMinutes: s.durationMinutes,
                   price: egp(s.pricePiasters), deposit: egp(s.depositPiasters) };
        }),
        methods: (j.paymentMethods || []).map(function (m) {
          return { id: m.id, labelAr: m.labelAr, noteAr: m.noteAr || '' };
        }),
        depositSettings: j.depositSettings || {},
        policyLines: (j.policy && j.policy.lines) || [],
        clinic: j.clinic || {}
      };
    },

    /* days: [{date, weekday, isOpen, opens, closes, availableCount}] */
    days: function (j) {
      return (j.days || []).map(function (x) {
        var p = dayParts(x.date);
        return { iso: x.date, weekday: x.weekday, day: p.day, month: p.month,
                 isOpen: !!x.isOpen, opens: latin(x.opens), closes: latin(x.closes),
                 count: x.availableCount || 0 };
      });
    },

    /* slots: [{start, state: available|booked|closed, doctorNameAr}] */
    slots: function (j) {
      return {
        isOpen: !!j.isOpen, opens: latin(j.opens), closes: latin(j.closes),
        slots: (j.slots || []).map(function (s) {
          return { time: latin(s.start), state: s.state, doctor: s.doctorNameAr || '' };
        })
      };
    },

    booking: function (j) {
      return {
        code: j.code, status: j.status,
        dateDisplay: latin(j.dateDisplay), timeDisplay: latin(j.timeDisplay),
        startsAtLocal: j.startsAtLocal,
        service: j.service ? { titleAr: j.service.titleAr, slug: j.service.slug } : null,
        durationMinutes: j.durationMinutes,
        price: egp(j.pricePiasters), deposit: egp(j.depositPiasters),
        holdExpiresAt: j.holdExpiresAt, holdRemainingMinutes: j.holdRemainingMinutes
      };
    },

    /* the deposit view the backend composes: {state, icon, labelAr, sentenceAr, ...} */
    deposit: function (j) {
      var v = j.deposit || {};
      return {
        state: v.state, icon: v.icon, labelAr: v.labelAr, sentenceAr: v.sentenceAr,
        amount: egp(v.amountPiasters), deadline: v.deadline,
        deadlineDisplay: latin(v.deadlineDisplay), remainingMinutes: v.remainingMinutes,
        status: j.status, code: j.code
      };
    },

    /* one error envelope for every failure: {code, messageAr, retryable, fields, alternatives} */
    error: function (j, res) {
      var e = new Error((j && j.messageAr) || ('HTTP ' + (res ? res.status : '')));
      e.code = (j && j.code) || 'INTERNAL';
      e.retryable = !!(j && j.retryable);
      e.fields = (j && j.fields) || null;
      e.alternatives = (j && j.alternatives) || null;
      return e;
    }
  };

  function request(method, path, body, headers, ms) {
    var o = { method: method, headers: { 'Accept': 'application/json' } }, k;
    for (k in (headers || {})) o.headers[k] = headers[k];
    if (body != null) {
      o.headers['Content-Type'] = 'application/json';
      o.body = JSON.stringify(body);
    }
    var ctl = w.AbortController ? new w.AbortController() : null;
    if (ctl) o.signal = ctl.signal;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || 15000) : null;
    return fetch(BASE + path, o).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (timer) clearTimeout(timer);
        if (!r.ok) throw N.error(j, r);
        return j;
      });
    }, function (e) {
      if (timer) clearTimeout(timer);
      var err = new Error('الشبكة مش راضية تستجيب.');
      err.code = 'NETWORK'; err.retryable = true;
      throw err;
    });
  }

  /* ---------------------------------------------------------------- demo */
  var WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  function demoDays() {
    var out = [], i, dt, p;
    for (i = 0; i < 7; i++) {
      dt = new Date(); dt.setHours(0, 0, 0, 0); dt.setDate(dt.getDate() + i);
      p = dayParts(isoOf(dt));
      out.push({ iso: isoOf(dt), weekday: dt.getDay(), day: p.day, month: p.month,
                 isOpen: true, opens: dt.getDay() === 5 ? '16:00' : '10:00', closes: '21:00',
                 count: dt.getDay() === 5 ? 9 : 21 });
    }
    return out;
  }
  function demoSlots(iso) {
    var dt = dayParts(iso).dt, open = dt.getDay() === 5 ? 16 : 10, out = [], h, m, i = 0;
    for (h = open; h < 21; h++) {
      for (m = 0; m < 60; m += 30) {
        out.push({ time: pad(h) + ':' + pad(m), state: (i % 7 === 3 || i % 11 === 5) ? 'booked' : 'available' });
        i++;
      }
    }
    return { isOpen: true, opens: pad(open) + ':00', closes: '21:00', slots: out };
  }
  function later(fn, ms) {
    return new Promise(function (res) { setTimeout(function () { res(fn()); }, ms || 260); });
  }

  var API = {
    live: (!!BASE && w.location.protocol !== 'file:') ||
          (!BASE && /^https?:$/.test(w.location.protocol)),
    uid: uid,

    catalog: function () {
      if (!API.live) return Promise.reject(Object.assign(new Error('demo'), { code: 'DEMO' }));
      return request('GET', EP.catalog).then(N.catalog);
    },

    days: function (q) {
      if (!API.live) return later(function () { return demoDays(); });
      return request('GET', EP.days + qs({ service: q.service, from: q.from, days: q.days || 7 }))
        .then(N.days);
    },

    availability: function (q) {
      if (!API.live) return later(function () { return demoSlots(q.date); });
      return request('GET', EP.availability + qs({ service: q.service, date: q.date }))
        .then(N.slots);
    },

    /* The phone travels with the hold: it is the second factor for every later call on
       this booking, so the booking must carry it from the first row. */
    hold: function (b) {
      return request('POST', EP.bookings, { service: b.service, date: b.date, time: b.time, phone: b.phone },
                     { 'Idempotency-Key': b.key }).then(N.booking);
    },

    /* X-Booking-Phone proves access; body.phone is the number the booking keeps. */
    details: function (code, d) {
      return request('PATCH', EP.details.replace('{code}', encodeURIComponent(code)),
                     { fullName: d.fullName, phone: d.phone, notes: d.notes || undefined },
                     { 'X-Booking-Phone': d.accessPhone || d.phone }).then(N.booking);
    },

    deposit: function (code, method, phone) {
      return request('POST', EP.deposit.replace('{code}', encodeURIComponent(code)),
                     { method: method }, { 'Idempotency-Key': uid(), 'X-Booking-Phone': phone });
    },

    depositState: function (code, phone) {
      return request('GET', EP.deposit.replace('{code}', encodeURIComponent(code)),
                     null, { 'X-Booking-Phone': phone }).then(N.deposit);
    },

    payment: function (ref) {
      return request('GET', EP.payment.replace('{ref}', encodeURIComponent(ref)));
    },

    patientUrl: function (code) { return '/b/' + encodeURIComponent(code); },

    /* the site's own copy of a demo-mode failure, so the page never shows an English error */
    demoError: function (ar) {
      var e = new Error(ar); e.code = 'DEMO'; return e;
    }
  };

  w.API = API;
})(window, document);

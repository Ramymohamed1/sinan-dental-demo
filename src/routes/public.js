'use strict';
const express = require('express');
const { getCatalog } = require('../domain/catalog');
const { slotsForDay, daysOverview, resolveAvailabilityQuery } = require('../domain/availability');
const { todayStr } = require('../domain/time');
const { dateStr: vDate, validation } = require('../http/validate');

function publicRoutes(db) {
  const router = express.Router();

  /**
   * A date from the query string, or today when the caller left it out.
   *
   * `Date.UTC` does not reject an impossible date, it rolls it over: 2026-02-30 became
   * 2 March, and 2026-13-45 became 14 February 2027, both answered as 200 with a full
   * grid while the response still echoed the date that was asked for. The booking path
   * always validated; the public availability path did not.
   */
  function validatedDate(raw, field) {
    if (raw === undefined || raw === null || raw === '') return todayStr();
    const parsed = vDate(raw, { field });
    if (Object.keys(parsed.errors).length) throw validation(parsed.errors);
    return parsed.value;
  }

  router.get('/api/catalog', (req, res) => {
    res.json(getCatalog(db));
  });

  router.get('/api/availability', (req, res, next) => {
    try {
      const date = validatedDate(req.query.date, 'date');
      const { service } = resolveAvailabilityQuery(db, { service: req.query.service, date });
      const day = slotsForDay(db, { service, dateStr: date });
      res.json({
        service: { id: service.id, slug: service.slug, titleAr: service.title_ar },
        ...day,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/availability/days', (req, res, next) => {
    try {
      const from = validatedDate(req.query.from, 'from');
      const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 30);
      const { service } = resolveAvailabilityQuery(db, { service: req.query.service, date: from });
      res.json({
        service: { id: service.id, slug: service.slug, titleAr: service.title_ar },
        days: daysOverview(db, { service, from, days }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/policy', (req, res) => {
    const catalog = getCatalog(db);
    res.json({ policy: catalog.policy, depositSettings: catalog.depositSettings });
  });

  return router;
}

module.exports = { publicRoutes };

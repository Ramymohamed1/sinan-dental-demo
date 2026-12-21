'use strict';
const express = require('express');
const { getCatalog } = require('../domain/catalog');
const { slotsForDay, daysOverview, resolveAvailabilityQuery } = require('../domain/availability');
const { todayStr } = require('../domain/time');

function publicRoutes(db) {
  const router = express.Router();

  router.get('/api/catalog', (req, res) => {
    res.json(getCatalog(db));
  });

  router.get('/api/availability', (req, res, next) => {
    try {
      const date = String(req.query.date || todayStr());
      const { service, branch } = resolveAvailabilityQuery(db, {
        branch: req.query.branch,
        service: req.query.service,
        date,
      });
      const day = slotsForDay(db, { branch, service, dateStr: date });
      res.json({
        branch: { id: branch.id, slug: branch.slug, nameAr: branch.name_ar },
        service: { id: service.id, slug: service.slug, titleAr: service.title_ar },
        ...day,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/availability/days', (req, res, next) => {
    try {
      const from = String(req.query.from || todayStr());
      const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 30);
      const { service, branch } = resolveAvailabilityQuery(db, {
        branch: req.query.branch,
        service: req.query.service,
        date: from,
      });
      res.json({
        branch: { id: branch.id, slug: branch.slug, nameAr: branch.name_ar },
        service: { id: service.id, slug: service.slug, titleAr: service.title_ar },
        days: daysOverview(db, { branch, service, from, days }),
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

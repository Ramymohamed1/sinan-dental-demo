'use strict';
/**
 * Seeds the demo clinic from src/db/seed-data.json, which was extracted from the
 * built front end (twelve treatments, nine doctors, two branches, four bookable
 * services) rather than invented here.
 *
 * Everything seeded is fictional demo data.
 */
const crypto = require('node:crypto');
const config = require('../config');
const { openDb } = require('./index');
const { migrate } = require('./migrate');
const { computeDepositPiasters } = require('../domain/money');
const { hashPassword, bookingCode } = require('../auth/passwords');
const {
  addDays,
  todayStr,
  localToUtc,
  weekdayOfDateStr,
} = require('../domain/time');
const data = require('./seed-data.json');

const TABLES = [
  'idempotency_keys', 'audit_log', 'tooth_chart', 'patient_intake', 'manage_sessions',
  'staff_sessions', 'booking_events', 'refunds', 'payments', 'booking_slots', 'bookings',
  'patients', 'service_doctors', 'services', 'treatment_prices', 'treatments',
  'doctor_time_off', 'doctor_hours', 'doctor_branches', 'doctors', 'branch_hours',
  'branches', 'staff', 'settings',
];

function wipe(db) {
  const tx = db.transaction(() => {
    for (const table of TABLES) db.prepare(`DELETE FROM ${table}`).run();
    const hasSeq = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
      .get();
    if (hasSeq) db.prepare('DELETE FROM sqlite_sequence').run();
  });
  tx();
}

function seed(db, { staffPassword } = {}) {
  const now = Date.now();
  const password = staffPassword || config.demoStaffPassword || crypto.randomBytes(9).toString('base64url');
  const generated = !(staffPassword || config.demoStaffPassword);

  const insert = {
    setting: db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)'),
    branch: db.prepare(`INSERT INTO branches
      (slug, name_ar, address_ar, landmark_ar, floor_note_ar, phone, is_primary, last_appointment_local)
      VALUES (@slug, @name_ar, @address_ar, @landmark_ar, @floor_note_ar, @phone, @is_primary, @last_appointment_local)`),
    branchHours: db.prepare(`INSERT INTO branch_hours (branch_id, weekday, is_closed, opens_local, closes_local)
      VALUES (?, ?, ?, ?, ?)`),
    doctor: db.prepare(`INSERT INTO doctors (slug, name_ar, specialty_ar, note_ar, years_experience, sort)
      VALUES (@slug, @name_ar, @specialty_ar, @note_ar, @years_experience, @sort)`),
    doctorBranch: db.prepare('INSERT INTO doctor_branches (doctor_id, branch_id) VALUES (?, ?)'),
    treatment: db.prepare(`INSERT INTO treatments
      (slug, category_ar, title_ar, summary_ar, for_whom_ar, price_from_piasters, price_unit_ar,
       time_text_ar, branch_note_ar, includes_json, sort)
      VALUES (@slug, @category_ar, @title_ar, @summary_ar, @for_whom_ar, @price_from_piasters,
       @price_unit_ar, @time_text_ar, @branch_note_ar, @includes_json, @sort)`),
    treatmentPrice: db.prepare(`INSERT INTO treatment_prices (treatment_id, name_ar, note_ar, price_piasters, sort)
      VALUES (?, ?, ?, ?, ?)`),
    service: db.prepare(`INSERT INTO services
      (slug, title_ar, note_ar, duration_minutes, price_piasters, treatment_id, sort)
      VALUES (@slug, @title_ar, @note_ar, @duration_minutes, @price_piasters, @treatment_id, @sort)`),
    serviceDoctor: db.prepare('INSERT INTO service_doctors (service_id, doctor_id) VALUES (?, ?)'),
    staff: db.prepare(`INSERT INTO staff (email, name_ar, password_hash, role, doctor_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    patient: db.prepare('INSERT INTO patients (phone, full_name, created_at, updated_at) VALUES (?, ?, ?, ?)'),
    booking: db.prepare(`INSERT INTO bookings
      (code, patient_id, service_id, doctor_id, branch_id, starts_at, ends_at, duration_minutes, status,
       price_piasters, deposit_piasters, hold_expires_at, created_at, updated_at, cancelled_at, cancelled_by)
      VALUES (@code, @patient_id, @service_id, @doctor_id, @branch_id, @starts_at, @ends_at, @duration_minutes,
       @status, @price_piasters, @deposit_piasters, @hold_expires_at, @created_at, @updated_at, @cancelled_at,
       @cancelled_by)`),
    cell: db.prepare('INSERT INTO booking_slots (booking_id, doctor_id, cell_start, state) VALUES (?, ?, ?, ?)'),
    payment: db.prepare(`INSERT INTO payments
      (booking_id, provider, method, amount_piasters, status, provider_ref, idempotency_key, created_at,
       updated_at, paid_at, verified_via)
      VALUES (@booking_id, @provider, @method, @amount_piasters, @status, @provider_ref, @idempotency_key,
       @created_at, @updated_at, @paid_at, @verified_via)`),
    refund: db.prepare(`INSERT INTO refunds
      (payment_id, booking_id, amount_piasters, kind, reason, actor, idempotency_key, created_at, settled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    event: db.prepare('INSERT INTO booking_events (booking_id, type, actor, payload_json, created_at) VALUES (?, ?, ?, ?, ?)'),
    intake: db.prepare(`INSERT INTO patient_intake
      (booking_id, chief_complaint, conditions_json, allergies, medications, smoker, pregnant, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    tooth: db.prepare(`INSERT INTO tooth_chart (patient_id, tooth, condition, surfaces, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
  };

  const staffRows = [];
  const tx = db.transaction(() => {
    wipe(db);

    for (const [key, value] of Object.entries(data.settings)) insert.setting.run(key, String(value), now);

    const branchIds = {};
    for (const branch of data.branches) {
      const info = insert.branch.run({ ...branch, is_primary: branch.is_primary ? 1 : 0 });
      branchIds[branch.slug] = info.lastInsertRowid;
      for (const h of branch.hours) {
        insert.branchHours.run(branchIds[branch.slug], h.weekday, h.is_closed ? 1 : 0, h.opens_local, h.closes_local);
      }
    }

    const doctorIds = {};
    for (const doctor of data.doctors) {
      const info = insert.doctor.run(doctor);
      doctorIds[doctor.slug] = info.lastInsertRowid;
      for (const slug of doctor.branches) insert.doctorBranch.run(doctorIds[doctor.slug], branchIds[slug]);
    }

    const treatmentIds = {};
    for (const treatment of data.treatments) {
      const info = insert.treatment.run({
        ...treatment,
        includes_json: JSON.stringify(treatment.includes || []),
      });
      treatmentIds[treatment.slug] = info.lastInsertRowid;
      (treatment.prices || []).forEach((price, index) => {
        insert.treatmentPrice.run(treatmentIds[treatment.slug], price.name_ar, price.note_ar, price.price_piasters, index);
      });
    }

    const serviceIds = {};
    for (const service of data.services) {
      const info = insert.service.run({
        ...service,
        treatment_id: service.treatment_slug ? treatmentIds[service.treatment_slug] : null,
      });
      serviceIds[service.slug] = info.lastInsertRowid;
      for (const slug of service.doctors) insert.serviceDoctor.run(serviceIds[service.slug], doctorIds[slug]);
    }

    for (const member of data.staff) {
      insert.staff.run(
        member.email,
        member.name_ar,
        hashPassword(password),
        member.role,
        member.doctor_slug ? doctorIds[member.doctor_slug] : null,
        now,
      );
      staffRows.push(member);
    }

    const patientIds = data.demo_patients.map((p) => insert.patient.run(p.phone, p.full_name, now, now).lastInsertRowid);

    // Tooth chart sample for the first demo patient: the odontogram is new work, so
    // the seed shows a plausible mixed chart rather than an empty grid.
    const chart = [
      [16, 'filled', 'O', 'حشو كومبوزيت قديم'],
      [26, 'caries', 'M', 'تسوس سطحي'],
      [36, 'rct', 'MOD', 'علاج عصب + تاج'],
      [46, 'missing', '', 'مخلوع'],
      [11, 'crown', '', 'تاج زيركون'],
      [21, 'watch', 'B', 'متابعة'],
    ];
    for (const [tooth, condition, surfaces, note] of chart) {
      insert.tooth.run(patientIds[0], tooth, condition, surfaces, note, now);
    }

    const step = config.slotStepMinutes;
    const tz = config.timezone;
    const settings = {
      depositMode: data.settings.deposit_mode,
      depositPercent: Number(data.settings.deposit_percent),
      depositFixedPiasters: Number(data.settings.deposit_fixed_piasters),
      depositMinPiasters: Number(data.settings.deposit_min_piasters),
    };

    let seq = 0;
    for (const spec of data.demo_bookings) {
      seq += 1;
      const service = data.services.find((s) => s.slug === spec.service);
      const doctorSlug = service.doctors[0];
      const doctorId = doctorIds[doctorSlug];
      const branchSlug = data.doctors.find((d) => d.slug === doctorSlug).branches[0];
      const branchId = branchIds[branchSlug];

      // Find the first open day at or after the requested offset for this branch.
      let dateStr = addDays(todayStr(tz), spec.days_ahead);
      let hoursRow = null;
      for (let i = 0; i < 10; i += 1) {
        const row = db
          .prepare('SELECT * FROM branch_hours WHERE branch_id = ? AND weekday = ?')
          .get(branchId, weekdayOfDateStr(dateStr));
        if (row && !row.is_closed) {
          hoursRow = row;
          break;
        }
        dateStr = addDays(dateStr, 1);
      }
      if (!hoursRow) throw new Error(`no open day for branch ${branchSlug}`);

      const startsAt = localToUtc(dateStr, spec.time, tz);
      const endsAt = startsAt + service.duration_minutes * 60 * 1000;
      const deposit = computeDepositPiasters({
        pricePiasters: service.price_piasters,
        settings,
      });
      const holdExpiresAt =
        spec.hold_minutes != null ? now + spec.hold_minutes * 60 * 1000 : null;

      const code = bookingCode();
      const bookingId = insert.booking.run({
        code,
        patient_id: patientIds[spec.patient],
        service_id: serviceIds[spec.service],
        doctor_id: doctorId,
        branch_id: branchId,
        starts_at: startsAt,
        ends_at: endsAt,
        duration_minutes: service.duration_minutes,
        status: spec.status,
        price_piasters: service.price_piasters,
        deposit_piasters: deposit,
        hold_expires_at: holdExpiresAt,
        created_at: now - 3600 * 1000,
        updated_at: now,
        cancelled_at: spec.status === 'CANCELLED' ? now - 600 * 1000 : null,
        cancelled_by: spec.status === 'CANCELLED' ? 'patient' : null,
      }).lastInsertRowid;

      const active = ['HELD', 'PENDING_DEPOSIT', 'CONFIRMED', 'ARRIVED', 'IN_CHAIR', 'DONE'].includes(spec.status);
      for (let t = startsAt; t < endsAt; t += step * 60 * 1000) {
        insert.cell.run(bookingId, doctorId, t, active ? (spec.status === 'CONFIRMED' ? 'confirmed' : 'held') : 'released');
      }

      insert.event.run(bookingId, 'booking.created', 'patient', JSON.stringify({ source: 'seed' }), now - 3600 * 1000);

      let paymentId = null;
      if (spec.payment) {
        paymentId = insert.payment.run({
          booking_id: bookingId,
          provider: 'instapay',
          method: 'instapay',
          amount_piasters: deposit,
          status: spec.payment,
          provider_ref: `seed-${seq}-${crypto.randomBytes(4).toString('hex')}`,
          idempotency_key: `seed-${seq}`,
          created_at: now - 3500 * 1000,
          updated_at: now,
          paid_at: ['PAID', 'REFUNDED'].includes(spec.payment) ? now - 3400 * 1000 : null,
          verified_via: ['PAID', 'REFUNDED'].includes(spec.payment) ? 'webhook' : null,
        }).lastInsertRowid;
      }

      if (spec.status === 'CANCELLED' && paymentId) {
        insert.refund.run(
          paymentId,
          bookingId,
          deposit,
          spec.refund_kind || 'automatic',
          'إلغاء قبل الميعاد بأكتر من ٢٤ ساعة',
          'system',
          `seed-refund-${seq}`,
          now - 600 * 1000,
          now - 600 * 1000,
        );
        insert.event.run(bookingId, 'booking.cancelled', 'patient', JSON.stringify({ refund: 'automatic' }), now - 600 * 1000);
      }

      if (spec.status === 'CONFIRMED' && spec.patient === 0) {
        insert.intake.run(
          bookingId,
          'وجع في الضرس الشمال تحت',
          JSON.stringify(['حساسية من البنسلين']),
          'بنسلين',
          null,
          0,
          0,
          'بياخد مسكن قبل الميعاد',
          now,
          now,
        );
      }
    }
  });

  tx();

  return {
    staff: staffRows,
    password,
    generatedPassword: generated,
    counts: {
      branches: data.branches.length,
      doctors: data.doctors.length,
      treatments: data.treatments.length,
      services: data.services.length,
      bookings: data.demo_bookings.length,
    },
  };
}

if (require.main === module) {
  const db = openDb();
  migrate(db);
  const result = seed(db);
  console.log('seeded demo clinic:', result.counts);
  console.log('staff accounts:');
  for (const member of result.staff) console.log(`  ${member.email}  (${member.role})`);
  if (result.generatedPassword) {
    console.log(`  password: ${result.password}`);
    console.log('  (generated once, stored only as a hash; set DEMO_STAFF_PASSWORD to choose your own)');
  } else {
    console.log('  password: from DEMO_STAFF_PASSWORD');
  }
  db.close();
}

module.exports = { seed, wipe };

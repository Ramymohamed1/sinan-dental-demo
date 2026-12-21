'use strict';
const { AppError } = require('../http/errors');

/**
 * FDI numbering, not mirrored: quadrant 1 is the patient's upper right and stays
 * there. 32 permanent teeth, 11-18 / 21-28 / 31-38 / 41-48.
 *
 * This chart is new work in this repository - the built site has no odontogram - so it
 * is meant to be reviewed rather than assumed correct.
 */
const QUADRANTS = [
  { id: 1, labelAr: 'أعلى يمين', row: 'upper' },
  { id: 2, labelAr: 'أعلى شمال', row: 'upper' },
  { id: 4, labelAr: 'تحت يمين', row: 'lower' },
  { id: 3, labelAr: 'تحت شمال', row: 'lower' },
];

const CONDITIONS = [
  { id: 'sound', labelAr: 'سليم' },
  { id: 'caries', labelAr: 'تسوس' },
  { id: 'filled', labelAr: 'حشو' },
  { id: 'crown', labelAr: 'تاج' },
  { id: 'implant', labelAr: 'زرعة' },
  { id: 'rct', labelAr: 'علاج عصب' },
  { id: 'missing', labelAr: 'مخلوع' },
  { id: 'watch', labelAr: 'متابعة' },
];

const SURFACES = ['M', 'O', 'D', 'B', 'L'];

function allTeeth() {
  const teeth = [];
  for (const quadrant of QUADRANTS) {
    for (let n = 1; n <= 8; n += 1) teeth.push(quadrant.id * 10 + n);
  }
  return teeth;
}

const TEETH = allTeeth();

function chartFor(db, patientId) {
  const rows = db.prepare('SELECT * FROM tooth_chart WHERE patient_id = ?').all(patientId);
  const byTooth = new Map(rows.map((r) => [r.tooth, r]));
  return QUADRANTS.map((quadrant) => ({
    ...quadrant,
    teeth: Array.from({ length: 8 }, (_, index) => {
      const number = quadrant.id * 10 + (index + 1);
      const row = byTooth.get(number);
      return {
        tooth: number,
        condition: row ? row.condition : 'sound',
        surfaces: row ? row.surfaces : '',
        note: row ? row.note : null,
        updatedAt: row ? row.updated_at : null,
      };
    }),
  }));
}

function setTooth(db, { patientId, tooth, condition, surfaces = '', note = null, staffId = null, bookingId = null, now = Date.now() }) {
  const number = Number(tooth);
  if (!TEETH.includes(number)) {
    throw new AppError('VALIDATION', { fields: { tooth: 'رقم السن لازم يكون من ترقيم FDI (11-48).' } });
  }
  if (!CONDITIONS.some((c) => c.id === condition)) {
    throw new AppError('VALIDATION', { fields: { condition: 'حالة السن مش معروفة.' } });
  }
  const surfaceList = String(surfaces || '')
    .toUpperCase()
    .split('')
    .filter((s) => SURFACES.includes(s));
  const normalised = SURFACES.filter((s) => surfaceList.includes(s)).join('');

  db.prepare(
    `INSERT INTO tooth_chart (patient_id, tooth, condition, surfaces, note, booking_id, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(patient_id, tooth) DO UPDATE SET
       condition = excluded.condition, surfaces = excluded.surfaces, note = excluded.note,
       booking_id = excluded.booking_id, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  ).run(patientId, number, condition, normalised, note, bookingId, staffId, now);

  return db.prepare('SELECT * FROM tooth_chart WHERE patient_id = ? AND tooth = ?').get(patientId, number);
}

module.exports = { QUADRANTS, CONDITIONS, SURFACES, TEETH, chartFor, setTooth };

-- Sinan dental demo: initial schema.
-- Conventions: money in integer piasters, times in UTC epoch milliseconds.

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by INTEGER
);

CREATE TABLE branches (
  id                      INTEGER PRIMARY KEY,
  slug                    TEXT NOT NULL UNIQUE,
  name_ar                 TEXT NOT NULL,
  address_ar              TEXT NOT NULL,
  landmark_ar             TEXT NOT NULL DEFAULT '',
  floor_note_ar           TEXT NOT NULL DEFAULT '',
  phone                   TEXT NOT NULL,
  is_primary              INTEGER NOT NULL DEFAULT 0,
  last_appointment_local  TEXT NOT NULL DEFAULT '20:30',
  is_active               INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE branch_hours (
  id          INTEGER PRIMARY KEY,
  branch_id   INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  weekday     INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  is_closed   INTEGER NOT NULL DEFAULT 0,
  opens_local TEXT NOT NULL,
  closes_local TEXT NOT NULL,
  UNIQUE (branch_id, weekday)
);

CREATE TABLE doctors (
  id               INTEGER PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name_ar          TEXT NOT NULL,
  specialty_ar     TEXT NOT NULL,
  note_ar          TEXT NOT NULL DEFAULT '',
  years_experience INTEGER,
  is_active        INTEGER NOT NULL DEFAULT 1,
  sort             INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE doctor_branches (
  doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  PRIMARY KEY (doctor_id, branch_id)
);

CREATE TABLE doctor_hours (
  id          INTEGER PRIMARY KEY,
  doctor_id   INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  weekday     INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  is_closed   INTEGER NOT NULL DEFAULT 0,
  opens_local TEXT NOT NULL,
  closes_local TEXT NOT NULL,
  UNIQUE (doctor_id, weekday)
);

CREATE TABLE doctor_time_off (
  id        INTEGER PRIMARY KEY,
  doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  starts_at INTEGER NOT NULL,
  ends_at   INTEGER NOT NULL,
  reason    TEXT
);

CREATE TABLE treatments (
  id                  INTEGER PRIMARY KEY,
  slug                TEXT NOT NULL UNIQUE,
  category_ar         TEXT NOT NULL,
  title_ar            TEXT NOT NULL,
  summary_ar          TEXT NOT NULL DEFAULT '',
  for_whom_ar         TEXT NOT NULL DEFAULT '',
  price_from_piasters INTEGER,
  price_unit_ar       TEXT NOT NULL DEFAULT '',
  time_text_ar        TEXT NOT NULL DEFAULT '',
  branch_note_ar      TEXT NOT NULL DEFAULT '',
  includes_json       TEXT NOT NULL DEFAULT '[]',
  sort                INTEGER NOT NULL DEFAULT 0,
  is_active           INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE treatment_prices (
  id             INTEGER PRIMARY KEY,
  treatment_id   INTEGER NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,
  name_ar        TEXT NOT NULL,
  note_ar        TEXT NOT NULL DEFAULT '',
  price_piasters INTEGER NOT NULL,
  sort           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE services (
  id                INTEGER PRIMARY KEY,
  slug              TEXT NOT NULL UNIQUE,
  title_ar          TEXT NOT NULL,
  note_ar           TEXT NOT NULL DEFAULT '',
  duration_minutes  INTEGER NOT NULL CHECK (duration_minutes > 0),
  price_piasters    INTEGER NOT NULL CHECK (price_piasters >= 0),
  deposit_mode      TEXT CHECK (deposit_mode IN ('percent', 'fixed')),
  deposit_value     INTEGER,
  treatment_id      INTEGER REFERENCES treatments(id),
  is_active         INTEGER NOT NULL DEFAULT 1,
  sort              INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE service_doctors (
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  doctor_id  INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  PRIMARY KEY (service_id, doctor_id)
);

CREATE TABLE patients (
  id         INTEGER PRIMARY KEY,
  phone      TEXT NOT NULL UNIQUE,
  full_name  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE staff (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name_ar       TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','reception','doctor')),
  doctor_id     INTEGER REFERENCES doctors(id),
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL
);

CREATE TABLE bookings (
  id                INTEGER PRIMARY KEY,
  code              TEXT NOT NULL UNIQUE,
  patient_id        INTEGER NOT NULL REFERENCES patients(id),
  service_id        INTEGER NOT NULL REFERENCES services(id),
  doctor_id         INTEGER NOT NULL REFERENCES doctors(id),
  branch_id         INTEGER NOT NULL REFERENCES branches(id),
  starts_at         INTEGER NOT NULL,
  ends_at           INTEGER NOT NULL,
  duration_minutes  INTEGER NOT NULL,
  status            TEXT NOT NULL CHECK (status IN
                      ('HELD','PENDING_DEPOSIT','CONFIRMED','ARRIVED','IN_CHAIR','DONE','EXPIRED','CANCELLED')),
  price_piasters    INTEGER NOT NULL,
  deposit_piasters  INTEGER NOT NULL,
  hold_expires_at   INTEGER,
  hold_extended     INTEGER NOT NULL DEFAULT 0,
  version           INTEGER NOT NULL DEFAULT 1,
  rescheduled_from_id INTEGER REFERENCES bookings(id),
  notes             TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  cancelled_at      INTEGER,
  cancel_reason     TEXT,
  cancelled_by      TEXT CHECK (cancelled_by IN ('patient','staff','system')),
  arrived_at        INTEGER,
  done_at           INTEGER
);

CREATE INDEX ix_bookings_starts ON bookings(starts_at);
CREATE INDEX ix_bookings_status_starts ON bookings(status, starts_at);
CREATE INDEX ix_bookings_patient ON bookings(patient_id);
CREATE INDEX ix_bookings_doctor_day ON bookings(doctor_id, starts_at);

-- One row per slot-grid cell a booking occupies. The partial unique index below is
-- the double-booking guarantee: two active bookings can never share a doctor cell.
CREATE TABLE booking_slots (
  id         INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  doctor_id  INTEGER NOT NULL REFERENCES doctors(id),
  cell_start INTEGER NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('held','confirmed','released'))
);

CREATE UNIQUE INDEX ux_booking_slots_active
  ON booking_slots(doctor_id, cell_start)
  WHERE state IN ('held','confirmed');
CREATE INDEX ix_booking_slots_booking ON booking_slots(booking_id);

CREATE TABLE payments (
  id                   INTEGER PRIMARY KEY,
  booking_id           INTEGER NOT NULL REFERENCES bookings(id),
  provider             TEXT NOT NULL,
  method               TEXT NOT NULL,
  amount_piasters      INTEGER NOT NULL CHECK (amount_piasters > 0),
  status               TEXT NOT NULL CHECK (status IN
                         ('INITIATED','PROCESSING','PAID','FAILED','REFUND_PENDING','REFUNDED')),
  provider_ref         TEXT NOT NULL,
  idempotency_key      TEXT NOT NULL,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  paid_at              INTEGER,
  failed_at            INTEGER,
  verified_via         TEXT CHECK (verified_via IN ('webhook','staff_manual')),
  verified_by_staff_id INTEGER REFERENCES staff(id),
  receipt_number       TEXT,
  manual_reason        TEXT,
  last_callback_json   TEXT
);

CREATE UNIQUE INDEX ux_payments_provider_ref ON payments(provider, provider_ref);
CREATE UNIQUE INDEX ux_payments_idempotency ON payments(idempotency_key);
CREATE UNIQUE INDEX ux_payments_one_active_per_booking
  ON payments(booking_id) WHERE status IN ('INITIATED','PROCESSING','PAID','REFUND_PENDING');

CREATE TABLE refunds (
  id              INTEGER PRIMARY KEY,
  payment_id      INTEGER NOT NULL REFERENCES payments(id),
  booking_id      INTEGER NOT NULL REFERENCES bookings(id),
  amount_piasters INTEGER NOT NULL CHECK (amount_piasters > 0),
  kind            TEXT NOT NULL CHECK (kind IN ('automatic','manual')),
  reason          TEXT,
  actor           TEXT NOT NULL,
  staff_id        INTEGER REFERENCES staff(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at      INTEGER NOT NULL,
  settled_at      INTEGER
);

CREATE INDEX ix_refunds_payment ON refunds(payment_id);

CREATE TABLE booking_events (
  id           INTEGER PRIMARY KEY,
  booking_id   INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  actor        TEXT NOT NULL,
  payload_json TEXT,
  created_at   INTEGER NOT NULL
);

CREATE INDEX ix_booking_events_booking ON booking_events(booking_id, created_at);

CREATE TABLE staff_sessions (
  id           INTEGER PRIMARY KEY,
  staff_id     INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  csrf_token   TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER
);

CREATE TABLE manage_sessions (
  id         INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE patient_intake (
  id              INTEGER PRIMARY KEY,
  booking_id      INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  chief_complaint TEXT,
  conditions_json TEXT NOT NULL DEFAULT '[]',
  allergies       TEXT,
  medications     TEXT,
  smoker          INTEGER,
  pregnant        INTEGER,
  notes           TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE tooth_chart (
  id         INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  tooth      INTEGER NOT NULL CHECK (tooth BETWEEN 11 AND 48),
  condition  TEXT NOT NULL CHECK (condition IN
               ('sound','caries','filled','crown','implant','rct','missing','watch')),
  surfaces   TEXT NOT NULL DEFAULT '',
  note       TEXT,
  booking_id INTEGER REFERENCES bookings(id),
  updated_by INTEGER REFERENCES staff(id),
  updated_at INTEGER NOT NULL,
  UNIQUE (patient_id, tooth)
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  actor_type  TEXT NOT NULL,
  actor_id    TEXT,
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   TEXT,
  meta_json   TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX ix_audit_created ON audit_log(created_at);

-- Request-level idempotency for create-booking and create-payment.
CREATE TABLE idempotency_keys (
  key           TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

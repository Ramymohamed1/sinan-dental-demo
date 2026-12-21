-- Hardening: the contact a patient types stays on the booking until a verified
-- deposit joins it to the patient register; amounts carry their currency; every
-- booking records the moment a cancellation stops being refundable.

ALTER TABLE bookings ADD COLUMN contact_name  TEXT;
ALTER TABLE bookings ADD COLUMN contact_phone TEXT;
ALTER TABLE bookings ADD COLUMN created_ip    TEXT;
ALTER TABLE bookings ADD COLUMN currency      TEXT NOT NULL DEFAULT 'EGP';
ALTER TABLE bookings ADD COLUMN refund_deadline_at INTEGER;

ALTER TABLE payments ADD COLUMN currency TEXT NOT NULL DEFAULT 'EGP';

-- Existing rows: the booking's patient is already verified, so copy the contact.
UPDATE bookings SET contact_name = (SELECT p.full_name FROM patients p WHERE p.id = bookings.patient_id)
 WHERE contact_name IS NULL;
UPDATE bookings SET contact_phone = (SELECT p.phone FROM patients p WHERE p.id = bookings.patient_id)
 WHERE contact_phone IS NULL;

-- Existing rows: derive the refund deadline from the appointment time and the
-- default 24 hour window (times are epoch milliseconds).
UPDATE bookings SET refund_deadline_at = starts_at - 86400000
 WHERE refund_deadline_at IS NULL;

CREATE INDEX ix_bookings_refund_deadline ON bookings(refund_deadline_at);
CREATE INDEX ix_bookings_contact_phone ON bookings(contact_phone);

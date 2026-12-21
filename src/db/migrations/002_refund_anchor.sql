-- The refund window follows the first appointment the patient booked, so moving a
-- booking far into the future cannot be used to turn a late cancellation into a full
-- refund.
ALTER TABLE bookings ADD COLUMN refund_anchor_at INTEGER;
UPDATE bookings SET refund_anchor_at = starts_at WHERE refund_anchor_at IS NULL;

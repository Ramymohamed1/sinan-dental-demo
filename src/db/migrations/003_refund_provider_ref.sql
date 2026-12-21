-- A refund is settled by a provider in a real deployment; keep its reference.
ALTER TABLE refunds ADD COLUMN provider_ref TEXT;

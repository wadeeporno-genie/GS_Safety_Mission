CREATE TABLE hazard_records (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at BIGINT NOT NULL
);
CREATE INDEX hazard_records_updated_at_idx ON hazard_records(updated_at);

-- One record per voluntary submission. UTC day only. No identifiers shared across runs.
CREATE TABLE responses (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL UNIQUE,
  received_day TEXT NOT NULL DEFAULT (date('now')),
  payload TEXT NOT NULL CHECK (json_valid(payload))
);
CREATE INDEX responses_received_day ON responses(received_day);

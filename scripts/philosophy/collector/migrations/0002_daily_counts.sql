-- Derived totals only. One row per UTC day and scoring key, no answer or participant data.
CREATE TABLE daily_counts (
  quiz TEXT NOT NULL,
  day TEXT NOT NULL,
  through_seq INTEGER NOT NULL,
  n INTEGER NOT NULL,
  counts TEXT NOT NULL CHECK (json_valid(counts)),
  PRIMARY KEY (quiz, day)
);

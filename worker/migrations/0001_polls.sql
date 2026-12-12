CREATE TABLE polls (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  options TEXT NOT NULL,
  max_choices INTEGER NOT NULL CHECK (max_choices BETWEEN 1 AND 20),
  ends_at TEXT,
  hide_results INTEGER NOT NULL,
  owner_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed INTEGER NOT NULL DEFAULT 0,
  total_votes INTEGER NOT NULL DEFAULT 0,
  counts TEXT NOT NULL
);

CREATE TABLE ballots (
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  choices TEXT NOT NULL,
  PRIMARY KEY (poll_id, voter_hash)
) WITHOUT ROWID;

-- Update the totals atomically with each accepted ballot. Reading a poll
-- then costs the same whether it has ten voters or ten thousand.
CREATE TRIGGER tally_ballot AFTER INSERT ON ballots
BEGIN
  UPDATE polls
  SET total_votes = total_votes + 1,
      counts = (
        SELECT json_group_array(option.value + (option.key IN (SELECT value FROM json_each(NEW.choices))))
        FROM json_each(polls.counts) AS option
      )
  WHERE id = NEW.poll_id;
END;

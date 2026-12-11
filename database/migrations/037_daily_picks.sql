-- Daily picks: instead of an endless feed, Kairo picks up to 10 people a day for each person
-- (a new set at 19:00 local time) with a short reason why. "Not now" with an optional reason is
-- stored here and tunes the next day's picks; likes still go to the likes table.
-- Additive only: a new table; dropping it removes the picks and nothing else.

CREATE TABLE IF NOT EXISTS daily_picks (
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pick_day DATE NOT NULL,
  pick_user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  position SMALLINT NOT NULL,
  -- Facts the reason is made of (shared interests, same goal, distance): [{kind, ...}].
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- One sentence written by Kairo AI from those facts (null until written, or when AI is off).
  summary TEXT,
  summary_locale TEXT,
  decision TEXT,
  not_now_reason TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pick_day, pick_user_id),
  CONSTRAINT daily_picks_no_self CHECK (user_id <> pick_user_id),
  CONSTRAINT daily_picks_decision_chk CHECK (decision IS NULL OR decision = 'not_now'),
  CONSTRAINT daily_picks_reason_chk CHECK (
    not_now_reason IS NULL OR not_now_reason IN ('type', 'far', 'goal', 'info', 'later')
  )
);

CREATE INDEX IF NOT EXISTS daily_picks_not_now_idx ON daily_picks (user_id, decided_at)
  WHERE decision IS NOT NULL;

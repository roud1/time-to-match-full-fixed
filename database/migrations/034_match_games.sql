-- Games for two inside a regular match chat (the same games as in Blind Date).
-- Additive only: a new table; dropping it removes the feature's data and nothing else.
-- Side "a" is matches.user1_id, side "b" is matches.user2_id. Rows go with the match.

CREATE TABLE IF NOT EXISTS match_game_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  game_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  started_by UUID REFERENCES users (id) ON DELETE SET NULL,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT match_game_status_chk CHECK (status IN ('active', 'completed', 'abandoned'))
);

CREATE INDEX IF NOT EXISTS match_game_match_idx ON match_game_sessions (match_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS match_game_one_active
  ON match_game_sessions (match_id) WHERE status = 'active';

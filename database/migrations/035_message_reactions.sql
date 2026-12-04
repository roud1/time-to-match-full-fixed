-- Reactions to chat messages (one emoji per person per message).
-- Additive only: a new table; dropping it removes reactions and nothing else.
-- Rows go with the message (and with the person who reacted).

CREATE TABLE IF NOT EXISTS match_message_reactions (
  message_id UUID NOT NULL REFERENCES match_messages (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id),
  CONSTRAINT match_message_reactions_emoji_len CHECK (char_length(emoji) BETWEEN 1 AND 16)
);

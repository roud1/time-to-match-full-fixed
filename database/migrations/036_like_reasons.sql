-- What caught someone's eye when they liked a profile (an interest, a photo, "about me", the
-- "little touch" answer) plus an optional short note. Shown to the person who was liked and,
-- after a match, at the top of the chat as the first topic.
-- Additive only: a new nullable column; dropping it removes the reasons and nothing else.

ALTER TABLE likes ADD COLUMN IF NOT EXISTS reason JSONB;

-- After a blind date turned into a match, both people can agree in the regular chat to show
-- each other's photos (when the reveal did not reach 100 % during the date itself).
-- Additive only: two flags per room; when both are true the room's reveal_level becomes 100.

ALTER TABLE blind_date_rooms ADD COLUMN IF NOT EXISTS photo_reveal_a BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE blind_date_rooms ADD COLUMN IF NOT EXISTS photo_reveal_b BOOLEAN NOT NULL DEFAULT false;

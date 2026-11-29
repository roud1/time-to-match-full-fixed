import { getDb } from "@/server/db"

/**
 * Photos after a blind-date match. While the date's reveal stayed below 100 % the photos of both
 * people are hidden in the regular chat too (server/repositories/likes.ts, api/handlers/photos).
 * Each person can agree here; once both agreed, the room's reveal_level becomes 100 and the
 * photos are shown. Nobody's photo is shown without both agreeing.
 */
export type MatchPhotoReveal = {
  /** The match came from a blind date whose photos are still hidden. */
  hidden: boolean
  mine: boolean
  peer: boolean
}

type Row = { user_a: string; reveal_level: number; photo_reveal_a: boolean; photo_reveal_b: boolean }

function toState(row: Row | undefined, userId: string): MatchPhotoReveal | null {
  if (!row) return null
  const iAmA = row.user_a === userId
  return {
    hidden: row.reveal_level < 100,
    mine: iAmA ? row.photo_reveal_a : row.photo_reveal_b,
    peer: iAmA ? row.photo_reveal_b : row.photo_reveal_a,
  }
}

/** null: this match did not come from a blind date of this user. */
export async function setMatchPhotoRevealConsent(
  engineMatchId: string,
  userId: string,
  consent: boolean
): Promise<MatchPhotoReveal | null> {
  const sql = getDb()
  if (!sql) return null
  // Already revealed photos cannot be hidden again (the other person has seen them).
  const [row] = await sql<Row[]>`
    UPDATE blind_date_rooms SET
      photo_reveal_a = CASE WHEN user_a = ${userId}::uuid THEN ${consent} ELSE photo_reveal_a END,
      photo_reveal_b = CASE WHEN user_b = ${userId}::uuid THEN ${consent} ELSE photo_reveal_b END,
      reveal_level = CASE
        WHEN (CASE WHEN user_a = ${userId}::uuid THEN ${consent} ELSE photo_reveal_a END)
         AND (CASE WHEN user_b = ${userId}::uuid THEN ${consent} ELSE photo_reveal_b END)
        THEN 100 ELSE reveal_level END,
      version = version + 1,
      updated_at = now()
    WHERE id = (
      SELECT id FROM blind_date_rooms
      WHERE match_id = ${engineMatchId}::uuid AND (user_a = ${userId}::uuid OR user_b = ${userId}::uuid)
      ORDER BY started_at DESC LIMIT 1
    ) AND reveal_level < 100
    RETURNING user_a, reveal_level, photo_reveal_a, photo_reveal_b
  `
  if (row) return toState(row, userId)
  const [current] = await sql<Row[]>`
    SELECT user_a, reveal_level, photo_reveal_a, photo_reveal_b FROM blind_date_rooms
    WHERE match_id = ${engineMatchId}::uuid AND (user_a = ${userId}::uuid OR user_b = ${userId}::uuid)
    ORDER BY started_at DESC LIMIT 1
  `
  return toState(current, userId)
}

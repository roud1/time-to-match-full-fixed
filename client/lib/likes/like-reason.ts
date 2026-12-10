/**
 * "What caught your eye" attached to a like (shared by the server and the app).
 * Stored in likes.reason (JSONB); never contains anything but these fields.
 */
export type LikeReasonKind = "interest" | "photo" | "about" | "prompt"

export type LikeReason = {
  kind: LikeReasonKind
  /** kind "interest": the interest name as stored on the profile (catalogue name). */
  interest?: string
  /** kind "photo": 0-based index of the photo. */
  photo?: number
  /** Optional short note from the person who liked (no links or contacts). */
  note?: string
}

export const LIKE_NOTE_MAX = 140
export const LIKE_REASON_KINDS: readonly LikeReasonKind[] = ["interest", "photo", "about", "prompt"]

/** Reads a stored reason defensively (null when it is missing or malformed). */
export function readLikeReason(raw: unknown): LikeReason | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const kind = r.kind
  if (typeof kind !== "string" || !LIKE_REASON_KINDS.includes(kind as LikeReasonKind)) return null
  const out: LikeReason = { kind: kind as LikeReasonKind }
  if (kind === "interest") {
    if (typeof r.interest !== "string" || !r.interest.trim()) return null
    out.interest = r.interest.slice(0, 60)
  }
  if (kind === "photo") {
    const n = typeof r.photo === "number" ? r.photo : 0
    out.photo = Number.isInteger(n) && n >= 0 && n < 10 ? n : 0
  }
  if (typeof r.note === "string" && r.note.trim()) out.note = r.note.trim().slice(0, LIKE_NOTE_MAX)
  return out
}

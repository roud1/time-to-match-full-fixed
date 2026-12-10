import { containsContactDetails } from "@/client/lib/contact-details"
import { getInterestsForUsers } from "@/server/repositories/interests"
import { LIKE_NOTE_MAX, type LikeReason } from "@/client/lib/likes/like-reason"
import type { z } from "zod"
import type { likeReasonSchema } from "@/server/validation/discover-swipe"

export type SanitizedLikeReason =
  | { ok: true; reason: LikeReason | null }
  | { ok: false; code: "note_too_long" | "note_contact" }

/**
 * Checks a like's "what caught your eye" against the liked person's profile: an interest must be
 * one of theirs (nothing else can be smuggled in as a label), and the note follows the same rule
 * as blind dates — no links, e-mails, phone numbers or messenger handles before a match.
 */
export async function sanitizeLikeReason(
  raw: z.infer<typeof likeReasonSchema> | null | undefined,
  targetUserId: string
): Promise<SanitizedLikeReason> {
  if (!raw) return { ok: true, reason: null }
  const note = (raw.note ?? "").replace(/\s+/g, " ").trim()
  if (note.length > LIKE_NOTE_MAX) return { ok: false, code: "note_too_long" }
  if (note && containsContactDetails(note)) return { ok: false, code: "note_contact" }

  const reason: LikeReason = { kind: raw.kind }
  if (raw.kind === "interest") {
    const theirs = (await getInterestsForUsers([targetUserId])).get(targetUserId) ?? []
    const wanted = raw.interest?.trim().toLowerCase()
    const found = theirs.find((row) => row.name.toLowerCase() === wanted)
    // An interest they no longer have: keep the like, drop the label.
    if (!found) return { ok: true, reason: note ? { kind: "about", note } : null }
    reason.interest = found.name
  }
  if (raw.kind === "photo") reason.photo = raw.photo ?? 0
  if (note) reason.note = note
  return { ok: true, reason }
}

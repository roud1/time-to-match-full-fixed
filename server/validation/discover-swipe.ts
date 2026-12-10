import { z } from "zod"
import { LIKE_NOTE_MAX } from "@/client/lib/likes/like-reason"

export const likeReasonSchema = z.object({
  kind: z.enum(["interest", "photo", "about", "prompt"]),
  interest: z.string().trim().min(1).max(60).optional(),
  photo: z.number().int().min(0).max(9).optional(),
  note: z.string().max(LIKE_NOTE_MAX * 2).optional(),
})

export const discoverSwipeBodySchema = z.object({
  targetUserId: z.string().uuid(),
  superLike: z.boolean().optional(),
  /** What caught the viewer's eye (optional; likes without it work as before). */
  reason: likeReasonSchema.nullish(),
})

export type DiscoverSwipeBody = z.infer<typeof discoverSwipeBodySchema>

import type { ScoredCandidate } from "@/server/matching/types"
import type { NotNowReason, PickReason } from "@/server/daily-picks/types"

/** How the viewer answered "Not now" in the last two weeks (counts per reason). */
export type NotNowFeedback = Partial<Record<NotNowReason, number>>

export type PickContext = {
  viewerPurpose: string | null
  /** People who liked the viewer and are waiting for an answer. */
  likedViewer: Set<string>
  feedback: NotNowFeedback
}

function realPurpose(p: string | null | undefined): string | null {
  return p && p !== "unknown" ? p : null
}

/**
 * Order of the day's candidates: compatibility first, then what "Not now" taught us —
 * "too far" prefers closer people, "another goal" prefers the same goal, "too little about
 * them" prefers filled-in profiles. People who already liked the viewer come a little earlier.
 */
export function pickScore(c: ScoredCandidate, ctx: PickContext): number {
  let score = c.compatibilityScore
  const far = ctx.feedback.far ?? 0
  const goal = ctx.feedback.goal ?? 0
  const info = ctx.feedback.info ?? 0
  const viewerPurpose = realPurpose(ctx.viewerPurpose)
  if (viewerPurpose && realPurpose(c.purpose) === viewerPurpose) score += 6 + 6 * Math.min(goal, 3)
  if (far > 0 && c.distanceKm != null) score -= Math.min(30, c.distanceKm * 0.5 * Math.min(far, 3))
  if (info > 0) {
    const filled = (c.bio.trim().length >= 40 ? 0.5 : 0) + (c.promptFavorite?.trim() ? 0.5 : 0)
    score += 8 * Math.min(info, 3) * filled
  }
  if (ctx.likedViewer.has(c.id)) score += 12
  return score
}

/** The facts shown under "Why Kairo picked them" (at most three). */
export function pickReasons(c: ScoredCandidate, viewerPurpose: string | null): PickReason[] {
  const reasons: PickReason[] = []
  const common = (c.commonInterests ?? []).map((i) => i.name).slice(0, 3)
  if (common.length > 0) reasons.push({ kind: "interests", names: common })
  const purpose = realPurpose(c.purpose)
  if (purpose && purpose === realPurpose(viewerPurpose)) reasons.push({ kind: "purpose", purpose })
  if (c.distanceKm != null && c.distanceKm <= 15) reasons.push({ kind: "near", km: Math.max(1, Math.round(c.distanceKm)) })
  return reasons
}

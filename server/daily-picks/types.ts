import type { ScoredCandidate } from "@/server/matching/types"

export const DAILY_PICKS_COUNT = 10

/** Facts a pick is explained by (localized on the client; Kairo AI writes a sentence from them). */
export type PickReason =
  | { kind: "interests"; names: string[] }
  | { kind: "purpose"; purpose: string }
  | { kind: "near"; km: number }

export const NOT_NOW_REASONS = ["type", "far", "goal", "info", "later"] as const
export type NotNowReason = (typeof NOT_NOW_REASONS)[number]

export type PickStatus = "new" | "liked" | "matched" | "not_now"

export type DailyPickProfile = Pick<
  ScoredCandidate,
  | "id"
  | "name"
  | "age"
  | "gender"
  | "bio"
  | "location"
  | "distanceKm"
  | "image"
  | "images"
  | "interests"
  | "lat"
  | "lng"
  | "purpose"
  | "commonInterests"
  | "photoVerified"
  | "isDemo"
  | "promptFavorite"
  | "compatibility"
  | "compatibilityScore"
>

export type DailyPick = {
  profile: DailyPickProfile
  reasons: PickReason[]
  /** One sentence from Kairo AI in the viewer's language, or null (the client builds one). */
  summary: string | null
  status: PickStatus
}

export type DailyPicksResult = {
  day: string
  nextAt: string
  total: number
  picks: DailyPick[]
  /** Kairo AI is still writing the reasons: ask again in a few seconds. */
  summariesPending: boolean
}

import type { DiscoverFilters, DiscoverProfile } from "@/client/lib/discover/types"

export type PickReason =
  | { kind: "interests"; names: string[] }
  | { kind: "purpose"; purpose: string }
  | { kind: "near"; km: number }

export type PickStatus = "new" | "liked" | "matched" | "not_now"

export const NOT_NOW_REASONS = ["type", "far", "goal", "info", "later"] as const
export type NotNowReason = (typeof NOT_NOW_REASONS)[number]

export type DailyPick = {
  profile: DiscoverProfile
  reasons: PickReason[]
  summary: string | null
  status: PickStatus
}

export type DailyPicks = {
  day: string
  nextAt: string
  total: number
  picks: DailyPick[]
  summariesPending: boolean
}

function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ""
  } catch {
    return ""
  }
}

/** Today's picks (null when the request failed). */
export async function fetchDailyPicks(
  filters: DiscoverFilters,
  coords: { lat: number; lng: number } | null,
  locale: string
): Promise<DailyPicks | null> {
  const params = new URLSearchParams({ tz: viewerTimeZone(), locale })
  if (filters.purpose) params.set("purpose", filters.purpose)
  if (filters.gender) params.set("gender", filters.gender)
  const ageMin = filters.ageMin ?? filters.minAge
  const ageMax = filters.ageMax ?? filters.maxAge
  if (ageMin != null) params.set("ageMin", String(ageMin))
  if (ageMax != null) params.set("ageMax", String(ageMax))
  if (filters.maxDistance != null) params.set("maxDistance", String(filters.maxDistance))
  if (coords) {
    params.set("lat", String(coords.lat))
    params.set("lng", String(coords.lng))
  }
  try {
    const res = await fetch(`/api/discover/daily?${params.toString()}`, { credentials: "include" })
    if (!res.ok) return null
    return (await res.json()) as DailyPicks
  } catch {
    return null
  }
}

export async function postNotNow(targetUserId: string, reason: NotNowReason | null): Promise<boolean> {
  try {
    const res = await fetch("/api/discover/daily/not-now", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId, reason, tz: viewerTimeZone() || undefined }),
    })
    return res.ok
  } catch {
    return false
  }
}

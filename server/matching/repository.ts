import { getDb } from "@/server/db"
import type { CommonInterest } from "@/client/lib/interests/types"
import type { DiscoverFilters } from "@/client/lib/discover/types"
import type { CandidateProfile } from "@/server/matching/types"
import { getInterestIdsByUser, getInterestsForUsers, type DbInterestRow } from "@/server/repositories/interests"
import { NO_PHOTO_URL, photoRefsArraySql, toPublicPhotoUrls } from "@/server/photos/public-ref"
import { approximateDistanceKm, approximatePosition } from "@/server/geo/fuzz"

type DiscoverCandidateRow = {
  id: string
  name: string
  /** users.profile without the (possibly huge) photo data — see photo_refs. */
  profile: Record<string, unknown>
  /** Stored photo values with data URLs replaced by short markers (server/photos/public-ref). */
  photo_refs: unknown
  purpose: string | null
  gender: string | null
  latitude: number | null
  longitude: number | null
  /** City saved by the location API (profile edit, geolocation) — preferred over the profile JSON. */
  location_city: string | null
  /** users.birth_date (YYYY-MM-DD) — used when the profile JSON has no birthdate. */
  birth_date_text: string | null
  photo_verified: boolean
  last_active_at: Date | null
  activity_score: number
  last_seen_at: Date | null
}

export type ActivitySignals = {
  profileCompleteness: number
  activitySignal: number
  /** 0–1 attractiveness proxy from likes received (30d). */
  likesReceivedSignal: number
}

function readString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined
}

function readGender(profile: Record<string, unknown>, rowGender?: string | null): "male" | "female" {
  if (rowGender === "male" || rowGender === "female") return rowGender
  const g = readString(profile.gender)
  if (g === "male" || g === "female") return g
  return "female"
}

/** True when the stored date of birth says the person is under 18 (never shown to anyone). */
function isMinor(profile: Record<string, unknown>): boolean {
  const birthdate = readString(profile.birthdate)
  if (!birthdate) return false
  const birth = new Date(birthdate)
  if (Number.isNaN(birth.getTime())) return false
  const adult = new Date(birth)
  adult.setFullYear(adult.getFullYear() + 18)
  return adult.getTime() > Date.now()
}

function readAge(profile: Record<string, unknown>): number {
  const birthdate = readString(profile.birthdate)
  if (!birthdate) return 25
  const birth = new Date(birthdate)
  if (Number.isNaN(birth.getTime())) return 25
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const m = today.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--
  return age >= 18 && age <= 99 ? age : 25
}



function readLocation(profile: Record<string, unknown>, locationCity?: string | null): string {
  if (locationCity?.trim()) return locationCity.trim()
  const custom = readString(profile.customCity)
  if (custom) return custom
  const cityId = readString(profile.cityId)
  if (cityId) return cityId
  return "—"
}

function commonBetween(
  viewerRows: { id: number; name: string; emoji: string | null }[],
  candidateRows: { id: number; name: string; emoji: string | null }[]
): CommonInterest[] {
  const candidateIds = new Set(candidateRows.map((r) => r.id))
  return viewerRows
    .filter((r) => candidateIds.has(r.id))
    .map((r) => ({ id: r.id, name: r.name, emoji: r.emoji }))
}

export function computeProfileCompleteness(profile: Record<string, unknown>, interestCount: number): number {
  let score = 0
  if (readString(profile.bio)) score += 0.35
  if (profile.hasPhoto === true) score += 0.35
  if (interestCount >= 3) score += 0.3
  else if (interestCount > 0) score += 0.15
  return Math.min(1, score)
}

export function computeActivitySignal(input: {
  lastActiveAt: Date | null
  lastSeenAt: Date | null
  activityScore: number
  recentSwipes: number
}): number {
  const last = input.lastActiveAt ?? input.lastSeenAt
  let recency = 0.35
  if (last) {
    const hours = (Date.now() - last.getTime()) / (1000 * 60 * 60)
    if (hours <= 1) recency = 1
    else if (hours <= 24) recency = 0.85
    else if (hours <= 72) recency = 0.6
    else if (hours <= 168) recency = 0.4
    else recency = 0.2
  }

  const behavior = Math.min(1, Math.max(0, input.activityScore))
  const swipeBoost = Math.min(0.2, input.recentSwipes / 50)

  return Math.min(1, recency * 0.55 + behavior * 0.35 + swipeBoost)
}

export async function touchUserActivity(userId: string): Promise<void> {
  const db = getDb()
  if (!db) return
  await db`
    UPDATE users SET last_active_at = now() WHERE id = ${userId}
  `
}

export async function listEligibleCandidates(input: {
  viewerId: string
  filters: DiscoverFilters
  cursor?: string | null
  limit?: number
  /**
   * Load exactly these people (daily picks already chosen): people the viewer liked or skipped
   * stay in, everything else (active, photo, blocks, admin-only) still applies.
   */
  onlyIds?: string[]
}): Promise<DiscoverCandidateRow[]> {
  const db = getDb()
  if (!db) return []

  const pageLimit = Math.min(Math.max(input.limit ?? 40, 1), 120)
  const cursor = input.cursor?.trim() || null
  const onlyIds = input.onlyIds ?? null

  return db<DiscoverCandidateRow[]>`
    SELECT
      u.id,
      u.name,
      u.profile - 'photoUrls' - 'photoUrl' AS profile,
      ${db.unsafe(photoRefsArraySql("u"))} AS photo_refs,
      u.purpose,
      u.gender,
      u.latitude,
      u.longitude,
      u.location_city,
      to_char(u.birth_date, 'YYYY-MM-DD') AS birth_date_text,
      u.photo_verified,
      u.last_active_at,
      u.activity_score,
      up.last_seen_at
    FROM users u
    LEFT JOIN user_presence up ON up.user_id = u.id
    WHERE u.id <> ${input.viewerId}
      AND u.is_active = true
      AND COALESCE(u.is_blocked, false) = false
      AND u.profile_expires_at IS NOT NULL
      AND u.profile_expires_at > now()
      -- Only profiles with at least one photo are shown (the app tells people exactly this).
      AND (
        (jsonb_typeof(u.profile->'photoUrls') = 'array' AND jsonb_array_length(u.profile->'photoUrls') > 0)
        OR COALESCE(u.profile->>'photoUrl', '') <> ''
        OR EXISTS (SELECT 1 FROM user_photos up2 WHERE up2.user_id = u.id)
      )
      -- Admin test profiles (server/repositories/admin-test-profile.ts) and the demo / test
      -- profiles of scripts/db-seed-demo.mjs are only shown to admins.
      AND (
        (COALESCE(u.profile->>'adminOnly', 'false') <> 'true' AND COALESCE(u.profile->>'demo', 'false') <> 'true')
        OR EXISTS (SELECT 1 FROM users v WHERE v.id = ${input.viewerId} AND v.role = 'admin')
      )
      AND (${cursor}::uuid IS NULL OR u.id > ${cursor})
      AND (${onlyIds === null} OR u.id = ANY(${onlyIds ?? []}::uuid[]))
      AND (${onlyIds !== null} OR NOT EXISTS (
        SELECT 1 FROM likes l
        WHERE l.from_user = ${input.viewerId} AND l.to_user = u.id
      ))
      AND (${onlyIds !== null} OR NOT EXISTS (
        SELECT 1 FROM discover_passes p
        WHERE p.from_user = ${input.viewerId} AND p.to_user = u.id
      ))
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id = ${input.viewerId} AND b.blocked_id = u.id)
           OR (b.blocker_id = u.id AND b.blocked_id = ${input.viewerId})
      )
    ORDER BY u.id ASC
    LIMIT ${pageLimit}
  `
}

export async function getLikesReceivedCounts(userIds: string[]): Promise<Map<string, number>> {
  const db = getDb()
  const result = new Map<string, number>()
  if (!db || userIds.length === 0) return result

  const rows = await db<{ to_user: string; like_count: number }[]>`
    SELECT to_user, COUNT(*)::int AS like_count
    FROM likes
    WHERE to_user = ANY(${userIds})
      AND created_at > now() - interval '30 days'
    GROUP BY to_user
  `
  for (const row of rows) result.set(row.to_user, row.like_count)
  return result
}

export async function getRecentSwipeCounts(userIds: string[]): Promise<Map<string, number>> {
  const db = getDb()
  const result = new Map<string, number>()
  if (!db || userIds.length === 0) return result

  const rows = await db<{ user_id: string; swipe_count: number }[]>`
    SELECT user_id, COUNT(*)::int AS swipe_count
    FROM (
      SELECT from_user AS user_id FROM likes
      WHERE from_user = ANY(${userIds}) AND created_at > now() - interval '7 days'
      UNION ALL
      SELECT from_user AS user_id FROM discover_passes
      WHERE from_user = ANY(${userIds}) AND created_at > now() - interval '7 days'
    ) s
    GROUP BY user_id
  `

  for (const row of rows) result.set(row.user_id, row.swipe_count)
  return result
}

export async function buildCandidateProfiles(input: {
  viewerId: string
  filters: DiscoverFilters
  viewerLat?: number | null
  viewerLng?: number | null
  cursor?: string | null
  limit?: number
}): Promise<Array<CandidateProfile & ActivitySignals>> {
  // Gender, age and distance are checked below, after the page is read. One page can therefore
  // hold nobody who fits while people who fit come later (the order is by id): keep reading
  // pages until there are enough cards, within a fixed number of pages per request.
  const wanted = Math.min(Math.max(input.limit ?? 40, 1), 120)
  const maxPages = 10
  const result: Array<CandidateProfile & ActivitySignals> = []
  let cursor = input.cursor ?? null
  let viewerInterestRows: DbInterestRow[] | null = null

  for (let page = 0; page < maxPages && result.length < wanted; page++) {
    const rows = await listEligibleCandidates({
      viewerId: input.viewerId,
      filters: input.filters,
      cursor,
      limit: wanted,
    })
    if (rows.length === 0) break
    viewerInterestRows ??= (await getInterestsForUsers([input.viewerId])).get(input.viewerId) ?? []
    result.push(...(await candidatesFromRows(rows, input, viewerInterestRows)))
    if (rows.length < wanted) break
    cursor = rows[rows.length - 1].id
  }

  return result
}

async function candidatesFromRows(
  rows: DiscoverCandidateRow[],
  input: { filters: DiscoverFilters; viewerLat?: number | null; viewerLng?: number | null },
  viewerInterestRows: DbInterestRow[],
): Promise<Array<CandidateProfile & ActivitySignals>> {
  const interestByUser = await getInterestsForUsers(rows.map((r) => r.id))
  const swipeCounts = await getRecentSwipeCounts(rows.map((r) => r.id))
  const likesReceived = await getLikesReceivedCounts(rows.map((r) => r.id))

  const viewerPos =
    input.viewerLat != null &&
    input.viewerLng != null &&
    Number.isFinite(input.viewerLat) &&
    Number.isFinite(input.viewerLng)
      ? { lat: input.viewerLat, lng: input.viewerLng }
      : null

  const maxDistance = input.filters.maxDistance
  const result: Array<CandidateProfile & ActivitySignals> = []

  for (const row of rows) {
    const stored = row.profile ?? {}
    // The date of birth lives in users.birth_date and (for most accounts) also in the profile JSON:
    // without this fallback a person with only the column filled was shown as "25" to everyone.
    const profile =
      readString(stored.birthdate) || !row.birth_date_text ? stored : { ...stored, birthdate: row.birth_date_text }
    if (isMinor(profile)) continue
    const gender = readGender(profile, row.gender)
    const age = readAge(profile)

    if (input.filters.gender && gender !== input.filters.gender) continue
    if (input.filters.purpose && row.purpose !== input.filters.purpose) continue
    // Test profiles (rows that only admins receive) skip the age and distance filters: they are
    // there to check the feed, and an admin's own age range or radius used to hide all of them.
    const testProfile = profile.demo === true || profile.adminOnly === true
    const minAge = input.filters.ageMin ?? input.filters.minAge
    const maxAge = input.filters.ageMax ?? input.filters.maxAge
    if (!testProfile && minAge != null && age < minAge) continue
    if (!testProfile && maxAge != null && age > maxAge) continue

    // Distance filter and shown distance both use the approximate point. Filtering by the real
    // position would leak it: the viewer's position comes from the request, so moving it and the
    // radius step by step and watching who appears would narrow down where someone really is.
    const approx = approximatePosition(row.id, row.latitude, row.longitude)
    const distanceKmVal = approximateDistanceKm(viewerPos, approx)
    if (!testProfile && maxDistance != null && distanceKmVal != null && distanceKmVal > maxDistance) continue

    const candidateRows = interestByUser.get(row.id) ?? []
    const common = commonBetween(viewerInterestRows, candidateRows)
    const photos = toPublicPhotoUrls(row.id, row.photo_refs)
    const bio = readString(profile.bio) ?? ""
    const interestIds = candidateRows.map((r) => r.id)
    const profileCompleteness = computeProfileCompleteness({ ...profile, hasPhoto: photos.length > 0 }, interestIds.length)
    const activitySignal = computeActivitySignal({
      lastActiveAt: row.last_active_at,
      lastSeenAt: row.last_seen_at,
      activityScore: row.activity_score,
      recentSwipes: swipeCounts.get(row.id) ?? 0,
    })
    const received = likesReceived.get(row.id) ?? 0
    const likesReceivedSignal = Math.min(1, received / 20)

    result.push({
      id: row.id,
      name: row.name,
      age,
      gender,
      bio,
      location: readLocation(profile, row.location_city),
      distanceKm: distanceKmVal,
      image: photos[0] ?? NO_PHOTO_URL,
      images: photos,
      interests: candidateRows.map((r) => r.name),
      interestIds,
      lat: approx?.lat ?? null,
      lng: approx?.lng ?? null,
      purpose: row.purpose,
      commonInterests: common.slice(0, 5),
      photoVerified: row.photo_verified ?? false,
      isDemo: profile.demo === true,
      promptFavorite: readString(profile.promptFavorite)?.slice(0, 200) ?? null,
      profileCompleteness,
      activitySignal,
      likesReceivedSignal,
    })
  }

  return result
}

/** Cards for people already picked for the viewer (no gender / age / distance filter, no swipe exclusion). */
export async function loadCandidatesByIds(input: {
  viewerId: string
  ids: string[]
  viewerLat?: number | null
  viewerLng?: number | null
}): Promise<Array<CandidateProfile & ActivitySignals>> {
  if (input.ids.length === 0) return []
  const rows = await listEligibleCandidates({ viewerId: input.viewerId, filters: {}, onlyIds: input.ids, limit: 120 })
  if (rows.length === 0) return []
  const viewerInterestRows = (await getInterestsForUsers([input.viewerId])).get(input.viewerId) ?? []
  return candidatesFromRows(rows, { filters: {}, viewerLat: input.viewerLat, viewerLng: input.viewerLng }, viewerInterestRows)
}

export async function getViewerInterestIds(viewerId: string): Promise<number[]> {
  return getInterestIdsByUser(viewerId)
}

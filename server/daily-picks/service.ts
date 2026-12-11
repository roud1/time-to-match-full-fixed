import type { DiscoverFilters } from "@/client/lib/discover/types"
import type { Locale } from "@/client/lib/i18n/config"
import { getDb } from "@/server/db"
import { scoreCandidateProfiles } from "@/server/matching/compatibility"
import { buildViewerProfile } from "@/server/matching/matching.service"
import { buildCandidateProfiles, loadCandidatesByIds } from "@/server/matching/repository"
import { pickWindow } from "@/server/daily-picks/day"
import { pickReasons, pickScore, type NotNowFeedback } from "@/server/daily-picks/scoring"
import { getAiProvider } from "@/server/ai/provider"
import { summariesRunning, writeSummaries, type SummaryInput } from "@/server/daily-picks/summary"
import {
  DAILY_PICKS_COUNT,
  NOT_NOW_REASONS,
  type DailyPick,
  type DailyPicksResult,
  type NotNowReason,
  type PickReason,
  type PickStatus,
} from "@/server/daily-picks/types"

type PickRow = {
  pick_user_id: string
  position: number
  reasons: PickReason[]
  summary: string | null
  summary_locale: string | null
  decision: string | null
}

async function readPicks(viewerId: string, day: string): Promise<PickRow[]> {
  const db = getDb()
  if (!db) return []
  return db<PickRow[]>`
    SELECT pick_user_id, position, reasons, summary, summary_locale, decision
    FROM daily_picks WHERE user_id = ${viewerId} AND pick_day = ${day}
    ORDER BY position ASC
  `
}

/** "Not now" keeps someone out of the picks for two weeks ("not my type" / "another goal": two months). */
async function recentlyDeclined(viewerId: string): Promise<Set<string>> {
  const db = getDb()
  if (!db) return new Set()
  const rows = await db<{ pick_user_id: string }[]>`
    SELECT DISTINCT pick_user_id FROM daily_picks
    WHERE user_id = ${viewerId} AND decision = 'not_now'
      AND (decided_at > now() - interval '14 days'
        OR (not_now_reason IN ('type', 'goal') AND decided_at > now() - interval '60 days'))
  `
  return new Set(rows.map((r) => r.pick_user_id))
}

async function notNowFeedback(viewerId: string): Promise<NotNowFeedback> {
  const db = getDb()
  if (!db) return {}
  const rows = await db<{ reason: NotNowReason; n: number }[]>`
    SELECT not_now_reason AS reason, count(*)::int AS n FROM daily_picks
    WHERE user_id = ${viewerId} AND decision = 'not_now' AND not_now_reason IS NOT NULL
      AND decided_at > now() - interval '14 days'
    GROUP BY not_now_reason
  `
  return Object.fromEntries(rows.map((r) => [r.reason, r.n]))
}

async function peopleWhoLikedViewer(viewerId: string, ids: string[]): Promise<Set<string>> {
  const db = getDb()
  if (!db || ids.length === 0) return new Set()
  const rows = await db<{ from_user: string }[]>`
    SELECT from_user FROM likes
    WHERE to_user = ${viewerId} AND is_match = false AND from_user = ANY(${ids}::uuid[])
  `
  return new Set(rows.map((r) => r.from_user))
}

/** Adds people to today's set until it holds DAILY_PICKS_COUNT (or nobody else fits). */
async function topUp(input: {
  viewerId: string
  viewerPurpose: string | null
  day: string
  existing: PickRow[]
  filters: DiscoverFilters
  viewerLat: number | null
  viewerLng: number | null
}): Promise<boolean> {
  const db = getDb()
  const missing = DAILY_PICKS_COUNT - input.existing.length
  if (!db || missing <= 0) return false
  const viewer = await buildViewerProfile(input.viewerId, input.viewerLat, input.viewerLng)
  if (!viewer) return false
  const candidates = await buildCandidateProfiles({
    viewerId: input.viewerId,
    filters: input.filters,
    viewerLat: input.viewerLat,
    viewerLng: input.viewerLng,
    limit: 120,
  })
  const taken = new Set(input.existing.map((r) => r.pick_user_id))
  const declined = await recentlyDeclined(input.viewerId)
  const pool = candidates.filter((c) => !taken.has(c.id) && !declined.has(c.id))
  if (pool.length === 0) return false
  const scored = scoreCandidateProfiles(viewer, pool)
  const ctx = {
    viewerPurpose: input.viewerPurpose,
    likedViewer: await peopleWhoLikedViewer(input.viewerId, scored.map((c) => c.id)),
    feedback: await notNowFeedback(input.viewerId),
  }
  const chosen = scored
    .map((c) => ({ c, score: pickScore(c, ctx) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, missing)
  const start = input.existing.reduce((max, r) => Math.max(max, r.position + 1), 0)
  let added = 0
  for (const [i, { c }] of chosen.entries()) {
    try {
      await db`
        INSERT INTO daily_picks (user_id, pick_day, pick_user_id, position, reasons)
        VALUES (${input.viewerId}, ${input.day}, ${c.id}, ${start + i}, ${db.json(pickReasons(c, input.viewerPurpose))})
        ON CONFLICT DO NOTHING
      `
      added++
    } catch (err) {
      // The account was deleted a moment ago (foreign key): leave that person out.
      if ((err as { code?: string })?.code !== "23503") throw err
    }
  }
  return added > 0
}

async function statuses(viewerId: string, ids: string[]): Promise<{ liked: Set<string>; matched: Set<string> }> {
  const db = getDb()
  if (!db || ids.length === 0) return { liked: new Set(), matched: new Set() }
  const liked = await db<{ to_user: string }[]>`
    SELECT to_user FROM likes WHERE from_user = ${viewerId} AND to_user = ANY(${ids}::uuid[])
  `
  const matched = await db<{ peer: string }[]>`
    SELECT CASE WHEN user1_id = ${viewerId} THEN user2_id ELSE user1_id END AS peer
    FROM matches
    WHERE status <> 'expired'
      AND ((user1_id = ${viewerId} AND user2_id = ANY(${ids}::uuid[]))
        OR (user2_id = ${viewerId} AND user1_id = ANY(${ids}::uuid[])))
  `
  return { liked: new Set(liked.map((r) => r.to_user)), matched: new Set(matched.map((r) => r.peer)) }
}

export async function getDailyPicks(input: {
  viewerId: string
  viewerPurpose: string | null
  filters: DiscoverFilters
  viewerLat: number | null
  viewerLng: number | null
  timeZone: string
  locale: Locale
  now?: Date
}): Promise<DailyPicksResult> {
  const { day, nextAt } = pickWindow(input.now ?? new Date(), input.timeZone)
  let rows = await readPicks(input.viewerId, day)
  if (rows.length < DAILY_PICKS_COUNT) {
    const added = await topUp({ ...input, day, existing: rows })
    if (added) rows = await readPicks(input.viewerId, day)
  }

  const ids = rows.map((r) => r.pick_user_id)
  const cards = await loadCandidatesByIds({
    viewerId: input.viewerId,
    ids,
    viewerLat: input.viewerLat,
    viewerLng: input.viewerLng,
  })
  const byId = new Map(cards.map((c) => [c.id, c]))
  const { liked, matched } = await statuses(input.viewerId, ids)

  const picks: DailyPick[] = []
  const missingSummaries: SummaryInput[] = []
  for (const row of rows) {
    const c = byId.get(row.pick_user_id)
    if (!c) continue // deactivated, blocked or hidden since the pick was made
    const status: PickStatus = matched.has(c.id)
      ? "matched"
      : liked.has(c.id)
        ? "liked"
        : row.decision === "not_now"
          ? "not_now"
          : "new"
    const summary = row.summary && row.summary_locale === input.locale ? row.summary : null
    if (!summary) {
      const common = new Set((c.commonInterests ?? []).map((i) => i.name))
      missingSummaries.push({
        pickUserId: c.id,
        gender: c.gender,
        reasons: row.reasons ?? [],
        otherInterests: c.interests.filter((name) => !common.has(name)),
      })
    }
    picks.push({
      profile: {
        id: c.id,
        name: c.name,
        age: c.age,
        gender: c.gender,
        bio: c.bio,
        location: c.location,
        distanceKm: c.distanceKm,
        image: c.image,
        images: c.images,
        interests: c.interests,
        lat: c.lat,
        lng: c.lng,
        purpose: c.purpose,
        commonInterests: c.commonInterests,
        photoVerified: c.photoVerified,
        isDemo: c.isDemo,
        promptFavorite: c.promptFavorite,
        compatibility: 0,
        compatibilityScore: 0,
      },
      reasons: row.reasons ?? [],
      summary,
      status,
    })
  }

  let summariesPending = summariesRunning(input.viewerId, day, input.locale)
  if (!summariesPending && missingSummaries.length > 0 && getAiProvider()) {
    void writeSummaries(input.viewerId, day, input.locale, missingSummaries)
    summariesPending = true
  }

  return { day, nextAt: nextAt.toISOString(), total: DAILY_PICKS_COUNT, picks, summariesPending }
}

export function readNotNowReason(value: unknown): NotNowReason | null {
  return typeof value === "string" && (NOT_NOW_REASONS as readonly string[]).includes(value)
    ? (value as NotNowReason)
    : null
}

/** "Not now" on one of today's picks. False when that person is not in the viewer's set today. */
export async function declinePick(input: {
  viewerId: string
  targetUserId: string
  reason: NotNowReason | null
  timeZone: string
  now?: Date
}): Promise<boolean> {
  const db = getDb()
  if (!db) return false
  const { day } = pickWindow(input.now ?? new Date(), input.timeZone)
  const rows = await db`
    UPDATE daily_picks
    SET decision = 'not_now', not_now_reason = ${input.reason}, decided_at = now()
    WHERE user_id = ${input.viewerId} AND pick_day = ${day} AND pick_user_id = ${input.targetUserId}
    RETURNING 1
  `
  return rows.length > 0
}

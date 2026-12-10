import { getDb } from "@/server/db"
import { checkAndGrantAchievements } from "@/server/gamification/check"
import { matchExpiresAt } from "@/server/match-engine/constants"
import { orderedPair } from "@/server/match-engine/constants"
import { findUserById } from "@/server/repositories/users"
import type { MatchStatus } from "@/server/match-engine/types"
import type { MatchDto } from "@/server/matches/types"
import { bondStatsFromRow } from "@/server/repositories/match-stats"
import { readLikeReason, type LikeReason } from "@/client/lib/likes/like-reason"
import { NO_PHOTO_URL, photoRefsArraySql, primaryPhotoRefSql, toPublicPhotoUrl, toPublicPhotoUrls } from "@/server/photos/public-ref"

export type DbLikeRow = {
  id: string
  from_user: string
  to_user: string
  created_at: Date
  expires_at: Date | null
  is_match: boolean
  is_expired: boolean
  is_frozen: boolean
  match_id: string | null
}

type DbLikeWithBond = DbLikeRow & {
  stat_total_messages: number | null
  stat_prolong_count: number | null
  stat_last_prolonged_at: Date | null
  engine_status: MatchStatus | null
}

function rowToMatch(row: DbLikeWithBond, peerName: string | null): MatchDto {
  const status =
    row.engine_status ??
    (row.is_expired ? "expired" : row.stat_total_messages && row.stat_total_messages > 0 ? "waiting_reply" : "new_match")

  return {
    id: row.id,
    peerUserId: row.to_user,
    peerName,
    expiresAt: (row.expires_at ?? new Date()).toISOString(),
    isFrozen: row.is_frozen,
    isExpired: row.is_expired || status === "expired",
    status,
    bond: bondStatsFromRow(
      row.stat_total_messages != null
        ? {
            total_messages: row.stat_total_messages,
            prolong_count: row.stat_prolong_count ?? 0,
            last_prolonged_at: row.stat_last_prolonged_at,
          }
        : null
    ),
  }
}

export async function findMatchByIdForUser(
  matchId: string,
  userId: string
): Promise<(DbLikeWithBond & { peer_name: string | null }) | null> {
  const db = getDb()
  if (!db) return null

  const rows = await db<
    (DbLikeWithBond & { peer_name: string | null; peer_photo: string | null; peer_age: number | null })[]
  >`
    SELECT
      l.id,
      l.from_user,
      l.to_user,
      l.created_at,
      l.expires_at,
      l.is_match,
      l.is_expired,
      l.is_frozen,
      l.match_id,
      ms.total_messages AS stat_total_messages,
      ms.prolong_count AS stat_prolong_count,
      ms.last_prolonged_at AS stat_last_prolonged_at,
      m.status AS engine_status,
      peer.name AS peer_name,
      -- A match that came from a blind date shows the photo only once the reveal reached 100 %.
      CASE WHEN EXISTS (
        SELECT 1 FROM blind_date_rooms r WHERE r.match_id = l.match_id AND r.reveal_level < 100
      ) THEN NULL
      ELSE ${db.unsafe(primaryPhotoRefSql("peer"))}
      END AS peer_photo,
      date_part('year', age(COALESCE(peer.birth_date,
        CASE WHEN peer.profile->>'birthdate' ~ '^\d{4}-\d{2}-\d{2}' THEN substr(peer.profile->>'birthdate', 1, 10)::date END)))::int AS peer_age
    FROM likes l
    LEFT JOIN users peer ON peer.id = l.to_user
    LEFT JOIN match_stats ms ON ms.match_id = l.id
    LEFT JOIN matches m ON m.id = l.match_id
    WHERE l.id = ${matchId}
      AND l.from_user = ${userId}
      AND l.is_match = true
    LIMIT 1
  `
  return rows[0] ?? null
}

/** Resolve a user's like row when the client passed engine `matches.id` instead of `likes.id`. */
export async function findLikeByEngineMatchIdForUser(
  engineMatchId: string,
  userId: string
): Promise<(DbLikeWithBond & { peer_name: string | null }) | null> {
  const db = getDb()
  if (!db) return null

  const rows = await db<
    (DbLikeWithBond & { peer_name: string | null; peer_photo: string | null; peer_age: number | null })[]
  >`
    SELECT
      l.id,
      l.from_user,
      l.to_user,
      l.created_at,
      l.expires_at,
      l.is_match,
      l.is_expired,
      l.is_frozen,
      l.match_id,
      ms.total_messages AS stat_total_messages,
      ms.prolong_count AS stat_prolong_count,
      ms.last_prolonged_at AS stat_last_prolonged_at,
      m.status AS engine_status,
      peer.name AS peer_name,
      -- A match that came from a blind date shows the photo only once the reveal reached 100 %.
      CASE WHEN EXISTS (
        SELECT 1 FROM blind_date_rooms r WHERE r.match_id = l.match_id AND r.reveal_level < 100
      ) THEN NULL
      ELSE ${db.unsafe(primaryPhotoRefSql("peer"))}
      END AS peer_photo,
      date_part('year', age(COALESCE(peer.birth_date,
        CASE WHEN peer.profile->>'birthdate' ~ '^\d{4}-\d{2}-\d{2}' THEN substr(peer.profile->>'birthdate', 1, 10)::date END)))::int AS peer_age
    FROM likes l
    LEFT JOIN users peer ON peer.id = l.to_user
    LEFT JOIN match_stats ms ON ms.match_id = l.id
    LEFT JOIN matches m ON m.id = l.match_id
    WHERE l.match_id = ${engineMatchId}
      AND l.from_user = ${userId}
      AND l.is_match = true
    LIMIT 1
  `
  return rows[0] ?? null
}

export async function listActiveMatchesForUser(userId: string): Promise<MatchDto[]> {
  const db = getDb()
  if (!db) return []

  // Admin accounts: open matches never run out.
  const { keepAdminMatchesAlive } = await import("@/server/matches/restore")
  await keepAdminMatchesAlive(userId).catch(() => null)

  const rows = await db<
    (DbLikeWithBond & {
      peer_name: string | null
      peer_photo: string | null
      peer_age: number | null
      peer_city: string | null
      peer_gender: string | null
      peer_bio: string | null
      peer_interests: string[] | null
      peer_photo_refs: unknown
      last_message_at: Date | null
      last_message_text: string | null
      last_message_from_peer: boolean
      blind_user_a: string | null
      blind_reveal_level: number | null
      blind_photo_reveal_a: boolean | null
      blind_photo_reveal_b: boolean | null
      reason_mine: unknown
      reason_peer: unknown
    })[]
  >`
    SELECT
      l.id,
      l.from_user,
      l.to_user,
      l.created_at,
      l.expires_at,
      l.is_match,
      l.is_expired,
      l.is_frozen,
      l.match_id,
      ms.total_messages AS stat_total_messages,
      ms.prolong_count AS stat_prolong_count,
      ms.last_prolonged_at AS stat_last_prolonged_at,
      m.status AS engine_status,
      peer.name AS peer_name,
      -- A match that came from a blind date shows the photo only once the reveal reached 100 %.
      CASE WHEN EXISTS (
        SELECT 1 FROM blind_date_rooms r WHERE r.match_id = l.match_id AND r.reveal_level < 100
      ) THEN NULL
      ELSE ${db.unsafe(primaryPhotoRefSql("peer"))}
      END AS peer_photo,
      date_part('year', age(COALESCE(peer.birth_date,
        CASE WHEN peer.profile->>'birthdate' ~ '^\d{4}-\d{2}-\d{2}' THEN substr(peer.profile->>'birthdate', 1, 10)::date END)))::int AS peer_age,
      COALESCE(NULLIF(trim(peer.location_city), ''), NULLIF(trim(peer.profile->>'customCity'), '')) AS peer_city,
      peer.gender AS peer_gender,
      left(COALESCE(NULLIF(trim(peer.bio), ''), NULLIF(trim(peer.profile->>'bio'), '')), 600) AS peer_bio,
      (SELECT array_agg(i.name ORDER BY i.name) FROM user_interests ui JOIN interests i ON i.id = ui.interest_id
        WHERE ui.user_id = peer.id) AS peer_interests,
      -- All photos for the profile sheet; hidden like the main one while a blind date is not revealed.
      CASE WHEN EXISTS (
        SELECT 1 FROM blind_date_rooms r WHERE r.match_id = l.match_id AND r.reveal_level < 100
      ) THEN NULL
      ELSE ${db.unsafe(photoRefsArraySql("peer"))}
      END AS peer_photo_refs,
      lm.created_at AS last_message_at,
      left(lm.body, 140) AS last_message_text,
      (lm.sender_id IS NOT NULL AND lm.sender_id <> ${userId}) AS last_message_from_peer,
      br.user_a AS blind_user_a,
      br.reveal_level AS blind_reveal_level,
      br.photo_reveal_a AS blind_photo_reveal_a,
      br.photo_reveal_b AS blind_photo_reveal_b,
      l.reason AS reason_mine,
      (SELECT back.reason FROM likes back WHERE back.from_user = l.to_user AND back.to_user = l.from_user) AS reason_peer
    FROM likes l
    LEFT JOIN users peer ON peer.id = l.to_user
    LEFT JOIN match_stats ms ON ms.match_id = l.id
    LEFT JOIN matches m ON m.id = l.match_id
    LEFT JOIN LATERAL (
      SELECT mm.created_at, mm.sender_id, mm.body FROM match_messages mm
      WHERE mm.match_id = l.match_id ORDER BY mm.created_at DESC LIMIT 1
    ) lm ON true
    LEFT JOIN LATERAL (
      SELECT r.user_a, r.reveal_level, r.photo_reveal_a, r.photo_reveal_b FROM blind_date_rooms r
      WHERE r.match_id = l.match_id ORDER BY r.started_at DESC LIMIT 1
    ) br ON true
    WHERE l.from_user = ${userId}
      AND l.is_match = true
      AND l.is_expired = false
      AND l.expires_at IS NOT NULL
      AND l.expires_at > now()
      AND NOT COALESCE(peer.is_blocked, false)
      AND (COALESCE(peer.profile->>'demo', 'false') <> 'true'
        OR EXISTS (SELECT 1 FROM users v WHERE v.id = ${userId} AND v.role = 'admin'))
    ORDER BY l.expires_at ASC
  `

  return rows.map((r) => ({
    ...rowToMatch(r, r.peer_name),
    // Inline (data:) photos are served by /api/photos instead of being embedded in the list.
    peerPhoto: toPublicPhotoUrl(r.to_user, 0, r.peer_photo),
    peerAge: r.peer_age != null && r.peer_age >= 18 && r.peer_age < 120 ? r.peer_age : null,
    peerCity: r.peer_city ?? null,
    peerGender: r.peer_gender === "male" || r.peer_gender === "female" ? r.peer_gender : null,
    peerBio: r.peer_bio ?? null,
    peerInterests: r.peer_interests ?? [],
    peerPhotos: (() => {
      const all = toPublicPhotoUrls(r.to_user, r.peer_photo_refs)
      const main = toPublicPhotoUrl(r.to_user, 0, r.peer_photo)
      return all.length > 0 ? all : main ? [main] : []
    })(),
    lastMessageAt: r.last_message_at?.toISOString() ?? null,
    lastMessageText: r.last_message_text ?? null,
    lastMessageFromPeer: r.last_message_from_peer === true,
    likeReasons: (() => {
      const mine = readLikeReason(r.reason_mine)
      const peer = readLikeReason(r.reason_peer)
      return mine || peer ? { mine, peer } : null
    })(),
    blindPhotoReveal:
      r.blind_reveal_level == null
        ? null
        : {
            hidden: r.blind_reveal_level < 100,
            mine: (r.blind_user_a === userId ? r.blind_photo_reveal_a : r.blind_photo_reveal_b) === true,
            peer: (r.blind_user_a === userId ? r.blind_photo_reveal_b : r.blind_photo_reveal_a) === true,
          },
  }))
}

export async function createMutualMatchLikes(input: {
  userA: string
  userB: string
  expiresAt: Date
}): Promise<void> {
  const db = getDb()
  if (!db) return

  const { userA, userB } = input
  const { adminMatchExpiry } = await import("@/server/matches/restore")
  const expiresAt = (await adminMatchExpiry(userA, userB).catch(() => null)) ?? input.expiresAt
  const createdAt = new Date(input.expiresAt.getTime() - 24 * 60 * 60 * 1000)

  // ── Atomic core: both likes + match row ──────────────────────────────────
  // Uses a single transaction so a partial failure (e.g. crash between the
  // two INSERTs) cannot leave one like with is_match=true and no match row.
  //
  // Race-condition safety:
  //   likes PRIMARY KEY (from_user, to_user) → ON CONFLICT … DO UPDATE
  //   matches UNIQUE (user1_id, user2_id)    → ON CONFLICT … DO UPDATE
  //   Both are idempotent; concurrent identical requests converge to one match.
  let engineMatchId: string
  try {
    const result = await db.begin(async (sql) => {
      // INSERT A→B
      await sql`
        INSERT INTO likes (from_user, to_user, expires_at, is_match, is_frozen)
        VALUES (${userA}, ${userB}, ${expiresAt}, true, false)
        ON CONFLICT (from_user, to_user) DO UPDATE SET
          expires_at = EXCLUDED.expires_at,
          is_match   = true,
          is_expired = false
      `

      // INSERT B→A
      await sql`
        INSERT INTO likes (from_user, to_user, expires_at, is_match, is_frozen)
        VALUES (${userB}, ${userA}, ${expiresAt}, true, false)
        ON CONFLICT (from_user, to_user) DO UPDATE SET
          expires_at = EXCLUDED.expires_at,
          is_match   = true,
          is_expired = false
      `

      // CREATE MATCH ROW (ON CONFLICT keeps existing match if already present)
      const { user1Id, user2Id } = orderedPair(userA, userB)
      const rows = await sql<{ id: string }[]>`
        INSERT INTO matches (user1_id, user2_id, created_at, expires_at, status)
        VALUES (${user1Id}, ${user2Id}, ${createdAt}, ${expiresAt}, 'new_match')
        ON CONFLICT (user1_id, user2_id) DO UPDATE SET
          expires_at = CASE
            WHEN matches.status = 'expired' THEN matches.expires_at
            ELSE GREATEST(matches.expires_at, EXCLUDED.expires_at)
          END
        RETURNING id
      `
      const match = rows[0]
      if (!match) throw new Error("Failed to upsert match row")

      // Back-fill match_id on both likes
      await sql`
        UPDATE likes
        SET match_id   = ${match.id},
            expires_at = ${expiresAt},
            is_match   = true,
            is_expired = false
        WHERE (from_user = ${userA} AND to_user = ${userB})
           OR (from_user = ${userB} AND to_user = ${userA})
      `

      return match.id
    })
    engineMatchId = result
  } catch (err) {
    // Transaction rolled back — rethrow so caller knows match wasn't created
    throw err
  }
  // ── End of atomic core ───────────────────────────────────────────────────

  // Side effects run AFTER the commit so the match row is visible to them.
  // They are idempotent and non-critical for data integrity.
  const { integrateMatchCreated } = await import("@/server/engines/integration")
  await integrateMatchCreated(engineMatchId, userA, userB)

  await checkAndGrantAchievements(userA, { event: "match_created", activeMatchesCount: undefined })
  await checkAndGrantAchievements(userB, { event: "match_created", activeMatchesCount: undefined })

  const { scheduleNewMatchNotifications } = await import("@/server/notifications/repository")
  await scheduleNewMatchNotifications(userA, userB)
}

export type RecordLikeResult =
  | { ok: true; liked: true; matched: false }
  | { ok: true; liked: true; matched: true; matchId: string }
  | { ok: false; code: "not_found" | "self" | "blocked" }

export type RecordPassResult =
  | { ok: true; passed: true }
  | { ok: false; code: "not_found" | "self" | "blocked" }

export async function recordLikeForUser(
  fromUserId: string,
  targetUserId: string,
  options?: { isSuper?: boolean; reason?: LikeReason | null }
): Promise<RecordLikeResult> {
  if (fromUserId === targetUserId) return { ok: false, code: "self" }
  const reason = options?.reason ?? null

  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }

  const target = await findUserById(targetUserId)
  if (!target || !target.is_active || target.is_blocked) {
    return { ok: false, code: "not_found" }
  }

  const viewer = await findUserById(fromUserId)
  if (!viewer || viewer.is_blocked) return { ok: false, code: "blocked" }

  const { isEitherBlocked } = await import("@/server/repositories/moderation")
  if (await isEitherBlocked(fromUserId, targetUserId)) {
    return { ok: false, code: "not_found" }
  }

  const existing = await db<{ id: string; is_match: boolean }[]>`
    SELECT id, is_match FROM likes
    WHERE from_user = ${fromUserId} AND to_user = ${targetUserId}
    LIMIT 1
  `
  if (existing[0]?.is_match) {
    return { ok: true, liked: true, matched: true, matchId: existing[0].id }
  }

  await db`
    DELETE FROM discover_passes
    WHERE from_user = ${fromUserId} AND to_user = ${targetUserId}
  `

  const reverse = await db<{ id: string; is_match: boolean }[]>`
    SELECT id, is_match FROM likes
    WHERE from_user = ${targetUserId} AND to_user = ${fromUserId}
    LIMIT 1
  `

  const isMutual = Boolean(reverse[0] && !reverse[0].is_match)

  if (isMutual) {
    const expiresAt = matchExpiresAt()
    await createMutualMatchLikes({ userA: fromUserId, userB: targetUserId, expiresAt })
    if (reason) {
      // The like that completed the match keeps its reason (shown at the top of the chat).
      await db`
        UPDATE likes SET reason = ${db.json(reason)}
        WHERE from_user = ${fromUserId} AND to_user = ${targetUserId}
      `
    }

    const { trackServerEvent } = await import("@/server/analytics/track")
    void trackServerEvent("match", { userId: fromUserId, properties: { peerId: targetUserId } })
    void trackServerEvent("match", { userId: targetUserId, properties: { peerId: fromUserId } })

    const likeRow = await db<{ id: string }[]>`
      SELECT id FROM likes
      WHERE from_user = ${fromUserId} AND to_user = ${targetUserId} AND is_match = true
      LIMIT 1
    `
    const matchId = likeRow[0]?.id
    if (!matchId) return { ok: false, code: "not_found" }
    return { ok: true, liked: true, matched: true, matchId }
  }

  const isSuper = Boolean(options?.isSuper)

  await db`
    INSERT INTO likes (from_user, to_user, is_match, is_frozen, is_expired, is_super, reason)
    VALUES (${fromUserId}, ${targetUserId}, false, false, false, ${isSuper}, ${reason ? db.json(reason) : null})
    ON CONFLICT (from_user, to_user) DO UPDATE SET
      is_match = CASE WHEN likes.is_match THEN true ELSE false END,
      is_expired = false,
      is_super = CASE WHEN ${isSuper} THEN true ELSE likes.is_super END,
      reason = COALESCE(EXCLUDED.reason, likes.reason)
  `

  const { scheduleSomeoneLikedYouNotification } = await import("@/server/notifications/repository")
  await scheduleSomeoneLikedYouNotification(targetUserId, fromUserId)

  return { ok: true, liked: true, matched: false }
}

export type IncomingLikeProfile = {
  userId: string
  name: string
  age: number
  gender: "male" | "female"
  image: string
  location: string
  likedAt: string
  /** What caught their eye (null: a like without a reason). */
  reason: LikeReason | null
}

/** Users who liked the viewer but have no mutual match yet. */
export async function listIncomingLikesForUser(viewerId: string): Promise<IncomingLikeProfile[]> {
  const db = getDb()
  if (!db) return []

  type Row = {
    from_user: string
    name: string
    profile: Record<string, unknown>
    gender: string | null
    created_at: Date
    reason: unknown
  }

  const rows = await db<Row[]>`
    SELECT u.id AS from_user, u.name, u.profile, u.gender, l.created_at, l.reason
    FROM likes l
    INNER JOIN users u ON u.id = l.from_user
    WHERE l.to_user = ${viewerId}
      AND l.is_match = false
      AND l.is_expired = false
      AND u.is_active = true
      AND COALESCE(u.is_blocked, false) = false
      -- Demo / test profiles (scripts/db-seed-demo.mjs) and their likes are for admins only.
      AND (COALESCE(u.profile->>'demo', 'false') <> 'true'
        OR EXISTS (SELECT 1 FROM users v WHERE v.id = ${viewerId} AND v.role = 'admin'))
      AND NOT EXISTS (
        SELECT 1 FROM likes back
        WHERE back.from_user = ${viewerId} AND back.to_user = l.from_user
      )
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id = ${viewerId} AND b.blocked_id = l.from_user)
           OR (b.blocker_id = l.from_user AND b.blocked_id = ${viewerId})
      )
    ORDER BY l.created_at DESC
    LIMIT 50
  `

  return rows.map((row) => {
    const profile = row.profile ?? {}
    const birthdate = typeof profile.birthdate === "string" ? profile.birthdate : null
    let age = 25
    if (birthdate) {
      const birth = new Date(birthdate)
      if (!Number.isNaN(birth.getTime())) {
        const today = new Date()
        age = today.getFullYear() - birth.getFullYear()
        const m = today.getMonth() - birth.getMonth()
        if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--
      }
    }
    const image = firstPublicPhoto(row.from_user, profile)
    const location =
      (typeof profile.customCity === "string" && profile.customCity) ||
      (typeof profile.cityId === "string" && profile.cityId) ||
      "—"
    const gender = row.gender === "male" || row.gender === "female" ? row.gender : "female"

    return {
      userId: row.from_user,
      name: row.name,
      age,
      gender,
      image,
      location,
      likedAt: row.created_at.toISOString(),
      reason: readLikeReason(row.reason),
    }
  })
}

export type IncomingLikeTeaser = {
  userId: string
  image: string
  likedAt: string
  /** What caught their eye, without the note (the note is shown with the person). */
  reason: LikeReason | null
}

/** Blurred FOMO teasers for free users — image only, no PII. */
export async function listIncomingLikeTeasers(
  viewerId: string,
  limit = 8
): Promise<IncomingLikeTeaser[]> {
  const db = getDb()
  if (!db) return []

  type Row = {
    from_user: string
    profile: Record<string, unknown>
    created_at: Date
    reason: unknown
  }

  const rows = await db<Row[]>`
    SELECT u.id AS from_user, u.profile, l.created_at, l.reason
    FROM likes l
    INNER JOIN users u ON u.id = l.from_user
    WHERE l.to_user = ${viewerId}
      AND l.is_match = false
      AND l.is_expired = false
      AND u.is_active = true
      AND COALESCE(u.is_blocked, false) = false
      -- Demo / test profiles (scripts/db-seed-demo.mjs) and their likes are for admins only.
      AND (COALESCE(u.profile->>'demo', 'false') <> 'true'
        OR EXISTS (SELECT 1 FROM users v WHERE v.id = ${viewerId} AND v.role = 'admin'))
      AND NOT EXISTS (
        SELECT 1 FROM likes back
        WHERE back.from_user = ${viewerId} AND back.to_user = l.from_user
      )
    ORDER BY l.created_at DESC
    LIMIT ${limit}
  `

  return rows.map((row) => {
    const profile = row.profile ?? {}
    const image = firstPublicPhoto(row.from_user, profile)
    const reason = readLikeReason(row.reason)
    if (reason) delete reason.note
    return {
      userId: row.from_user,
      image,
      likedAt: row.created_at.toISOString(),
      reason,
    }
  })
}

/** First photo of `userId` as a public URL, or the bundled "no photo" picture. */
function firstPublicPhoto(userId: string, profile: Record<string, unknown>): string {
  const urls = Array.isArray(profile.photoUrls) ? profile.photoUrls : []
  return toPublicPhotoUrl(userId, 0, urls[0] ?? profile.photoUrl) ?? NO_PHOTO_URL
}

export async function countIncomingLikesForUser(viewerId: string): Promise<number> {
  const db = getDb()
  if (!db) return 0
  const rows = await db<{ count: string }[]>`
    SELECT COUNT(*)::text AS count
    FROM likes l
    INNER JOIN users u ON u.id = l.from_user
    WHERE l.to_user = ${viewerId}
      AND l.is_match = false
      AND l.is_expired = false
      AND u.is_active = true
      AND COALESCE(u.is_blocked, false) = false
      -- Demo / test profiles (scripts/db-seed-demo.mjs) and their likes are for admins only.
      AND (COALESCE(u.profile->>'demo', 'false') <> 'true'
        OR EXISTS (SELECT 1 FROM users v WHERE v.id = ${viewerId} AND v.role = 'admin'))
      AND NOT EXISTS (
        SELECT 1 FROM likes back
        WHERE back.from_user = ${viewerId} AND back.to_user = l.from_user
      )
  `
  return Number.parseInt(rows[0]?.count ?? "0", 10)
}

export async function recordPassForUser(
  fromUserId: string,
  targetUserId: string
): Promise<RecordPassResult> {
  if (fromUserId === targetUserId) return { ok: false, code: "self" }

  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }

  const target = await findUserById(targetUserId)
  if (!target || !target.is_active || target.is_blocked) {
    return { ok: false, code: "not_found" }
  }

  const viewer = await findUserById(fromUserId)
  if (!viewer || viewer.is_blocked) return { ok: false, code: "blocked" }

  await db`
    INSERT INTO discover_passes (from_user, to_user)
    VALUES (${fromUserId}, ${targetUserId})
    ON CONFLICT (from_user, to_user) DO NOTHING
  `

  await db`
    DELETE FROM likes
    WHERE from_user = ${fromUserId}
      AND to_user = ${targetUserId}
      AND is_match = false
  `

  return { ok: true, passed: true }
}

export type UndoPassResult =
  | { ok: true }
  | { ok: false; code: "not_found" | "self" | "blocked" | "nothing_to_rewind" }

/** Premium rewind — remove a discover pass so the profile can appear again. */
export async function undoDiscoverPass(
  fromUserId: string,
  targetUserId: string
): Promise<UndoPassResult> {
  if (fromUserId === targetUserId) return { ok: false, code: "self" }

  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }

  const viewer = await findUserById(fromUserId)
  if (!viewer || viewer.is_blocked) return { ok: false, code: "blocked" }

  const target = await findUserById(targetUserId)
  if (!target) return { ok: false, code: "not_found" }

  const removed = await db<{ n: number }[]>`
    DELETE FROM discover_passes
    WHERE from_user = ${fromUserId} AND to_user = ${targetUserId}
    RETURNING 1 AS n
  `

  if (!removed.length) return { ok: false, code: "nothing_to_rewind" }
  return { ok: true }
}

export type FreezeMatchResult =
  | { ok: true; match: MatchDto; usedPaid: boolean }
  | { ok: false; code: "not_found" | "expired" | "no_freezes" }

const FREEZE_COOLDOWN_MS = 24 * 60 * 60 * 1000

function hasFreeFreezeAvailable(lastFreezeAt: Date | null): boolean {
  if (!lastFreezeAt) return true
  return Date.now() - lastFreezeAt.getTime() >= FREEZE_COOLDOWN_MS
}

async function extendMatchExpiry(
  db: NonNullable<ReturnType<typeof getDb>>,
  userId: string,
  peerId: string,
  setFrozen: boolean
) {
  const nextExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000)

  await db`
    UPDATE likes
    SET
      expires_at = ${nextExpiry},
      is_frozen = CASE WHEN ${setFrozen} THEN true ELSE is_frozen END,
      is_expired = false
    WHERE is_match = true
      AND (
        (from_user = ${userId} AND to_user = ${peerId})
        OR (from_user = ${peerId} AND to_user = ${userId})
      )
  `

  const link = await db<{ match_id: string | null }[]>`
    SELECT match_id FROM likes
    WHERE from_user = ${userId} AND to_user = ${peerId} AND is_match = true
    LIMIT 1
  `
  const matchId = link[0]?.match_id
  if (matchId) {
    const { syncMatchExpiry } = await import("@/server/match-engine/repository")
    await syncMatchExpiry(matchId, nextExpiry, true)
  }
}

export async function freezeMatchForUser(
  matchId: string,
  userId: string
): Promise<FreezeMatchResult> {
  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }

  const like = await findMatchByIdForUser(matchId, userId)
  if (!like) return { ok: false, code: "not_found" }
  if (like.is_expired) return { ok: false, code: "expired" }
  if (!like.expires_at || like.expires_at <= new Date()) {
    return { ok: false, code: "expired" }
  }

  const userRows = await db<{ last_freeze_at: Date | null; freeze_balance: number }[]>`
    SELECT last_freeze_at, freeze_balance FROM users WHERE id = ${userId} LIMIT 1
  `
  const wallet = userRows[0]
  if (!wallet) return { ok: false, code: "not_found" }

  const peerId = like.to_user
  // Admin accounts: freezes are always free.
  const { isAdminUser } = await import("@/server/auth/admin")
  if (await isAdminUser(userId)) {
    await extendMatchExpiry(db, userId, peerId, !like.is_frozen)
    const frozen = await findMatchByIdForUser(matchId, userId)
    if (!frozen) return { ok: false, code: "not_found" }
    return { ok: true, match: rowToMatch(frozen, frozen.peer_name), usedPaid: false }
  }
  const freeAvailable = !like.is_frozen && hasFreeFreezeAvailable(wallet.last_freeze_at)

  if (freeAvailable) {
    await extendMatchExpiry(db, userId, peerId, true)
    await db`UPDATE users SET last_freeze_at = now() WHERE id = ${userId}`
  } else if (wallet.freeze_balance > 0) {
    const deducted = await db<{ freeze_balance: number }[]>`
      UPDATE users
      SET freeze_balance = freeze_balance - 1
      WHERE id = ${userId} AND freeze_balance > 0
      RETURNING freeze_balance
    `
    if (!deducted.length) {
      return { ok: false, code: "no_freezes" }
    }
    await extendMatchExpiry(db, userId, peerId, !like.is_frozen)
  } else {
    return { ok: false, code: "no_freezes" }
  }

  const updated = await findMatchByIdForUser(matchId, userId)
  if (!updated) return { ok: false, code: "not_found" }

  return {
    ok: true,
    match: rowToMatch(updated, updated.peer_name),
    usedPaid: !freeAvailable,
  }
}

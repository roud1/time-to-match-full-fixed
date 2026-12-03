import { getDb } from "@/server/db"

export type ReportReason =
  | "harassment"
  | "spam"
  | "fake"
  | "inappropriate"
  | "other"

const REASON_MAP: Record<string, ReportReason> = {
  trustReportHarassment: "harassment",
  trustReportSpam: "spam",
  trustReportFake: "fake",
  trustReportInappropriate: "inappropriate",
  trustReportOther: "other",
}

export function mapReportReasonKey(reasonKey: string): ReportReason {
  return REASON_MAP[reasonKey] ?? "other"
}

export async function submitUserReport(input: {
  reporterId: string
  reportedUserId: string
  reasonKey: string
  comment?: string | null
}): Promise<boolean> {
  const db = getDb()
  if (!db) return false
  if (input.reporterId === input.reportedUserId) return false

  const reason = mapReportReasonKey(input.reasonKey)
  await db`
    INSERT INTO reports (reporter_id, reported_user_id, reason, comment, status)
    VALUES (${input.reporterId}, ${input.reportedUserId}, ${reason}, ${input.comment ?? null}, 'pending')
  `
  return true
}

export async function blockUserPair(blockerId: string, blockedId: string): Promise<boolean> {
  const db = getDb()
  if (!db) return false
  if (blockerId === blockedId) return false

  await db`
    INSERT INTO user_blocks (blocker_id, blocked_id)
    VALUES (${blockerId}, ${blockedId})
    ON CONFLICT DO NOTHING
  `

  await db`
    UPDATE likes
    SET is_expired = true
    WHERE is_match = true
      AND is_expired = false
      AND (
        (from_user = ${blockerId} AND to_user = ${blockedId})
        OR (from_user = ${blockedId} AND to_user = ${blockerId})
      )
  `

  await db`
    UPDATE matches m
    SET status = 'expired', expired_at = COALESCE(m.expired_at, now()), urgency_level = 'expired'
    FROM likes l
    WHERE l.match_id = m.id
      AND l.is_match = true
      AND m.status <> 'expired'
      AND (
        (l.from_user = ${blockerId} AND l.to_user = ${blockedId})
        OR (l.from_user = ${blockedId} AND l.to_user = ${blockerId})
      )
  `

  return true
}

export async function unblockUserPair(blockerId: string, blockedId: string): Promise<boolean> {
  const db = getDb()
  if (!db) return false

  const rows = await db<{ blocker_id: string }[]>`
    DELETE FROM user_blocks
    WHERE blocker_id = ${blockerId} AND blocked_id = ${blockedId}
    RETURNING blocker_id
  `
  return rows.length > 0
}

export async function listBlockedUserIds(viewerId: string): Promise<string[]> {
  const db = getDb()
  if (!db) return []

  const rows = await db<{ blocked_id: string }[]>`
    SELECT blocked_id FROM user_blocks WHERE blocker_id = ${viewerId}
  `
  return rows.map((r) => r.blocked_id)
}

export async function listPendingReports(limit = 50, view: "pending" | "closed" = "pending"): Promise<
  {
    id: string
    reporterId: string
    reportedUserId: string
    reason: ReportReason
    comment: string | null
    status: string
    createdAt: Date
    reporterName: string | null
    reportedName: string | null
    reportedBlocked: boolean
    reportedReportCount: number
    adminNotes: string | null
  }[]
> {
  const db = getDb()
  if (!db) return []

  const rows = await db<
    {
      id: string
      reporter_id: string
      reported_user_id: string
      reason: ReportReason
      comment: string | null
      status: string
      created_at: Date
      reporter_name: string | null
      reported_name: string | null
      reported_blocked: boolean | null
      reported_report_count: number
      admin_notes: string | null
    }[]
  >`
    SELECT
      r.id,
      r.reporter_id,
      r.reported_user_id,
      r.reason,
      r.comment,
      r.status,
      r.created_at,
      reporter.name AS reporter_name,
      reported.name AS reported_name,
      reported.is_blocked AS reported_blocked,
      r.admin_notes,
      (SELECT count(*)::int FROM reports x WHERE x.reported_user_id = r.reported_user_id) AS reported_report_count
    FROM reports r
    LEFT JOIN users reporter ON reporter.id = r.reporter_id
    LEFT JOIN users reported ON reported.id = r.reported_user_id
    WHERE ${view === "pending" ? db`r.status = 'pending'` : db`r.status <> 'pending'`}
    ORDER BY ${view === "pending" ? db`r.created_at ASC` : db`r.updated_at DESC`}
    LIMIT ${limit}
  `

  return rows.map((r) => ({
    id: r.id,
    reporterId: r.reporter_id,
    reportedUserId: r.reported_user_id,
    reason: r.reason,
    comment: r.comment,
    status: r.status,
    createdAt: r.created_at,
    reporterName: r.reporter_name,
    reportedName: r.reported_name,
    reportedBlocked: Boolean(r.reported_blocked),
    reportedReportCount: r.reported_report_count,
    adminNotes: r.admin_notes,
  }))
}

export type AdminReportAction = "resolve" | "dismiss" | "ban" | "unban"

/**
 * What an admin does with a report: close it ("resolve": action taken / "dismiss": nothing wrong),
 * or ban the reported account (also closes it as resolved). "unban" lifts a ban. A ban signs the
 * account out everywhere (refresh tokens revoked), stops logins and hides it from discover,
 * likes and other people's chats; matches are kept so an unban restores them.
 */
export async function applyReportAction(input: {
  reportId: string
  action: AdminReportAction
  note?: string | null
}): Promise<{ ok: true; status: string; reportedBlocked: boolean } | { ok: false; code: "not_found" | "no_user" }> {
  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }
  const note = input.note?.trim().slice(0, 500) || null

  return db.begin(async (tx) => {
    const [report] = await tx<{ id: string; reported_user_id: string | null; reason: string }[]>`
      SELECT id, reported_user_id, reason FROM reports WHERE id = ${input.reportId} FOR UPDATE
    `
    if (!report) return { ok: false as const, code: "not_found" as const }
    const userId = report.reported_user_id

    if ((input.action === "ban" || input.action === "unban") && !userId) {
      return { ok: false as const, code: "no_user" as const }
    }

    if (input.action === "ban" && userId) {
      await tx`
        UPDATE users SET is_blocked = true, blocked_at = now(),
          block_reason = ${`report:${report.reason}`}
        WHERE id = ${userId}
      `
      await tx`UPDATE user_refresh_tokens SET revoked_at = now() WHERE user_id = ${userId} AND revoked_at IS NULL`
    } else if (input.action === "unban" && userId) {
      await tx`UPDATE users SET is_blocked = false, blocked_at = NULL, block_reason = NULL WHERE id = ${userId}`
    }

    const status = input.action === "dismiss" ? "dismissed" : input.action === "unban" ? "reviewed" : "resolved"
    await tx`
      UPDATE reports SET status = ${status},
        admin_notes = COALESCE(${note}, admin_notes)
      WHERE id = ${report.id}
    `
    const [u] = userId
      ? await tx<{ is_blocked: boolean }[]>`SELECT COALESCE(is_blocked, false) AS is_blocked FROM users WHERE id = ${userId}`
      : []
    return { ok: true as const, status, reportedBlocked: Boolean(u?.is_blocked) }
  })
}

export async function isEitherBlocked(userA: string, userB: string): Promise<boolean> {
  const db = getDb()
  if (!db) return false

  const rows = await db<{ one: number }[]>`
    SELECT 1 AS one FROM user_blocks
    WHERE (blocker_id = ${userA} AND blocked_id = ${userB})
       OR (blocker_id = ${userB} AND blocked_id = ${userA})
    LIMIT 1
  `
  return rows.length > 0
}

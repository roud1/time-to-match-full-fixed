import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { jsonError, jsonFromZodError, jsonOk, withCors } from "@/server/http"
import { checkRateLimit } from "@/server/rate-limit"
import { readTimeZone } from "@/server/daily-picks/day"
import { declinePick } from "@/server/daily-picks/service"
import { NOT_NOW_REASONS } from "@/server/daily-picks/types"

export const runtime = "nodejs"

const bodySchema = z.object({
  targetUserId: z.string().uuid(),
  reason: z.enum(NOT_NOW_REASONS).nullish(),
  tz: z.string().max(64).optional(),
})

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** POST /api/discover/daily/not-now — "Not now" on one of today's picks, with an optional reason. */
export async function POST(request: Request) {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  const session = await getSessionFromRequest()
  if (!session) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "No session" }))
  }
  const rl = await checkRateLimit(`discover-daily-not-now:${session.sub}`, 60, 60 * 1000)
  if (!rl.ok) {
    return withCors(
      request,
      jsonError(429, { error: "rate_limited", message: "Too many requests" }, { headers: { "Retry-After": String(rl.retryAfterSec) } })
    )
  }
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Expected JSON body" }))
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) return withCors(request, jsonFromZodError(parsed.error))
  const ok = await declinePick({
    viewerId: session.sub,
    targetUserId: parsed.data.targetUserId,
    reason: parsed.data.reason ?? null,
    timeZone: readTimeZone(parsed.data.tz),
  })
  if (!ok) {
    return withCors(request, jsonError(404, { error: "not_in_picks", message: "This person is not in today's picks" }))
  }
  return withCors(request, jsonOk({ ok: true }))
}

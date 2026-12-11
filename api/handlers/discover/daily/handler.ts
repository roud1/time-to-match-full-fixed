import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { checkRateLimit } from "@/server/rate-limit"
import { findUserById } from "@/server/repositories/users"
import { discoverFiltersFromQuery } from "@/server/matching/discover-filters"
import { readTimeZone } from "@/server/daily-picks/day"
import { getDailyPicks } from "@/server/daily-picks/service"
import { readLocale } from "@/server/daily-picks/summary"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

function readCoord(value: string | null, fallback: number | null): number | null {
  const n = value != null && value !== "" ? Number(value) : fallback
  return n != null && Number.isFinite(n) ? n : null
}

/**
 * GET /api/discover/daily?tz=Europe/Kyiv&locale=uk[&filters, lat, lng] — today's picks (up to 10,
 * a new set at 19:00 in `tz`), each with the facts behind it and, once written, a sentence from
 * Kairo AI. The same filters as /api/discover apply when the set is made.
 */
export async function GET(request: Request) {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  const session = await getSessionFromRequest()
  if (!session) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "No session" }))
  }
  const rl = await checkRateLimit(`discover-daily:${session.sub}`, 60, 60 * 1000)
  if (!rl.ok) {
    return withCors(
      request,
      jsonError(429, { error: "rate_limited", message: "Too many requests" }, { headers: { "Retry-After": String(rl.retryAfterSec) } })
    )
  }
  const user = await findUserById(session.sub)
  if (!user) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "User not found" }))
  }
  const { searchParams } = new URL(request.url)
  const result = await getDailyPicks({
    viewerId: session.sub,
    viewerPurpose: user.purpose ?? null,
    filters: discoverFiltersFromQuery(user, searchParams),
    viewerLat: readCoord(searchParams.get("lat"), user.latitude),
    viewerLng: readCoord(searchParams.get("lng"), user.longitude),
    timeZone: readTimeZone(searchParams.get("tz")),
    locale: readLocale(searchParams.get("locale")),
  })
  return withCors(request, jsonOk(result))
}

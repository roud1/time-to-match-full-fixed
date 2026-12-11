import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { findUserById } from "@/server/repositories/users"
import { matchingService } from "@/server/matching"
import { discoverFiltersFromQuery, parseIntParam } from "@/server/matching/discover-filters"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

export async function GET(request: Request) {
  const env = getServerEnv()
  if (!env.isDatabaseConfigured) {
    return withCors(request, jsonOk({ profiles: [] }))
  }

  const session = await getSessionFromRequest()
  if (!session) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "No session" }))
  }

  const user = await findUserById(session.sub)
  if (!user) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "User not found" }))
  }

  const { searchParams } = new URL(request.url)
  const filters = discoverFiltersFromQuery(user, searchParams)

  const latParam = searchParams.get("lat")
  const lngParam = searchParams.get("lng")
  const viewerLat =
    latParam != null && latParam !== ""
      ? Number(latParam)
      : user.latitude
  const viewerLng =
    lngParam != null && lngParam !== ""
      ? Number(lngParam)
      : user.longitude

  const profiles = await matchingService.getDiscoverFeed({
    viewerId: session.sub,
    filters,
    viewerLat: Number.isFinite(viewerLat) ? viewerLat : null,
    viewerLng: Number.isFinite(viewerLng) ? viewerLng : null,
    cursor: searchParams.get("cursor"),
    limit: parseIntParam(searchParams.get("limit")),
  })

  const nextCursor = profiles.length > 0 ? profiles[profiles.length - 1]?.id ?? null : null

  return withCors(request, jsonOk({ profiles, nextCursor }))
}

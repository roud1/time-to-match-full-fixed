import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { isValidMatchRouteId, resolveMatchRouteId } from "@/server/matches/resolve-id"
import { setMatchPhotoRevealConsent } from "@/server/blind-date/photo-reveal"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

const bodySchema = z.object({ consent: z.boolean() })

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** POST /api/matches/:id/reveal-photo { consent } — agree (or take back) to show photos after a blind-date match. */
export async function POST(request: Request, context: RouteContext) {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  const session = await getSessionFromRequest()
  if (!session) {
    return withCors(request, jsonError(401, { error: "unauthenticated", message: "No session" }))
  }
  const { id } = await context.params
  if (!isValidMatchRouteId(id)) {
    return withCors(request, jsonError(400, { error: "invalid_id", message: "Match id required" }))
  }
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Expected JSON" }))
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return withCors(request, jsonError(400, { error: "invalid_body", message: "consent (boolean) required" }))
  }
  const resolved = await resolveMatchRouteId(id, session.sub)
  if (!resolved?.engineMatchId) {
    return withCors(request, jsonError(404, { error: "not_found", message: "Match not found" }))
  }
  const state = await setMatchPhotoRevealConsent(resolved.engineMatchId, session.sub, parsed.data.consent)
  if (!state) {
    return withCors(request, jsonError(404, { error: "not_blind_date", message: "This match did not come from a blind date" }))
  }
  return withCors(request, jsonOk(state))
}

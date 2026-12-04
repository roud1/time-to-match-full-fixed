import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { jsonError, jsonFromZodError, jsonOk, withCors } from "@/server/http"
import { setMessageReaction } from "@/server/match-engine/reactions"
import { isValidMatchRouteId, resolveMatchRouteId } from "@/server/matches/resolve-id"
import { publishMessageEvent } from "@/server/realtime/broadcast"
import { isMessageReaction } from "@/shared/types/reactions"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

const bodySchema = z.object({
  messageId: z.string().uuid(),
  /** One of MESSAGE_REACTIONS, or null to remove the reaction. */
  emoji: z.string().refine(isMessageReaction, "unknown_reaction").nullable(),
})

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** POST /api/matches/:id/reaction — put or remove my reaction on the other person's message. */
export async function POST(request: Request, context: RouteContext) {
  const env = getServerEnv()
  if (!env.isDatabaseConfigured) {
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
  const resolved = await resolveMatchRouteId(id, session.sub)
  if (!resolved) {
    return withCors(request, jsonError(404, { error: "not_found", message: "Match not found" }))
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Expected JSON body" }))
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return withCors(request, jsonFromZodError(parsed.error))

  const result = await setMessageReaction({
    likeId: resolved.likeId,
    userId: session.sub,
    messageId: parsed.data.messageId,
    emoji: parsed.data.emoji as Parameters<typeof setMessageReaction>[0]["emoji"],
  })
  if (!result.ok) {
    const status = result.code === "expired" ? 410 : result.code === "own_message" ? 400 : 404
    return withCors(request, jsonError(status, { error: result.code, message: result.code }))
  }
  // The other person's open chat refreshes and shows the reaction.
  void publishMessageEvent({ matchId: resolved.likeId, userId: session.sub })
  return withCors(request, jsonOk({ messageId: parsed.data.messageId, emoji: result.emoji }))
}

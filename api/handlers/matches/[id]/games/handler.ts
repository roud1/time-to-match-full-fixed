import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { requireAuth } from "@/server/auth/require-auth"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { checkRateLimit } from "@/server/rate-limit"
import { isValidMatchRouteId, resolveMatchRouteId } from "@/server/matches/resolve-id"
import { isChatGameKey, type GameKey } from "@/server/blind-date/games/catalog"
import {
  answerMatchGame,
  endMatchGame,
  matchGamesSnapshot,
  skipMatchGameRound,
  startMatchGame,
  type MatchGameError,
} from "@/server/match-games/service"

/**
 * Games for two in a match chat.
 *   GET  /api/matches/:id/games         — snapshot (active / last game, played games)
 *   POST /api/matches/:id/games         — { game, category? } start
 *   POST /api/matches/:id/games/answer  — { sessionId, round, answer }
 *   POST /api/matches/:id/games/skip    — { sessionId, round }
 *   POST /api/matches/:id/games/end     — { sessionId }
 * Every successful POST answers with the new snapshot.
 */

export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

const STATUS: Record<MatchGameError, number> = {
  not_found: 404,
  match_expired: 409,
  game_active: 409,
  premium_required: 402,
  wrong_round: 409,
  already_answered: 409,
  not_your_turn: 409,
  invalid_answer: 400,
  contact_details: 400,
  too_long: 400,
  empty: 400,
}

const startSchema = z.object({
  game: z.string().max(40).refine(isChatGameKey),
  category: z.string().max(20).optional(),
  /** The starter's app language: AI questions are written in it (and the other person's). */
  locale: z.string().max(10).optional(),
})
const answerSchema = z.object({
  sessionId: z.string().uuid(),
  round: z.number().int().min(0).max(50),
  answer: z.object({
    choice: z.number().int().optional(),
    guess: z.number().int().optional(),
    text: z.string().max(1000).optional(),
    statements: z.array(z.string().max(500)).max(3).optional(),
    lie: z.number().int().optional(),
  }),
})
const skipSchema = z.object({ sessionId: z.string().uuid(), round: z.number().int().min(0).max(50) })
const endSchema = z.object({ sessionId: z.string().uuid() })

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

type Guard = { ok: true; userId: string; matchId: string } | { ok: false; response: NextResponse }

async function guard(request: Request, ctx: Ctx, limit: { name: string; max: number }): Promise<Guard> {
  if (!getServerEnv().isDatabaseConfigured) {
    return { ok: false, response: withCors(request, jsonError(503, { error: "service_unavailable" })) }
  }
  const auth = await requireAuth(request)
  if (!auth.ok) return { ok: false, response: auth.response }
  const rl = await checkRateLimit(`match-games:${limit.name}:${auth.session.sub}`, limit.max, 60_000)
  if (!rl.ok) return { ok: false, response: withCors(request, jsonError(429, { error: "rate_limited" })) }
  const { id } = await ctx.params
  if (!isValidMatchRouteId(id)) return { ok: false, response: withCors(request, jsonError(404, { error: "not_found" })) }
  const resolved = await resolveMatchRouteId(id, auth.session.sub)
  if (!resolved?.engineMatchId) return { ok: false, response: withCors(request, jsonError(404, { error: "not_found" })) }
  return { ok: true, userId: auth.session.sub, matchId: resolved.engineMatchId }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function snapshot(request: Request, g: { userId: string; matchId: string }) {
  const snap = await matchGamesSnapshot(g.matchId, g.userId)
  if (!snap) return withCors(request, jsonError(404, { error: "not_found" }))
  return withCors(request, jsonOk(snap, { headers: { "Cache-Control": "no-store" } }))
}

function fail(request: Request, code: MatchGameError) {
  return withCors(request, jsonError(STATUS[code] ?? 400, { error: code }))
}

export async function GET(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx, { name: "get", max: 120 })
  if (!g.ok) return g.response
  return snapshot(request, g)
}

export async function POST(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx, { name: "start", max: 10 })
  if (!g.ok) return g.response
  const parsed = startSchema.safeParse(await readJson(request))
  if (!parsed.success) return withCors(request, jsonError(400, { error: "invalid_body" }))
  const r = await startMatchGame(g.matchId, g.userId, parsed.data.game as GameKey, parsed.data.category, parsed.data.locale)
  if (!r.ok) return fail(request, r.code)
  return snapshot(request, g)
}

export async function postAnswer(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx, { name: "answer", max: 60 })
  if (!g.ok) return g.response
  const parsed = answerSchema.safeParse(await readJson(request))
  if (!parsed.success) return withCors(request, jsonError(400, { error: "invalid_body" }))
  const { sessionId, round, answer } = parsed.data
  const r = await answerMatchGame(g.matchId, g.userId, sessionId, round, answer)
  if (!r.ok) return fail(request, r.code)
  return snapshot(request, g)
}

export async function postSkip(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx, { name: "skip", max: 60 })
  if (!g.ok) return g.response
  const parsed = skipSchema.safeParse(await readJson(request))
  if (!parsed.success) return withCors(request, jsonError(400, { error: "invalid_body" }))
  const r = await skipMatchGameRound(g.matchId, g.userId, parsed.data.sessionId, parsed.data.round)
  if (!r.ok) return fail(request, r.code)
  return snapshot(request, g)
}

export async function postEnd(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx, { name: "end", max: 30 })
  if (!g.ok) return g.response
  const parsed = endSchema.safeParse(await readJson(request))
  if (!parsed.success) return withCors(request, jsonError(400, { error: "invalid_body" }))
  const r = await endMatchGame(g.matchId, g.userId, parsed.data.sessionId)
  if (!r.ok) return fail(request, r.code)
  return snapshot(request, g)
}

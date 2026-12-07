import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { isAdminRequestAsync } from "@/server/auth/admin"
import { getSessionFromRequest } from "@/server/auth/require-auth"
import { AI_FEATURES, getAiProvider, getLastAiError, recordAiUsage } from "@/server/ai/provider"
import { getDb } from "@/server/db"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { getActiveOpenRouterModel, getOpenRouterModel } from "@/server/openrouter"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

async function guard(request: Request): Promise<NextResponse | null> {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  if (!(await isAdminRequestAsync(request))) {
    return withCors(request, jsonError(403, { error: "forbidden", message: "Admin access required" }))
  }
  return null
}

function intEnv(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

/**
 * GET /api/admin/ai — whether AI is connected, which model, the last 24 h of usage per feature and
 * the last provider error. Counts and token numbers only: no prompts, replies or user ids.
 */
export async function GET(request: Request) {
  const denied = await guard(request)
  if (denied) return denied
  const sql = getDb()!
  const provider = getAiProvider()
  const usage = await sql<{ feature: string; calls: number; cached: number; input_tokens: number; output_tokens: number }[]>`
    SELECT feature,
      count(*) FILTER (WHERE NOT cached)::int AS calls,
      count(*) FILTER (WHERE cached)::int AS cached,
      coalesce(sum(input_tokens), 0)::int AS input_tokens,
      coalesce(sum(output_tokens), 0)::int AS output_tokens
    FROM ai_usage
    WHERE created_at > now() - interval '24 hours'
    GROUP BY feature
  `
  const [consent] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE profile->>'aiInsightsConsent' = 'true'
  `
  const byFeature = new Map(usage.map((u) => [u.feature, u]))
  return withCors(
    request,
    jsonOk({
      configured: provider !== null,
      provider: provider?.name ?? null,
      model: provider?.name === "openrouter" ? getActiveOpenRouterModel() : provider ? "test" : null,
      /** OPENROUTER_MODEL, or null (automatic free model); differs from `model` after an automatic switch. */
      configuredModel: provider?.name === "openrouter" ? getOpenRouterModel() : null,
      limits: {
        perUser: intEnv("AI_DAILY_LIMIT_PER_USER", 5),
        globalPerFeature: intEnv("AI_DAILY_LIMIT_GLOBAL", 500),
      },
      usage: AI_FEATURES.map((feature) => {
        const u = byFeature.get(feature)
        return {
          feature,
          calls: u?.calls ?? 0,
          cached: u?.cached ?? 0,
          inputTokens: u?.input_tokens ?? 0,
          outputTokens: u?.output_tokens ?? 0,
        }
      }),
      consentUsers: consent?.n ?? 0,
      lastError: getLastAiError(),
    })
  )
}

/** POST /api/admin/ai — one tiny request to the provider, to check the key and the model work. */
export async function POST(request: Request) {
  const denied = await guard(request)
  if (denied) return denied
  const provider = getAiProvider()
  if (!provider) {
    return withCors(request, jsonOk({ ok: false, error: "not_configured" }))
  }
  const started = Date.now()
  try {
    const completion = await provider.complete({
      system: "This is a health check. Answer with the single word OK.",
      user: "Reply with OK.",
      // Reasoning models spend part of the budget before the answer: leave room.
      maxTokens: 300,
      timeoutMs: 30_000,
      temperature: 0,
    })
    const session = await getSessionFromRequest().catch(() => null)
    if (session) await recordAiUsage({ userId: session.sub, feature: "admin_check", completion })
    const reply = completion.text.trim()
    return withCors(
      request,
      jsonOk({
        ok: reply.length > 0,
        error: reply.length > 0 ? null : "empty_reply",
        model: completion.model,
        latencyMs: Date.now() - started,
        reply: reply.slice(0, 40),
      })
    )
  } catch {
    const last = getLastAiError()
    return withCors(
      request,
      jsonOk({
        ok: false,
        error: "provider_error",
        status: last?.status ?? null,
        message: last?.message ?? null,
        latencyMs: Date.now() - started,
      })
    )
  }
}

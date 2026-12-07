import { NextResponse } from "next/server"
import { dbHealthCheck } from "@/server/db"
import { getProductionEnvIssues, getServerEnv } from "@/config/env"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * Public health check. Also read cross-origin by the Android app's offline screen (served from the
 * app's local origin) to know when the server is back, so it carries `Access-Control-Allow-Origin: *`
 * — it has no cookies and no private data.
 */
const HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { ...HEADERS, "Access-Control-Allow-Methods": "GET" } })
}

export async function GET() {
  const env = getServerEnv()
  const configIssues = getProductionEnvIssues()
  const hasConfigErrors = configIssues.some((i) => i.severity === "error")

  const hosted =
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL === "1" ||
    process.env.RENDER === "true"
  const cronStatus =
    hosted && env.isDatabaseConfigured
      ? env.CRON_SECRET
        ? "ok"
        : "not_configured"
      : "not_applicable"

  if (!env.isDatabaseConfigured) {
    return NextResponse.json(
      {
        ready: !hasConfigErrors,
        mode: "demo",
        database: "not_configured",
        auth: "not_configured",
        cron: cronStatus,
        ...(configIssues.length ? { configIssues } : {}),
      },
      { status: hasConfigErrors ? 503 : 200, headers: HEADERS }
    )
  }

  if (!env.isAuthConfigured) {
    return NextResponse.json(
      {
        ready: false,
        mode: "production",
        database: "configured",
        auth: "not_configured",
        cron: cronStatus,
        configIssues,
      },
      { status: 503, headers: HEADERS }
    )
  }

  const db = await dbHealthCheck()
  if (!db.ok) {
    // The driver message can name the database host — log it, do not publish it.
    console.error("[ready] database check failed:", db.error)
    return NextResponse.json(
      {
        ready: false,
        mode: "production",
        database: "unhealthy",
        auth: "ok",
        cron: cronStatus,
        ...(configIssues.length ? { configIssues } : {}),
      },
      { status: 503, headers: HEADERS }
    )
  }

  const ready = !hasConfigErrors

  return NextResponse.json(
    {
      ready,
      mode: "production",
      database: "ok",
      auth: "ok",
      cron: cronStatus,
      /** Whether an AI provider key is set (never which key); features fall back to local logic without it. */
      ai: env.isOpenRouterConfigured ? "ok" : "not_configured",
      latencyMs: db.latencyMs,
      ...(configIssues.length ? { configIssues } : {}),
    },
    { status: ready ? 200 : 503, headers: HEADERS }
  )
}

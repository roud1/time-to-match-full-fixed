import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { isAdminRequestAsync } from "@/server/auth/admin"
import { jsonError, jsonFromZodError, jsonOk, withCors } from "@/server/http"
import { log } from "@/server/log"
import { applyReportAction } from "@/server/repositories/moderation"

export const runtime = "nodejs"

const bodySchema = z.object({
  action: z.enum(["resolve", "dismiss", "ban", "unban"]),
  note: z.string().max(500).optional().nullable(),
})

const idSchema = z.string().uuid()

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** POST /api/admin/reports/:id — close a report or ban / unban the reported account (admin only). */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  if (!(await isAdminRequestAsync(request))) {
    return withCors(request, jsonError(403, { error: "forbidden", message: "Admin access required" }))
  }

  const { id } = await context.params
  if (!idSchema.safeParse(id).success) {
    return withCors(request, jsonError(404, { error: "not_found", message: "Report not found" }))
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Expected JSON" }))
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return withCors(request, jsonFromZodError(parsed.error))

  const result = await applyReportAction({ reportId: id, action: parsed.data.action, note: parsed.data.note })
  if (!result.ok) {
    return withCors(
      request,
      jsonError(result.code === "not_found" ? 404 : 409, { error: result.code, message: "Cannot apply action" })
    )
  }
  log.info("admin_report_action", { reportId: id, action: parsed.data.action })
  return withCors(request, jsonOk({ id, status: result.status, reportedBlocked: result.reportedBlocked }))
}

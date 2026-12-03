import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { isAdminRequestAsync, adminNotConfigured } from "@/server/auth/admin"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { listPendingReports } from "@/server/repositories/moderation"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** GET /api/admin/reports[?view=closed] — moderation queue, or the last closed reports (admin only) */
export async function GET(request: Request) {
  const env = getServerEnv()
  if (!env.isDatabaseConfigured) {
    return withCors(
      request,
      jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" })
    )
  }

  if (adminNotConfigured()) {
    return withCors(
      request,
      jsonError(503, { error: "admin_not_configured", message: "ADMIN_API_KEY not set" })
    )
  }

  if (!(await isAdminRequestAsync(request))) {
    return withCors(request, jsonError(403, { error: "forbidden", message: "Admin access required" }))
  }

  const view = new URL(request.url).searchParams.get("view") === "closed" ? "closed" : "pending"
  const reports = await listPendingReports(50, view)
  return withCors(
    request,
    jsonOk({
      reports: reports.map((r) => ({
        id: r.id,
        reporterId: r.reporterId,
        reportedUserId: r.reportedUserId,
        reason: r.reason,
        comment: r.comment,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        reporterName: r.reporterName,
        reportedName: r.reportedName,
        reportedBlocked: r.reportedBlocked,
        reportedReportCount: r.reportedReportCount,
        adminNotes: r.adminNotes,
      })),
      count: reports.length,
    })
  )
}

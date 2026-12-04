import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerEnv } from "@/config/env"
import { isAdminRequestAsync } from "@/server/auth/admin"
import { buildResetUrl } from "@/server/auth/reset-link"
import { jsonError, jsonFromZodError, jsonOk, withCors } from "@/server/http"
import { log } from "@/server/log"
import { createPasswordResetToken } from "@/server/repositories/password-reset"
import { findUserForAuthByEmail } from "@/server/repositories/users"

export const runtime = "nodejs"

/** An admin-made link is handed over by hand, often later the same day: valid longer than an emailed one. */
const ADMIN_LINK_TTL_MS = 24 * 60 * 60 * 1000

const bodySchema = z.object({ email: z.string().trim().email().max(254) })

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/**
 * POST /api/admin/password-reset — a one-time "set a new password" link for an account (admin only),
 * for when the person cannot get the email. The admin passes it on; the password itself is never seen.
 */
export async function POST(request: Request) {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  if (!(await isAdminRequestAsync(request))) {
    return withCors(request, jsonError(403, { error: "forbidden", message: "Admin access required" }))
  }
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Expected JSON" }))
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return withCors(request, jsonFromZodError(parsed.error))

  const user = await findUserForAuthByEmail(parsed.data.email.toLowerCase())
  if (!user) return withCors(request, jsonError(404, { error: "not_found", message: "No account with this email" }))

  const token = await createPasswordResetToken(user.id, ADMIN_LINK_TTL_MS)
  log.info("admin_password_reset_link", { userId: user.id })
  return withCors(
    request,
    jsonOk({
      url: buildResetUrl(token, request),
      name: user.name,
      email: user.email,
      expiresAt: new Date(Date.now() + ADMIN_LINK_TTL_MS).toISOString(),
    })
  )
}

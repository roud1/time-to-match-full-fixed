import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { isEmailConfigured, sendEmail } from "@/server/email/send-email"
import { maskEmail } from "@/server/mask-email"
import { passwordResetTemplate } from "@/server/email/templates"
import { buildResetUrl } from "@/server/auth/reset-link"
import { jsonError, jsonFromZodError, jsonOk, withCors } from "@/server/http"
import { log } from "@/server/log"
import { checkRateLimit, getClientIp } from "@/server/rate-limit"
import { AUTH_RATE_LIMITS } from "@/server/auth/rate-limits"
import { findUserForAuthByEmail } from "@/server/repositories/users"
import { createPasswordResetToken } from "@/server/repositories/password-reset"
import { forgotPasswordBodySchema } from "@/server/validation/auth"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

export async function POST(request: Request) {
  const env = getServerEnv()
  if (!env.isAuthConfigured) {
    return withCors(
      request,
      jsonError(503, {
        error: "service_unavailable",
        message: "Password reset is not available in demo mode.",
      })
    )
  }

  // No email transport on this server: say so instead of promising a letter that never comes. This is
  // a property of the whole site, so it tells nothing about whether an account exists.
  if (!isEmailConfigured()) {
    return withCors(
      request,
      jsonError(503, { error: "email_unavailable", message: "Password reset by email is not available." })
    )
  }

  const ip = getClientIp(request)
  const { max, windowMs } = AUTH_RATE_LIMITS.forgotPassword
  const rl = await checkRateLimit(`auth:forgot:${ip}`, max, windowMs)
  if (!rl.ok) {
    return withCors(
      request,
      jsonError(429, { error: "rate_limited", message: "Too many attempts" }, { headers: { "Retry-After": String(rl.retryAfterSec) } })
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonError(400, { error: "invalid_json", message: "Body must be JSON" }))
  }

  const parsed = forgotPasswordBodySchema.safeParse(body)
  if (!parsed.success) return withCors(request, jsonFromZodError(parsed.error))

  const email = parsed.data.email.trim().toLowerCase()
  const row = await findUserForAuthByEmail(email)

  // Always return success to avoid email enumeration
  const okResponse = jsonOk({
    ok: true,
    message: "If an account exists for this email, a reset link has been sent.",
  })

  if (!row) {
    log.warn("auth_forgot_no_user", { email: maskEmail(email) })
    return withCors(request, okResponse)
  }

  try {
    const token = await createPasswordResetToken(row.id)
    const { subject, html } = passwordResetTemplate({ name: row.name, resetUrl: buildResetUrl(token, request) })
    const sent = await sendEmail(row.email, subject, html)
    log.info("auth_forgot_ok", { userId: row.id, emailSent: sent })
  } catch (e) {
    log.error("auth_forgot_err", { err: e instanceof Error ? e.message : String(e) })
  }

  return withCors(request, okResponse)
}

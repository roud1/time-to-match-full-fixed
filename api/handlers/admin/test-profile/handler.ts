import { NextResponse } from "next/server"
import { getServerEnv } from "@/config/env"
import { isAdminUser } from "@/server/auth/admin"
import { getSessionFromRequest } from "@/server/auth/require-auth"
import { jsonError, jsonOk, withCors } from "@/server/http"
import { deleteAdminTestProfile, upsertAdminTestProfile } from "@/server/repositories/admin-test-profile"

export const runtime = "nodejs"

export async function OPTIONS(request: Request) {
  return withCors(request, new NextResponse(null, { status: 204 }))
}

/** Signed-in admin account (the test profile is placed near this account and shown only to admins). */
async function requireAdminAccount(request: Request): Promise<string | NextResponse> {
  if (!getServerEnv().isDatabaseConfigured) {
    return withCors(request, jsonError(503, { error: "service_unavailable", message: "DATABASE_URL not configured" }))
  }
  const session = await getSessionFromRequest().catch(() => null)
  if (!session) {
    return withCors(request, jsonError(401, { error: "unauthorized", message: "Sign in with the admin account" }))
  }
  if (!(await isAdminUser(session.sub))) {
    return withCors(request, jsonError(403, { error: "forbidden", message: "Admin access required" }))
  }
  return session.sub
}

/** POST /api/admin/test-profile — create or refresh the admin's test profile (visible to admins only). */
export async function POST(request: Request) {
  const adminId = await requireAdminAccount(request)
  if (typeof adminId !== "string") return adminId
  const profile = await upsertAdminTestProfile(adminId)
  if (!profile) {
    return withCors(request, jsonError(500, { error: "create_failed", message: "Could not create the test profile" }))
  }
  return withCors(request, jsonOk({ profile }))
}

/** DELETE /api/admin/test-profile — remove the admin's test profile. */
export async function DELETE(request: Request) {
  const adminId = await requireAdminAccount(request)
  if (typeof adminId !== "string") return adminId
  return withCors(request, jsonOk({ deleted: await deleteAdminTestProfile(adminId) }))
}

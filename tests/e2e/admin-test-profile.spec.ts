import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * The admin's test profile: created from the admin panel API, shown in the admin's Discover with
 * the test-profile flag, never shown to ordinary users, removable.
 */

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

async function requireProductionDb(request: APIRequestContext): Promise<void> {
  const res = await request.get("/api/ready")
  const body = (await res.json()) as { mode?: string; database?: string }
  test.skip(body.mode !== "production" || body.database !== "ok", "Requires Postgres")
}

async function withDb<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const { default: postgres } = await import("postgres")
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    return await fn(sql)
  } finally {
    await sql.end()
  }
}

type DiscoverBody = { profiles: Array<{ id: string; isDemo?: boolean }> }

test.describe("Admin test profile @db", () => {
  test.beforeEach(async ({ request }) => requireProductionDb(request))

  test("visible to admins only, with the test flag; regular users cannot create it", async () => {
    const adminCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const userCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    try {
      const admin = await registerUserViaApi(adminCtx, createTestUser("tp-admin"))
      const user = await registerUserViaApi(userCtx, createTestUser("tp-user"))
      await markEmailVerified(admin.email)
      await markEmailVerified(user.email)

      // Not an admin yet: refused.
      expect((await adminCtx.post("/api/admin/test-profile")).status()).toBe(403)
      expect((await userCtx.post("/api/admin/test-profile")).status()).toBe(403)

      await withDb((sql) => sql`UPDATE users SET role = 'admin', gender = 'male' WHERE id = ${admin.id}`)
      const created = await adminCtx.post("/api/admin/test-profile")
      expect(created.ok()).toBeTruthy()
      const { profile } = (await created.json()) as { profile: { id: string; gender: string } }
      expect(profile.gender).toBe("female")

      const adminFeed = (await (await adminCtx.get("/api/discover")).json()) as DiscoverBody
      const card = adminFeed.profiles.find((p) => p.id === profile.id)
      expect(card, "admin sees the test profile").toBeTruthy()
      expect(card?.isDemo).toBe(true)

      const userFeed = (await (await userCtx.get("/api/discover")).json()) as DiscoverBody
      expect(userFeed.profiles.some((p) => p.id === profile.id), "regular user never sees it").toBeFalsy()

      // Creating again refreshes the same profile (one per admin).
      const again = (await (await adminCtx.post("/api/admin/test-profile")).json()) as { profile: { id: string } }
      expect(again.profile.id).toBe(profile.id)

      const deleted = await adminCtx.delete("/api/admin/test-profile")
      expect(((await deleted.json()) as { deleted: boolean }).deleted).toBe(true)
      const after = (await (await adminCtx.get("/api/discover")).json()) as DiscoverBody
      expect(after.profiles.some((p) => p.id === profile.id)).toBeFalsy()
    } finally {
      await adminCtx.dispose()
      await userCtx.dispose()
    }
  })
})

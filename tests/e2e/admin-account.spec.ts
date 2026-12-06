import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/** Admin rights by account (users.role / ADMIN_EMAILS) — no admin key needed. */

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

test.describe("Admin account @db", () => {
  test.beforeEach(async ({ request }) => requireProductionDb(request))

  test("regular users are not admins; an admin account opens the moderation API without a key", async () => {
    const ctx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const user = await registerUserViaApi(ctx, createTestUser("adm"))
    try {
      await markEmailVerified(user.email)
      expect(await (await ctx.get("/api/admin/session")).json()).toEqual({ admin: false })
      const before = await (await ctx.get("/api/subscription")).json()
      expect(before.subscription.isPremium).toBe(false)
      expect((await ctx.get("/api/admin/reports")).ok()).toBe(false)

      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${user.id}`)
      expect(await (await ctx.get("/api/admin/session")).json()).toEqual({ admin: true })
      const reports = await ctx.get("/api/admin/reports")
      expect(reports.status()).toBe(200)

      // Every paid feature, without a subscription: VIP tier and no like limit.
      const sub = await (await ctx.get("/api/subscription")).json()
      expect(sub.subscription).toMatchObject({ isPremium: true, tier: "vip" })
      expect(sub.limits.unlimited).toBe(true)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${user.id}`)
      await ctx.dispose()
    }
  })

  test("settings link to the admin panel for admins only", async ({ browser }) => {
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const user = await registerUserViaApi(api, createTestUser("adm-row"))
    try {
      await markEmailVerified(user.email)
      await withDb((sql) => sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id = ${user.id}`)
      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
      })
      const page = await ctx.newPage()
      // Sign the client in (local session) by opening the feed once.
      await page.goto("/app")
      await page.waitForLoadState("networkidle")
      // The profile screen leads to Settings; the admin entry lives there.
      await page.goto("/settings")
      await page.waitForLoadState("networkidle")
      await expect(page.locator('main a[href="/admin"]')).toHaveCount(0)

      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${user.id}`)
      await page.reload()
      await expect(page.locator('main a[href="/admin"]')).toBeVisible({ timeout: 15_000 })
      await ctx.close()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${user.id}`)
      await api.dispose()
    }
  })
})

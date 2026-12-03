import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Signed in, but nothing stored on this device yet (new phone, reinstalled app, cleared storage):
 * Profile shows the account, not the sign-up form it used to show.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Profile on a new device @db", () => {
  test("opens the account from the server instead of sign-up", async ({ browser }) => {
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const u = await registerUserViaApi(api, { ...createTestUser("fresh"), name: "Вера" })
    await markEmailVerified(u.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({ sensitiveDataConsentAt: new Date().toISOString() })} WHERE id = ${u.id}`
      const phone = devices["Pixel 7"]
      // Cookies only — no localStorage, as on a phone that never opened Kairo before.
      const ctx = await browser.newContext({ ...phone, userAgent: `${phone.userAgent} TTMApp/1`, storageState: { cookies: (await api.storageState()).cookies, origins: [] }, baseURL, locale: "ru-RU" })
      const page = await ctx.newPage()
      await page.goto("/profile")
      await expect(page.getByText("Вера").first()).toBeVisible({ timeout: 20_000 })
      expect(new URL(page.url()).pathname).toBe("/profile")
      await expect(page.getByText("Создать профиль")).toHaveCount(0)
      await ctx.close()
    } finally {
      await sql`DELETE FROM users WHERE id = ${u.id}`
      await sql.end()
      await api.dispose()
    }
  })
})

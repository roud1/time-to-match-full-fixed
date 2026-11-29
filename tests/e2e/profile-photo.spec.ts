import path from "node:path"
import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * A photo added in "Edit profile" reaches the server at once — without S3 (inline photo) and
 * without pressing "Save" (which waits for the other required fields). Before, the inline photo
 * was rejected by the photo API and only stayed on the phone, so nobody else could see it.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Profile photo upload @db", () => {
  test("a photo added in Edit profile is saved on the server right away", async ({ browser }) => {
    test.setTimeout(90_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const user = await registerUserViaApi(api, createTestUser("photo"))
    await markEmailVerified(user.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id = ${user.id}`

      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
      })
      const page = await ctx.newPage()
      await page.goto("/app")
      await page.waitForLoadState("networkidle")
      await page.goto("/profile")
      await page.locator(".ttm-app-me__identity").click()
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles(path.join(process.cwd(), "public/demo/people/demo-3.jpg"))

      await expect
        .poll(async () => {
          const res = await api.get("/api/profile/photos")
          return ((await res.json()) as { photos?: unknown[] }).photos?.length ?? 0
        }, { timeout: 15_000 })
        .toBe(1)
      await ctx.close()
    } finally {
      await sql`DELETE FROM users WHERE id = ${user.id}`
      await sql.end()
      await api.dispose()
    }
  })
})

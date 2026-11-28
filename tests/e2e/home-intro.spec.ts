import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Inside the app a signed-in user sees the start screen as an intro (it no longer jumps away
 * at once), then it fades into the feed by itself; the button opens the feed right away.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Home intro for signed-in app users @db", () => {
  test("start screen stays, then fades into the feed; the button skips", async ({ browser }) => {
    test.setTimeout(90_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const user = await registerUserViaApi(api, createTestUser("intro"))
    await markEmailVerified(user.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
      sensitiveDataConsentAt: new Date().toISOString(),
    })} WHERE id = ${user.id}`
    await sql.end()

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
    await expect(page).toHaveURL(/\/app/)

    // The start screen is shown for a while instead of jumping away at once…
    await page.goto("/")
    await expect(page.locator("main canvas")).toBeVisible()
    await page.waitForTimeout(3000)
    await expect(page).toHaveURL(new URL("/", baseURL).toString())
    // …then it fades into the feed by itself.
    await expect(page).toHaveURL(/\/app/, { timeout: 15_000 })

    // The button opens the feed without waiting.
    await page.goto("/")
    await page.locator('main a[href="/app"]').click()
    await expect(page).toHaveURL(/\/app/, { timeout: 4_000 })

    await ctx.close()
    await api.dispose()
  })
})

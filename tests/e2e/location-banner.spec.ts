import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * The "turn on geolocation" reminder uses the Kairo colours (pale-violet button, violet-black
 * card) instead of the old Luvia pink gradient.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Location reminder in Kairo colours @db", () => {
  test("denied geolocation → violet banner above the dock", async ({ browser }) => {
    test.setTimeout(90_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const user = await registerUserViaApi(api, createTestUser("locb"))
    await markEmailVerified(user.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await api.put("/api/user/profile", {
        data: { profile: { sensitiveDataConsentAt: new Date().toISOString() } },
      })
      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      // The phone refuses location access.
      await ctx.addInitScript(() => {
        const deny = (_ok: unknown, fail?: (e: unknown) => void) =>
          setTimeout(() => fail?.({ code: 1, message: "denied", PERMISSION_DENIED: 1 }), 0)
        Object.defineProperty(navigator, "geolocation", {
          configurable: true,
          value: { getCurrentPosition: deny, watchPosition: (a: unknown, b?: (e: unknown) => void) => (deny(a, b), 1), clearWatch() {} },
        })
      })
      const page = await ctx.newPage()
      await page.goto("/app")
      const banner = page.locator(".ttm-location-banner")
      await expect(banner).toBeVisible({ timeout: 20_000 })
      const cta = banner.locator(".ttm-location-banner__cta")
      await expect(cta).toBeVisible()
      const colours = await cta.evaluate((el) => {
        const s = getComputedStyle(el)
        return { bg: s.backgroundColor, image: s.backgroundImage }
      })
      expect(colours.bg).toBe("rgb(255, 122, 184)")
      // Orbit · Nebula: the pink → orange gradient over the solid pink.
      expect(colours.image).toContain("linear-gradient")
      if (process.env.LOCB_SCREENSHOT) await page.screenshot({ path: process.env.LOCB_SCREENSHOT })
      await ctx.close()
    } finally {
      await sql`DELETE FROM users WHERE id = ${user.id}`
      await sql.end()
      await api.dispose()
    }
  })
})

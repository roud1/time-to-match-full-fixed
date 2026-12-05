import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Settings on a phone: the four section tabs sit on one line, none cut off at the edge, and the
 * open tab is marked (underline + stronger ink). In both themes.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Settings tabs on a phone @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("all tabs visible on one line; the open tab is marked", async ({ browser }) => {
    test.setTimeout(90_000)
    const a = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ua = await registerUserViaApi(a, createTestUser("set-tabs"))
    try {
      await markEmailVerified(ua.email)
      const phone = devices["iPhone 13"]
      for (const theme of ["light", "dark"] as const) {
        const ctx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await a.storageState(),
          baseURL,
          locale: "ru-RU",
        })
        await ctx.addInitScript((t) => localStorage.setItem("lv-theme", t), theme)
        const page = await ctx.newPage()
        await page.goto("/settings")
        const tabs = page.locator(".lv-set__tabs .lv-set__tab")
        await expect(tabs).toHaveCount(4, { timeout: 25_000 })
        const boxes = await tabs.evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect()
            return { top: Math.round(r.top), left: r.left, right: r.right }
          })
        )
        const vw = phone.viewport.width
        for (const b of boxes) {
          expect(b.top, "one line").toBe(boxes[0].top)
          expect(b.left).toBeGreaterThanOrEqual(0)
          expect(b.right, "not cut off").toBeLessThanOrEqual(vw)
        }
        const active = page.locator(".lv-set__tab.is-active")
        await expect(active).toHaveText("Аккаунт")
        const look = (i: number) =>
          tabs.nth(i).evaluate((el) => {
            const s = getComputedStyle(el)
            return { border: s.borderBottomColor, color: s.color }
          })
        const on = await look(0)
        const off = await look(1)
        expect(on.border, "underline under the open tab").not.toBe("rgba(0, 0, 0, 0)")
        expect(off.border).toBe("rgba(0, 0, 0, 0)")
        expect(on.color, "open tab in the stronger ink").not.toBe(off.color)
        await tabs.nth(3).click()
        await expect(tabs.nth(3)).toHaveClass(/is-active/)
        await ctx.close()
      }
    } finally {
      const { default: postgres } = await import("postgres")
      const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
      await sql`DELETE FROM users WHERE id = ${ua.id}`
      await sql.end()
      await a.dispose()
    }
  })
})

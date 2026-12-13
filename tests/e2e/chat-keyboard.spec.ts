import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * iPhone keyboard in the chat: the room must fill exactly the visible area above the keys —
 * header on screen, message field right above the keyboard, no empty band in between — even when
 * iOS shifts the page under the keyboard (simulated here by moving the page up).
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

function discoverIdToNumeric(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return 200_000 + (Math.abs(h) % 700_000)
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

test.describe("Chat and the on-screen keyboard @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("keyboard open with the page shifted: the room still fills the visible area, field above the keys", async ({ browser }) => {
    test.setTimeout(90_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("kb-a"))
    const ub = await registerUserViaApi(b, createTestUser("kb-b"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })

      const phone = devices["iPhone 13"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      // Admin keyboard diagnostics on: the measurements box must not get in the way.
      await browserCtx.addInitScript(() => localStorage.setItem("ttm-kb-debug", "1"))
      const page = await browserCtx.newPage()
      await page.goto(`/app?tab=chat&with=${discoverIdToNumeric(ub.id)}`)
      const input = page.getByRole("textbox", { name: "Сообщение..." })
      await expect(input).toBeVisible({ timeout: 25_000 })

      // What iOS does under the keyboard: the page moves up (here by 90px)…
      await page.evaluate(() => {
        document.documentElement.style.transform = "translateY(-90px)"
      })
      // …and the visible area shrinks to the part above the keys.
      const full = phone.viewport.height
      await page.setViewportSize({ width: phone.viewport.width, height: Math.round(full * 0.5) })
      await expect(page.locator("html")).toHaveAttribute("data-kb", "")

      await expect
        .poll(async () =>
          page.evaluate(() => {
            const vv = window.visualViewport!
            const room = document.querySelector(".ttm-chat-immersive")!.getBoundingClientRect()
            return Math.round(Math.abs(room.top - vv.offsetTop) + Math.abs(room.bottom - (vv.offsetTop + vv.height)))
          })
        )
        .toBeLessThanOrEqual(1)

      const box = await page.evaluate(() => {
        const vv = window.visualViewport!
        const header = document.querySelector(".ttm-chat-area__header")!.getBoundingClientRect()
        const field = document.querySelector(".ttm-chat-composer__input")!.getBoundingClientRect()
        return { visibleBottom: vv.offsetTop + vv.height, headerTop: header.top, fieldBottom: field.bottom }
      })
      // Header on screen; the field ends right above the keys (only the composer's own padding below it).
      expect(box.headerTop).toBeGreaterThanOrEqual(-1)
      expect(box.fieldBottom).toBeLessThanOrEqual(box.visibleBottom)
      expect(box.visibleBottom - box.fieldBottom).toBeLessThan(24)
      // …and it is really painted there (not clipped away).
      const hit = await page.evaluate(() => {
        const f = document.querySelector(".ttm-chat-composer__input")!.getBoundingClientRect()
        return document.elementFromPoint(f.left + 20, f.top + f.height / 2)?.closest(".ttm-chat-composer") != null
      })
      expect(hit).toBe(true)

      // iOS measuring the room in another frame (here 200px off) and scrolling on every change must
      // not walk the room off the screen: corrections are bounded (it used to add 200px per event).
      await page.evaluate(() => {
        const room = document.querySelector(".ttm-chat-immersive")!
        const real = Element.prototype.getBoundingClientRect
        ;(room as Element & { __real?: typeof real }).__real = real
        room.getBoundingClientRect = function () {
          const r = real.call(this)
          return new DOMRect(r.left, r.top - 200, r.width, r.height)
        }
        for (let i = 0; i < 12; i++) window.dispatchEvent(new Event("scroll"))
      })
      await page.waitForTimeout(400)
      const drift = await page.evaluate(() => {
        const room = document.querySelector(".ttm-chat-immersive") as Element & { __real: () => DOMRect }
        const r = room.__real.call(room)
        const vv = window.visualViewport!
        const shift = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--kb-shift") || "0")
        room.getBoundingClientRect = room.__real
        return { shift, top: r.top, bottom: r.bottom, visTop: vv.offsetTop, visBottom: vv.offsetTop + vv.height }
      })
      expect(Math.abs(drift.shift)).toBeLessThanOrEqual(2 * 200 + 100)
      // Still on screen.
      expect(drift.bottom).toBeGreaterThan(drift.visTop)
      expect(drift.top).toBeLessThan(drift.visBottom)

      // Keyboard closed: back to the full screen.
      await page.evaluate(() => {
        document.documentElement.style.transform = ""
      })
      await page.setViewportSize(phone.viewport)
      await expect(page.locator("html")).not.toHaveAttribute("data-kb", "")

      // iOS 26 (installed app): the visible area is panned down by the keyboard height
      // (visualViewport.offsetTop > 0). The pan is undone with scrollTo(0, 0), so the room sits at the
      // top of the screen instead of one keyboard-height lower (under the keys).
      await page.evaluate(() => {
        const vv = window.visualViewport!
        const w = window as Window & { __pan?: number; __unpans?: number }
        w.__pan = 300
        w.__unpans = 0
        Object.defineProperty(vv, "offsetTop", { configurable: true, get: () => w.__pan })
        window.scrollTo = (() => {
          w.__unpans = (w.__unpans ?? 0) + 1
          w.__pan = 0
          vv.dispatchEvent(new Event("scroll"))
        }) as typeof window.scrollTo
      })
      await page.setViewportSize({ width: phone.viewport.width, height: Math.round(full * 0.5) })
      await expect(page.locator("html")).toHaveAttribute("data-kb", "")
      await expect
        .poll(() =>
          page.evaluate(() => ({
            unpans: (window as Window & { __unpans?: number }).__unpans,
            vt: getComputedStyle(document.documentElement).getPropertyValue("--kb-vt").trim(),
            top: Math.round(document.querySelector(".ttm-chat-immersive")!.getBoundingClientRect().top),
          }))
        )
        .toEqual({ unpans: 1, vt: "0px", top: 0 })
      // The diagnostics box shows the numbers.
      await expect(page.locator("body > div[aria-hidden]").filter({ hasText: "vv h=" })).toHaveCount(1)
      await page.setViewportSize(phone.viewport)
      await expect(page.locator("html")).not.toHaveAttribute("data-kb", "")
      await browserCtx.close()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await Promise.all([a.dispose(), b.dispose()])
    }
  })
})

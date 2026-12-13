import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Feed in the "Сутки" design: the sky behind the card follows the theme (night) or, in the light
 * theme, the time of day (dawn / day / evening); the name and the like button use Cormorant Garamond; the
 * hourglass hint is no longer painted as a white square in the light theme; greeting instead of
 * the logo bar; buttons below the card; floating dock with the active tab as a named pill.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

async function withDb<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const { default: postgres } = await import("postgres")
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    return await fn(sql)
  } finally {
    await sql.end()
  }
}

test.describe("Feed: Сутки design @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("calm background by theme, UI font for name and button, serif only for the tagline, five-tab bar", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("sky-a"))
    const ub = await registerUserViaApi(b, createTestUser("sky-b"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      await withDb(async (sql) => {
        for (const [u, name, gender, lookingFor, photo] of [
          [ua, "Анна", "female", "men", "/demo/people/demo-3.jpg"],
          [ub, "Максим", "male", "women", "/demo/people/demo-10.jpg"],
        ] as const) {
          await sql`UPDATE users SET name=${name}, gender=${gender}, location_city='Berlin', location_country='DE',
            latitude=52.52, longitude=13.4, location_updated_at=now(),
            profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
              name,
              age: 27,
              city: "Berlin",
              photoUrls: [photo],
              lookingFor,
              sensitiveDataConsentAt: new Date().toISOString(),
            })} WHERE id=${u.id}`
        }
      })

      const phone = devices["Pixel 7"]
      for (const theme of ["dark", "light"] as const) {
        const browserCtx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await a.storageState(),
          baseURL,
          locale: "ru-RU",
          geolocation: { latitude: 52.52, longitude: 13.4 },
          permissions: ["geolocation"],
        })
        await browserCtx.addInitScript((t) => localStorage.setItem("lv-theme", t), theme)
        const page = await browserCtx.newPage()
        // The full feed (one card at a time); the app opens on today's picks by default.
        await page.addInitScript(() => sessionStorage.setItem("kairo-feed-mode", "all"))
        await page.goto("/app")
        const name = page.locator(".ttm-app-swipe__name").first()
        await expect(name).toBeVisible({ timeout: 25_000 })

        // The sky phase follows the clock.
        const phase = await page.evaluate(() => document.documentElement.getAttribute("data-kr-sky"))
        expect(["dawn", "day", "dusk"]).toContain(phase)

        // Calm background: deep violet in the dark theme, one ivory in the light theme at any hour.
        const sky = () =>
          page.locator(".ttm-native-app--discover").evaluate((el) => getComputedStyle(el).backgroundImage)
        if (theme === "dark") {
          expect(await sky()).toContain("rgba(255, 79, 160")
        } else {
          for (const ph of ["dawn", "day", "dusk"] as const) {
            await page.evaluate((v) => document.documentElement.setAttribute("data-kr-sky", v), ph)
            expect(await sky(), ph).toContain("rgba(255, 111, 177")
          }
        }

        // The UI font (Manrope) for the name (on its inner span too) and the like button.
        const nameFont = await name.locator("span").first().evaluate((el) => getComputedStyle(el).fontFamily)
        expect(nameFont).toContain("Onest")
        const like = page.locator(".ttm-app-feed-actions__btn--like").first()
        expect(await like.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Onest")
        // Nebula pink in the dark theme, deep pink in the light one (with the pink → orange gradient on top).
        expect(await like.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
          theme === "dark" ? "rgb(255, 95, 162)" : "rgb(194, 48, 122)"
        )

        // The hourglass hint has no background square.
        const hintBg = await page
          .locator(".ttm-app-feed-hint svg")
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor)
        expect(hintBg).toBe("rgba(0, 0, 0, 0)")

        // The tagline beside the mark: the one emotional line, so it keeps the serif.
        await expect(page.locator(".kr-sky-greeting")).toHaveText("Успей влюбиться")
        expect(await page.locator(".kr-sky-greeting").evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Onest")

        // Only pass and like below the card (as in the mockup).
        await expect(page.locator(".ttm-app-feed-actions__btn--rewind")).toBeHidden()
        await expect(page.locator(".ttm-app-feed-actions__btn--super")).toBeHidden()
        await expect(page.locator(".ttm-app-feed-actions__btn--nope")).toBeVisible()

        // The card sits inside the sky: side margin and rounded top corners.
        const deck = page.locator(".ttm-app-feed__deck")
        expect(await deck.evaluate((el) => el.getBoundingClientRect().left)).toBeGreaterThan(10)

        // Action buttons stand below the photo card, on the sky.
        const cardBottom = await page.locator(".ttm-app-feed__deck").evaluate((el) => el.getBoundingClientRect().bottom)
        const likeTop = await like.evaluate((el) => el.getBoundingClientRect().top)
        expect(likeTop).toBeGreaterThanOrEqual(cardBottom)

        // The filter button sits in the «‹ Подборка дня» row, above the card, not over its story bars;
        // both are 44px tap targets.
        const filterBox = await page.locator(".ttm-app-feed__chip--icon").boundingBox()
        const backBox = await page.locator(".kr-feed-back").boundingBox()
        const cardTop = await deck.evaluate((el) => el.getBoundingClientRect().top)
        expect(filterBox!.y + filterBox!.height).toBeLessThanOrEqual(cardTop + 0.5)
        expect(filterBox!.height).toBeGreaterThanOrEqual(44)
        expect(backBox!.height).toBeGreaterThanOrEqual(44)

        // Tab bar: five equal tabs, every label shown, the active one marked by a thin line.
        const tabs = page.locator(".ttm-app-dock__tab")
        await expect(tabs).toHaveCount(5)
        const widths = await tabs.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)))
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
        await expect(page.locator(".ttm-app-dock__tab:not(.is-active) .ttm-app-dock__label").first()).toBeVisible()
        const marker = await page
          .locator(".ttm-app-dock__tab.is-active")
          .first()
          .evaluate((el) => getComputedStyle(el, "::before").height)
        expect(marker).toBe("2px")
        await browserCtx.close()
      }
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await a.dispose()
      await b.dispose()
    }
  })
})

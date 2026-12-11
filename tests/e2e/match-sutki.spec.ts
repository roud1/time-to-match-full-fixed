import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Match screen in the "Сутки" design: a real mutual like (the other person liked first) opens
 * "Над вами взошло солнце" with both photos, the hours left and a "Write" button that opens the chat.
 * Dawn sky with dark ink in the light theme, night sky with warm ink in the dark theme.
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

test.describe("Match screen: Сутки design @db", () => {
  // One pair at a time: two pairs liking in parallel can see each other in the feed.
  test.describe.configure({ mode: "serial" })

  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  for (const theme of ["light", "dark"] as const) {
    test(`mutual like opens the sunrise screen (${theme} theme)`, async ({ browser }) => {
      test.setTimeout(150_000)
      const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
      const a = await ctx()
      const b = await ctx()
      const ua = await registerUserViaApi(a, createTestUser("sun-a"))
      const ub = await registerUserViaApi(b, createTestUser("sun-b"))
      // A spot of its own, so the feed shows this pair first.
      const lat = 40 + Math.random() * 20
      const lon = -60 - Math.random() * 20
      // A rarer name: other test users (earlier runs, parallel tests) may show up in the feed first.
      const names = ["Мирон", "Елисей", "Платон", "Савва", "Демьян", "Лукьян", "Всеволод", "Святослав", "Богдан", "Арсений", "Тихон", "Ростислав"]
      const peerName = names[Math.floor(Math.random() * names.length)]
      // Анна looks only for this age, so leftover test users from other runs stay out of her feed.
      const peerAge = 40 + Math.floor(Math.random() * 30)
      try {
        await markEmailVerified(ua.email)
        await markEmailVerified(ub.email)
        await withDb(async (sql) => {
          for (const [u, name, gender, lookingFor, photo, age] of [
            [ua, "Анна", "female", "men", "/demo/people/demo-3.jpg", 30],
            [ub, peerName, "male", "women", "/demo/people/demo-4.jpg", peerAge],
          ] as const) {
            await sql`UPDATE users SET name=${name}, gender=${gender}, location_city='Test', location_country='DE',
              latitude=${lat}, longitude=${lon}, location_updated_at=now(), max_distance=50,
              age_min=${peerAge}, age_max=${peerAge},
              profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
                name,
                age,
                // Born on the 1st of January: already had this year's birthday, so exactly `age` years old.
                birthdate: `${new Date().getFullYear() - age}-01-01`,
                city: "Test",
                photoUrls: [photo],
                lookingFor,
                sensitiveDataConsentAt: new Date().toISOString(),
              })} WHERE id=${u.id}`
          }
        })
        // He liked Анна first: her like makes it mutual.
        const liked = await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
        expect(liked.ok()).toBeTruthy()

        const phone = devices["Pixel 7"]
        const browserCtx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await a.storageState(),
          baseURL,
          locale: "ru-RU",
          geolocation: { latitude: lat, longitude: lon },
          permissions: ["geolocation"],
        })
        await browserCtx.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
        await browserCtx.addInitScript((t) => {
          localStorage.setItem("lv-theme", t)
          localStorage.setItem("locale", "ru")
        }, theme)
        const page = await browserCtx.newPage()
        // The full feed (one card at a time); the app opens on today's picks by default.
        await page.addInitScript(() => sessionStorage.setItem("kairo-feed-mode", "all"))
        await page.goto("/app")

        const dialog = page.locator(".kr-sutki-match")
        const name = page.locator(".ttm-app-swipe__name").first()
        // Like cards until he comes up (other test users nearby may come first).
        for (let i = 0; i < 25 && !(await dialog.isVisible()); i++) {
          await expect(name).toBeVisible({ timeout: 25_000 })
          const isMark = (await name.innerText()).trim() === peerName
          await page.locator(isMark ? ".ttm-app-feed-actions__btn--like" : ".ttm-app-feed-actions__btn--nope").first().click()
          // Like asks what caught the eye first; "just like" sends it without a reason.
          if (isMark) await page.locator(".kr-reason__skip").click()
          if (isMark) await expect(dialog).toBeVisible({ timeout: 15_000 })
          else await page.waitForTimeout(700)
        }
        await expect(dialog).toBeVisible()

        // Headline in the brand serif (an emotional moment), both photos, the clock in hours and minutes.
        const title = dialog.locator("#match-celebration-title")
        await expect(title).toHaveText("Над вами взошло солнце")
        expect(await title.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Cormorant Garamond")
        await expect(dialog.locator(".kr-sutki-match__photo")).toHaveCount(2)
        await expect(dialog.locator(".kr-sutki-match__clock")).toHaveText(/^(24:00|23:5\d)$/)
        // Headline on two lines, and both buttons fit on the phone screen without scrolling.
        const lines = await title.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)))
        expect(lines).toBeLessThanOrEqual(2)
        const later = dialog.locator(".lv-match__secondary")
        const box = await later.boundingBox()
        expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height)

        // Sky and ink follow the theme; the main button is a solid pill.
        const [bg, ink] = await dialog.evaluate((el) => [getComputedStyle(el).backgroundImage, getComputedStyle(el).color])
        const cta = dialog.locator(".lv-match__primary")
        await expect(cta).toContainText(peerName)
        const ctaBg = await cta.evaluate((el) => getComputedStyle(el).backgroundColor)
        if (theme === "light") {
          expect(bg).toContain("rgb(214, 227, 245)")
          expect(ink).toBe("rgb(33, 28, 56)")
          expect(ctaBg).toBe("rgb(42, 35, 70)")
        } else {
          expect(bg).toContain("rgb(21, 19, 43)")
          expect(ink).toBe("rgb(245, 235, 221)")
          expect(ctaBg).toBe("rgb(245, 235, 221)")
        }

        if (process.env.SHOT_DIR) {
          await page.waitForTimeout(900)
          await page.screenshot({ path: `${process.env.SHOT_DIR}/match-${theme}.png` })
        }

        // "Write" opens the chat with him.
        await cta.click()
        await expect(page).toHaveURL(/tab=chat/, { timeout: 15_000 })
        await browserCtx.close()
      } finally {
        await a.dispose()
        await b.dispose()
      }
    })
  }
})

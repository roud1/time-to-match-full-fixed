import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Profile in the "Сутки" design: the photo across the top with «Профиль» over it and a link to
 * settings, then name and age in Cormorant Garamond, the city, the story and the interests (saved on the
 * server, as for anyone who signed in on a new phone), and «Редактировать профиль».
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

test.describe("Profile: Сутки design @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  for (const theme of ["light", "dark"] as const) {
    test(`photo, name, story, interests and edit (${theme} theme)`, async ({ browser }) => {
      test.setTimeout(120_000)
      const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
      try {
        const u = await registerUserViaApi(api, createTestUser("pf"))
        await markEmailVerified(u.email)
        const bio = "Ищу человека, с которым можно встретить рассвет на крыше."
        await withDb(async (sql) => {
          await sql`UPDATE users SET name='Саша', profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
            name: "Саша",
            birthdate: `${new Date().getFullYear() - 29}-01-01`,
            customCity: "Москва",
            bio,
            photoUrls: ["/demo/people/demo-3.jpg", "/demo/people/demo-1.jpg", "/demo/people/demo-2.jpg"],
            sensitiveDataConsentAt: new Date().toISOString(),
          })} WHERE id=${u.id}`
          await sql`INSERT INTO user_interests (user_id, interest_id)
            SELECT ${u.id}, id FROM interests WHERE slug IN ('movies','travel','music') ON CONFLICT DO NOTHING`
        })

        const phone = devices["Pixel 7"]
        const browserCtx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await api.storageState(),
          baseURL,
          locale: "ru-RU",
        })
        await browserCtx.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
        await browserCtx.addInitScript((t) => {
          localStorage.setItem("lv-theme", t)
          localStorage.setItem("locale", "ru")
        }, theme)
        const page = await browserCtx.newPage()
        await page.goto("/profile")

        const me = page.locator(".kr-me")
        // No big screen title: the photo, then the name with the age beside it, in the UI font.
        await expect(me.locator(".kr-me__screen")).toHaveCount(0)
        const name = me.locator(".kr-me__name")
        await expect(name.locator(".kr-me__first")).toHaveText("Саша", { timeout: 25_000 })
        await expect(name.locator(".kr-me__age")).toHaveText("29")
        expect(await name.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Manrope")
        await expect(me.locator(".kr-me__bio")).toHaveText(bio)
        // Interests saved only on the server are shown by name.
        await expect(me.locator(".kr-me__tag")).toHaveText(["Кино", "Музыка", "Путешествия"], { timeout: 15_000 })
        await expect(me.locator(".kr-me__settings")).toHaveAttribute("href", "/settings")

        // The photo starts at the very top: no strip above it.
        const top = await me.locator(".kr-me__hero").evaluate((el) => el.getBoundingClientRect().top)
        expect(top).toBeLessThanOrEqual(1)

        // Calm background, ink by theme (Quiet Luxury palette).
        const bg = await page.locator(".ttm-profile-page").evaluate((el) => getComputedStyle(el).backgroundImage)
        const ink = await name.evaluate((el) => getComputedStyle(el).color)
        if (theme === "light") {
          expect(bg).toContain("linear-gradient")
          expect(ink).toBe("rgb(33, 28, 56)")
        } else {
          expect(bg).toContain("rgb(21, 19, 43)")
          expect(ink).toBe("rgb(245, 235, 221)")
        }

        if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/profile-${theme}.png` })

        // All photos can be browsed: one bar per photo; a tap on the right half or a swipe moves on.
        const hero = me.locator(".kr-me__hero")
        await expect(hero.locator(".kr-me__slide")).toHaveCount(3)
        const dots = hero.locator(".kr-me__dot")
        await expect(dots).toHaveCount(3)
        await expect(dots.nth(0)).toHaveAttribute("aria-current", "true")
        const box = (await hero.boundingBox())!
        await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.6)
        await expect(dots.nth(1)).toHaveAttribute("aria-current", "true")
        const track = hero.locator(".kr-me__track")
        await expect
          .poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth)))
          .toBe(1)
        // Swipe (scroll) to the last photo.
        await track.evaluate((el) => el.scrollTo({ left: el.clientWidth * 2 }))
        await expect(dots.nth(2)).toHaveAttribute("aria-current", "true")
        await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.6)
        await expect(dots.nth(1)).toHaveAttribute("aria-current", "true")

        // «Редактировать профиль» opens the form.
        await me.locator(".kr-me__edit").click()
        await expect(page.locator(".lv-edit")).toBeVisible({ timeout: 15_000 })
        await browserCtx.close()
      } finally {
        await api.dispose()
      }
    })
  }
})

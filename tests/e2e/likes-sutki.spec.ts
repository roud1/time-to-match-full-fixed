import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Likes in the "Сутки" design: «Вам симпатизируют», the people who liked you as tall photo cards.
 * Without Premium the cards are blurred and nameless, with the button to open Premium; with
 * Premium they carry name and age and a heart that likes back (which makes a match).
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

test.describe("Likes: Сутки design @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("blurred cards without Premium, named cards and like back with Premium", async ({ browser }) => {
    test.setTimeout(150_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const me = await ctx()
    const fans = [
      ["Ника", "/demo/people/demo-5.jpg"],
      ["Ева", "/demo/people/demo-7.jpg"],
      ["Соня", "/demo/people/demo-9.jpg"],
    ] as const
    const fanCtx = await Promise.all(fans.map(() => ctx()))
    try {
      const ua = await registerUserViaApi(me, createTestUser("lk-a"))
      await markEmailVerified(ua.email)
      const ids: string[] = []
      for (const [i] of fans.entries()) {
        const u = await registerUserViaApi(fanCtx[i], createTestUser(`lk-${i}`))
        await markEmailVerified(u.email)
        ids.push(u.id)
      }
      await withDb(async (sql) => {
        const all = [[ua.id, "Марк", "male", "/demo/people/demo-4.jpg"], ...fans.map(([n, ph], i) => [ids[i], n, "female", ph])]
        for (const [id, name, gender, photo] of all) {
          await sql`UPDATE users SET name=${name}, gender=${gender}, profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
            name,
            birthdate: "1999-01-01",
            photoUrls: [photo],
            sensitiveDataConsentAt: new Date().toISOString(),
          })} WHERE id=${id}`
        }
      })
      for (const [i] of fans.entries()) {
        const r = await fanCtx[i].post("/api/discover/like", { data: { targetUserId: ua.id } })
        expect(r.ok()).toBeTruthy()
      }

      const phone = devices["Pixel 7"]
      const open = async (theme: "light" | "dark") => {
        const browserCtx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await me.storageState(),
          baseURL,
          locale: "ru-RU",
        })
        await browserCtx.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
        await browserCtx.addInitScript((t) => {
          localStorage.setItem("lv-theme", t)
          localStorage.setItem("locale", "ru")
        }, theme)
        const page = await browserCtx.newPage()
        await page.goto("/app?tab=likes")
        return { page, browserCtx }
      }

      // Without Premium: blurred cards without names, the Premium button.
      {
        const { page, browserCtx } = await open("light")
        await expect(page.locator(".ttm-app-likes__title")).toHaveText("Вам симпатизируют", { timeout: 25_000 })
        const tiles = page.locator(".kr-likes__tile.is-hidden")
        await expect(tiles).toHaveCount(3)
        await expect(page.locator(".kr-likes__name")).toHaveCount(0)
        await expect(page.locator(".kr-likes__cta")).toBeVisible()
        expect(await page.locator(".ttm-app-likes__title").evaluate((el) => getComputedStyle(el).fontFamily)).toContain(
          "Cormorant Garamond",
        )
        const bg = await page.locator(".ttm-native-app--likes").evaluate((el) => getComputedStyle(el).backgroundImage)
        expect(bg).toContain("linear-gradient")
        if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/likes-free-light.png` })
        await browserCtx.close()
      }

      // With Premium: names and ages on the cards; the heart likes back and makes a match.
      await withDb(
        (sql) => sql`INSERT INTO user_subscriptions (user_id, plan, status, premium_until)
          VALUES (${ua.id}, 'free', 'active', ${new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)})`,
      )
      for (const theme of ["light", "dark"] as const) {
        const { page, browserCtx } = await open(theme)
        await expect(page.locator(".kr-likes__tile:not(.is-hidden)")).toHaveCount(3, { timeout: 25_000 })
        await expect(page.locator(".kr-likes__name", { hasText: "Ева" })).toBeVisible()
        await expect(page.locator(".kr-likes__cta")).toHaveCount(0)
        if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/likes-premium-${theme}.png` })
        if (theme === "dark") {
          await page.getByRole("button", { name: /Ника$/ }).click()
          await expect(page.locator(".kr-sutki-match")).toBeVisible({ timeout: 15_000 })
          await expect(page.locator(".kr-sutki-match .lv-match__primary")).toContainText("Ника")
        }
        await browserCtx.close()
      }
    } finally {
      await me.dispose()
      await Promise.all(fanCtx.map((c) => c.dispose()))
    }
  })
})

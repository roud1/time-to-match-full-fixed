import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Map («Карта») in the app: real people only, placed on one square plane with the rings.
 * - pins never cover each other or your own marker, and stay inside the stage;
 * - the rings are not cut off and the chosen person's card reaches down to the dock;
 * - the card shows the age from the date of birth and the city in the app's language;
 * - a like sent from the map that makes a match opens the match screen;
 * - the filters dialog has a name and its fields have labels.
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

function ageFrom(birth: string) {
  const b = new Date(birth)
  const now = new Date()
  let age = now.getFullYear() - b.getFullYear()
  const m = now.getMonth() - b.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--
  return age
}

test.describe("Map screen @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("pins do not overlap, rings fit, card is localized, a like from the map can match", async ({ browser }) => {
    test.setTimeout(150_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const tag = String(Date.now()).slice(-6)
    const viewerApi = await ctx()
    const viewer = await registerUserViaApi(viewerApi, createTestUser("map-v"))
    // Three people almost on one spot (their pins used to pile up) and one further away.
    const spots = [
      [49.8402, 24.0301],
      [49.8403, 24.0302],
      [49.8404, 24.0300],
      [49.87, 24.08],
    ] as const
    const people: { api: APIRequestContext; id: string; name: string }[] = []
    const birth = "1994-03-09"
    try {
      await markEmailVerified(viewer.email)
      for (let i = 0; i < spots.length; i++) {
        const api = await ctx()
        const u = await registerUserViaApi(api, createTestUser(`map-${i}`))
        await markEmailVerified(u.email)
        people.push({ api, id: u.id, name: `Карт${i}${tag}` })
      }
      await withDb(async (sql) => {
        await sql`UPDATE users SET name='Вера', gender='female', location_city='Lviv', location_country='UA',
          latitude=49.84, longitude=24.03, location_updated_at=now(),
          profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
            name: "Вера",
            cityId: "lviv",
            photoUrls: ["/demo/people/demo-3.jpg"],
            lookingFor: "men",
            sensitiveDataConsentAt: new Date().toISOString(),
          })} WHERE id=${viewer.id}`
        for (let i = 0; i < people.length; i++) {
          const p = people[i]
          // Date of birth only in users.birth_date (no profile.birthdate): the map must still show the real age.
          await sql`UPDATE users SET name=${p.name}, gender='male', location_city='Lviv', location_country='UA',
            latitude=${spots[i][0]}, longitude=${spots[i][1]}, location_updated_at=now(), birth_date=${birth},
            profile = (COALESCE(profile,'{}'::jsonb) - 'birthdate') || ${sql.json({
              name: p.name,
              cityId: "lviv",
              photoUrls: [`/demo/people/demo-${10 + i}.jpg`],
              lookingFor: "women",
              sensitiveDataConsentAt: new Date().toISOString(),
            })} WHERE id=${p.id}`
        }
      })
      // The far one already likes the viewer: a like back from the map is a match.
      const far = people[3]
      const pre = await far.api.post("/api/discover/like", { data: { targetUserId: viewer.id } })
      expect(pre.ok()).toBeTruthy()

      const phone = devices["iPhone 13"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await viewerApi.storageState(),
        baseURL,
        locale: "ru-RU",
        geolocation: { latitude: 49.84, longitude: 24.03 },
        permissions: ["geolocation"],
      })
      await browserCtx.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
      await browserCtx.addInitScript(() => localStorage.setItem("ttm-welcome-seen", "1"))
      const page = await browserCtx.newPage()
      await page.goto("/app?tab=map")

      const ours = page.locator(".ttm-app-map__pin").filter({ has: page.locator("img") })
      for (const p of people) {
        await expect(page.locator(`.ttm-app-map__pin[aria-label^="${p.name},"]`)).toBeVisible({ timeout: 25_000 })
      }
      expect(await ours.count()).toBeGreaterThanOrEqual(4)

      // No two pins cover each other; none covers "you"; all inside the stage; rings are whole.
      const geo = await page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect()
        const stage = box(document.querySelector(".ttm-app-map__stage")!)
        const me = box(document.querySelector(".ttm-app-map__me")!)
        const outer = box(document.querySelector(".ttm-app-map__ring--outer")!)
        const pins = [...document.querySelectorAll(".ttm-app-map__pin")].map((e) => {
          const b = box(e)
          return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2, b }
        })
        let minGap = Infinity
        for (let i = 0; i < pins.length; i++)
          for (let j = i + 1; j < pins.length; j++)
            minGap = Math.min(minGap, Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y) - pins[i].r - pins[j].r)
        const meX = me.left + me.width / 2
        const meY = me.top + me.height / 2
        const meGap = Math.min(...pins.map((p) => Math.hypot(p.x - meX, p.y - meY) - p.r - me.width / 2))
        const inside = pins.every((p) => p.b.left >= stage.left - 1 && p.b.right <= stage.right + 1 && p.b.top >= stage.top - 1 && p.b.bottom <= stage.bottom + 1)
        const ringInside = outer.top >= stage.top - 1 && outer.bottom <= stage.bottom + 1 && outer.left >= stage.left - 1 && outer.right <= stage.right + 1
        const card = document.querySelector(".ttm-app-map__person")?.getBoundingClientRect()
        const dock = document.querySelector(".ttm-app-dock")?.getBoundingClientRect()
        return { minGap, meGap, inside, ringInside, cardToDock: card && dock ? dock.top - card.bottom : null }
      })
      expect(geo.minGap).toBeGreaterThanOrEqual(-1)
      expect(geo.meGap).toBeGreaterThanOrEqual(-1)
      expect(geo.inside).toBe(true)
      expect(geo.ringInside).toBe(true)
      expect(geo.cardToDock).not.toBeNull()
      expect(geo.cardToDock!).toBeLessThan(32)

      // The card: real age (from users.birth_date) and the city in Russian.
      await page.locator(`.ttm-app-map__pin[aria-label^="${far.name},"]`).click()
      const meta = page.locator(".ttm-app-map__person-meta")
      await expect(meta).toHaveText(`${ageFrom(birth)}, Львов`)

      // Filters: a named dialog with labelled fields.
      await page.locator(".ttm-app-map__icon-btn").click()
      const dialog = page.getByRole("dialog", { name: "Фильтры" })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByLabel("Возраст от")).toBeVisible()
      await expect(dialog.getByLabel("Цель знакомства")).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()

      // Like back from the map → the match screen.
      await page.locator(".ttm-app-map__open").click()
      await page.getByRole("button", { name: "Нравится" }).click()
      await expect(page.locator(".lv-match")).toBeVisible({ timeout: 15_000 })
      await browserCtx.close()
    } finally {
      await viewerApi.dispose()
      for (const p of people) await p.api.dispose()
    }
  })
})

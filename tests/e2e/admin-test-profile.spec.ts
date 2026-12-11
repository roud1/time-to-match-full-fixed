import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * The admin's test profile: created from the admin panel API, shown in the admin's Discover with
 * the test-profile flag, never shown to ordinary users, removable.
 */

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

async function requireProductionDb(request: APIRequestContext): Promise<void> {
  const res = await request.get("/api/ready")
  const body = (await res.json()) as { mode?: string; database?: string }
  test.skip(body.mode !== "production" || body.database !== "ok", "Requires Postgres")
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

type DiscoverBody = { profiles: Array<{ id: string; isDemo?: boolean }> }

test.describe("Admin test profile @db", () => {
  test.beforeEach(async ({ request }) => requireProductionDb(request))

  test("visible to admins only, with the test flag; regular users cannot create it", async () => {
    const adminCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const userCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    try {
      const admin = await registerUserViaApi(adminCtx, createTestUser("tp-admin"))
      const user = await registerUserViaApi(userCtx, createTestUser("tp-user"))
      await markEmailVerified(admin.email)
      await markEmailVerified(user.email)

      // Not an admin yet: refused.
      expect((await adminCtx.post("/api/admin/test-profile")).status()).toBe(403)
      expect((await userCtx.post("/api/admin/test-profile")).status()).toBe(403)

      await withDb((sql) => sql`UPDATE users SET role = 'admin', gender = 'male' WHERE id = ${admin.id}`)
      const created = await adminCtx.post("/api/admin/test-profile")
      expect(created.ok()).toBeTruthy()
      const { profile } = (await created.json()) as { profile: { id: string; gender: string } }
      expect(profile.gender).toBe("female")

      const adminFeed = (await (await adminCtx.get("/api/discover")).json()) as DiscoverBody
      const card = adminFeed.profiles.find((p) => p.id === profile.id)
      expect(card, "admin sees the test profile").toBeTruthy()
      expect(card?.isDemo).toBe(true)

      const userFeed = (await (await userCtx.get("/api/discover")).json()) as DiscoverBody
      expect(userFeed.profiles.some((p) => p.id === profile.id), "regular user never sees it").toBeFalsy()

      // A shared test profile the admin already skipped comes back when the button is pressed again.
      const shared = await withDb((sql) => sql<{ id: string }[]>`SELECT u.id FROM users u
        WHERE u.profile->>'demo' = 'true' AND u.email_normalized NOT LIKE 'kairo-test-%' AND u.id <> ${profile.id} LIMIT 1`)
      if (shared[0]) {
        await withDb((sql) => sql`INSERT INTO discover_passes (from_user, to_user) VALUES (${admin.id}, ${shared[0].id})
          ON CONFLICT DO NOTHING`)
      }

      // Creating again refreshes the same profile (one per admin).
      const again = (await (await adminCtx.post("/api/admin/test-profile")).json()) as {
        profile: { id: string; sharedCount: number }
      }
      expect(again.profile.id).toBe(profile.id)
      expect(typeof again.profile.sharedCount).toBe("number")
      if (shared[0]) {
        expect(again.profile.sharedCount).toBeGreaterThan(0)
        const left = await withDb((sql) => sql`SELECT 1 FROM discover_passes
          WHERE from_user = ${admin.id} AND to_user = ${shared[0].id}`)
        expect(left.length, "the skipped shared profile is back in the feed").toBe(0)
      }

      const deleted = await adminCtx.delete("/api/admin/test-profile")
      expect(((await deleted.json()) as { deleted: boolean }).deleted).toBe(true)
      const after = (await (await adminCtx.get("/api/discover")).json()) as DiscoverBody
      expect(after.profiles.some((p) => p.id === profile.id)).toBeFalsy()
    } finally {
      await adminCtx.dispose()
      await userCtx.dispose()
    }
  })

  test("test profiles reach an admin whatever their age range and radius; never a regular user", async () => {
    const adminCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const userCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const demoCtx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    try {
      const admin = await registerUserViaApi(adminCtx, createTestUser("tp-range-admin"))
      const user = await registerUserViaApi(userCtx, createTestUser("tp-range-user"))
      const demo = await registerUserViaApi(demoCtx, createTestUser("tp-range-demo"))
      const year = new Date().getFullYear()
      await withDb(async (sql) => {
        // A shared test profile: a woman of 23, far away.
        await sql`UPDATE users SET name = 'Тест', gender = 'female', latitude = -33.9, longitude = 18.4,
          profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
            demo: true,
            gender: "female",
            birthdate: `${year - 23}-03-01`,
            photoUrls: ["/demo/people/demo-5.jpg"],
          })} WHERE id = ${demo.id}`
        // Admin and regular user: men looking for women of 40–45 within 5 km, in Berlin.
        for (const [id, role] of [
          [admin.id, "admin"],
          [user.id, "user"],
        ] as const) {
          await sql`UPDATE users SET role = ${role}, gender = 'male', latitude = 52.52, longitude = 13.405,
            age_min = 40, age_max = 45, max_distance = 5,
            profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({ lookingFor: "women", photoUrls: ["/demo/people/demo-2.jpg"] })}
            WHERE id = ${id}`
        }
      })
      const feedIds = async (ctx: APIRequestContext) =>
        ((await (await ctx.get("/api/discover?limit=120")).json()) as DiscoverBody).profiles.map((p) => p.id)
      const pickIds = async (ctx: APIRequestContext) =>
        (
          (await (await ctx.get("/api/discover/daily?tz=Europe/Berlin&locale=uk")).json()) as {
            picks: { profile: { id: string } }[]
          }
        ).picks.map((p) => p.profile.id)

      // Pressing the button reports the shared profiles of the gender the admin looks for.
      const created = (await (await adminCtx.post("/api/admin/test-profile")).json()) as {
        profile: { id: string; gender: string; sharedCount: number; sharedForYou: number }
      }
      expect(created.profile.gender).toBe("female")
      expect(created.profile.sharedForYou).toBeGreaterThan(0)
      expect(created.profile.sharedForYou).toBeLessThanOrEqual(created.profile.sharedCount)

      expect(await feedIds(adminCtx)).toEqual(expect.arrayContaining([demo.id, created.profile.id]))
      expect(await pickIds(adminCtx)).toEqual(expect.arrayContaining([demo.id, created.profile.id]))
      expect(await feedIds(userCtx)).not.toContain(demo.id)
      expect(await pickIds(userCtx)).not.toContain(demo.id)
      expect(await feedIds(userCtx)).not.toContain(created.profile.id)

      // "Not now" on a test profile is forgotten when the button is pressed again.
      expect(
        (await adminCtx.post("/api/discover/daily/not-now", { data: { targetUserId: demo.id, tz: "Europe/Berlin" } })).ok()
      ).toBeTruthy()
      await adminCtx.post("/api/admin/test-profile")
      const again = (await (await adminCtx.get("/api/discover/daily?tz=Europe/Berlin&locale=uk")).json()) as {
        picks: { profile: { id: string }; status: string }[]
      }
      expect(again.picks.find((p) => p.profile.id === demo.id)?.status).toBe("new")
      await adminCtx.delete("/api/admin/test-profile")
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN (SELECT id FROM users WHERE email LIKE 'tp-range-demo-%')`)
      await adminCtx.dispose()
      await userCtx.dispose()
      await demoCtx.dispose()
    }
  })

  test("an admin's feed loads once and does not keep reloading", async ({ browser }) => {
    test.setTimeout(60_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const admin = await registerUserViaApi(api, createTestUser("tp-loop"))
    try {
      await markEmailVerified(admin.email)
      await withDb((sql) => sql`UPDATE users SET role = 'admin', gender = 'male', location_city = 'Berlin',
        latitude = 52.52, longitude = 13.405,
        profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({ sensitiveDataConsentAt: new Date().toISOString() })}
        WHERE id = ${admin.id}`)
      await withDb((sql) => sql`INSERT INTO user_photos (user_id, url, position, is_primary)
        VALUES (${admin.id}, '/demo/people/demo-2.jpg', 0, true)`)
      const { profile } = (await (await api.post("/api/admin/test-profile")).json()) as { profile: { id: string } }

      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
      })
      const page = await ctx.newPage()
      // The full feed (one card at a time); the app opens on today's picks by default.
      await page.addInitScript(() => sessionStorage.setItem("kairo-feed-mode", "all"))
      let discoverCalls = 0
      page.on("request", (req) => {
        if (new URL(req.url()).pathname === "/api/discover") discoverCalls++
      })
      await page.goto("/app")
      await expect(page.locator(".ttm-app-swipe").first()).toBeVisible({ timeout: 20_000 })
      // Admins have Premium without an end date: syncing it used to announce a profile change on
      // every sync, which reloaded the feed and the subscription in an endless loop.
      const settled = discoverCalls
      await page.waitForTimeout(5000)
      expect(discoverCalls - settled, "no further feed reloads while idle").toBeLessThanOrEqual(1)
      expect(discoverCalls).toBeLessThanOrEqual(4)
      await ctx.close()
      await api.delete("/api/admin/test-profile")
      expect(profile.id).toBeTruthy()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${admin.id}`)
      await api.dispose()
    }
  })
})

import { test, expect, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Google Play requirements for a dating app that the site itself must meet:
 * public account-deletion and child-safety pages, adults only (18+) on the server,
 * no web checkout inside the Android app (Play billing policy).
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Google Play policy pages", () => {
  test("account deletion page is public and explains the steps", async ({ page }) => {
    await page.goto("/delete-account")
    expect(page.url()).toContain("/delete-account")
    await expect(page.locator("h1")).toHaveText(/Kairo/)
    await expect(page.locator("ol li")).toHaveCount(3)
    await expect(page.getByTestId("delete-account-cta")).toHaveAttribute("href", "/settings")
  })

  test("child safety standards page is public and names CSAE / CSAM", async ({ page }) => {
    await page.goto("/child-safety")
    expect(page.url()).toContain("/child-safety")
    await expect(page.locator("main")).toContainText("CSAE")
    await expect(page.locator("main")).toContainText("CSAM")
    await expect(page.locator("main")).toContainText("Kairo")
    await expect(page.locator("main")).toContainText("18")
  })
})

test.describe("Adults only and payments @db", () => {
  test("a date of birth under 18 is refused; such a profile never shows in Discover", async () => {
    const a = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const b = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const ua = await registerUserViaApi(a, createTestUser("pp-a"))
    const ub = await registerUserViaApi(b, createTestUser("pp-b"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      const now = new Date()
      const minor = `${now.getFullYear() - 16}-01-15`
      const adult = `${now.getFullYear() - 25}-01-15`
      const refused = await b.put("/api/user/profile", { data: { profile: { birthdate: minor } } })
      expect(refused.status()).toBe(400)
      expect(((await refused.json()) as { error?: string }).error).toBe("under_18")
      expect((await b.put("/api/user/profile", { data: { profile: { birthdate: "not-a-date" } } })).status()).toBe(400)
      expect((await b.put("/api/user/profile", { data: { profile: { birthdate: adult } } })).ok()).toBe(true)

      // B is a normal visible profile…
      await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({ photoUrls: ["/demo/people/demo-5.jpg"] })} WHERE id IN ${sql([ua.id, ub.id])}`
      const ids = async () =>
        ((await (await a.get("/api/discover?limit=200&maxDistance=500")).json()) as { profiles: { id: string }[] }).profiles.map((p) => p.id)
      expect(await ids()).toContain(ub.id)
      // …until the stored date of birth says under 18 (e.g. written before this check existed).
      await sql`UPDATE users SET profile = profile || ${sql.json({ birthdate: minor })} WHERE id = ${ub.id}`
      expect(await ids()).not.toContain(ub.id)
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`
      await sql.end()
      await a.dispose()
      await b.dispose()
    }
  })

  test("no web checkout inside the Android app", async () => {
    const app = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL, "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile TTMApp/1" },
    })
    const ready = (await (await app.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const u = await registerUserViaApi(app, createTestUser("pp-pay"))
    try {
      for (const path of ["/api/subscription/checkout", "/api/billing/checkout"]) {
        const res = await app.post(path, { data: { plan: "premium" } })
        const body = (await res.json()) as { configured?: boolean; url?: string }
        expect(body.url, path).toBeUndefined()
        expect(body.configured, path).toBe(false)
      }
    } finally {
      const { default: postgres } = await import("postgres")
      const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
      await sql`DELETE FROM users WHERE id = ${u.id}`
      await sql.end()
      await app.dispose()
    }
  })
})

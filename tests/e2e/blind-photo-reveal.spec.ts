import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * A match that came from a blind date keeps both photos hidden when the reveal did not reach
 * 100 % during the date. In the regular chat each person can agree to show them; the photos open
 * only once both agreed. Before, such a match showed an empty silhouette forever.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

function discoverIdToNumeric(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return 200_000 + (Math.abs(h) % 700_000)
}

test.describe("Photos after a blind-date match @db", () => {
  test("both agree in the chat → the photos open", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const ua = await registerUserViaApi(a, createTestUser("bpr-a"))
    const ub = await registerUserViaApi(b, createTestUser("bpr-b"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      const consentAt = new Date().toISOString()
      await a.put("/api/user/profile", { data: { profile: { sensitiveDataConsentAt: consentAt } } })
      await b.put("/api/user/profile", {
        data: { profile: { photoUrls: ["/demo/people/demo-3.jpg"], sensitiveDataConsentAt: consentAt } },
      })
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      // The match came from a blind date whose reveal stopped at 25 %.
      await sql`
        INSERT INTO blind_date_rooms (user_a, user_b, status, ends_at, decide_until, closed_at, reveal_level, match_id)
        SELECT ${ua.id}, ${ub.id}, 'closed', now() - interval '1 hour', now() - interval '50 minutes', now(), 25, m.id
        FROM matches m
        WHERE m.user1_id = LEAST(${ua.id}::uuid, ${ub.id}::uuid) AND m.user2_id = GREATEST(${ua.id}::uuid, ${ub.id}::uuid)
      `
      const before = ((await (await a.get("/api/matches")).json()) as { matches: { peerPhoto?: string | null }[] }).matches[0]
      expect(before.peerPhoto).toBeNull()

      const phone = devices["Pixel 7"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      const page = await browserCtx.newPage()
      await page.goto(`/app?tab=chat&with=${discoverIdToNumeric(ub.id)}`)
      const bar = page.getByTestId("blind-photo-reveal")
      await expect(bar).toBeVisible({ timeout: 20_000 })
      await bar.getByRole("button").click()
      // A agreed: waiting for B, a way to take it back, photo still hidden.
      await expect(bar.getByRole("button")).toHaveText(/Отменить|Cancel/)
      expect((await a.get(`/api/photos/${ub.id}/0`)).status()).toBe(404)
      if (process.env.BPR_SCREENSHOT) await page.screenshot({ path: process.env.BPR_SCREENSHOT })

      // B agrees from the other phone → the photos open; A's chat drops the bar.
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      const state = await (await b.post(`/api/matches/${mb}/reveal-photo`, { data: { consent: true } })).json()
      expect(state).toEqual({ hidden: false, mine: true, peer: true })
      await page.reload()
      await expect(page.getByTestId("blind-photo-reveal")).toHaveCount(0, { timeout: 20_000 })
      const after = ((await (await a.get("/api/matches")).json()) as { matches: { peerPhoto?: string | null }[] }).matches[0]
      expect(after.peerPhoto).toBe("/demo/people/demo-3.jpg")
      await browserCtx.close()
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`
      await sql.end()
      await a.dispose()
      await b.dispose()
    }
  })
})

import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Chat list in the "Сутки" design: conversations grouped by their sky ("Скоро закат" under 4 hours,
 * "Впереди ещё день" otherwise), a small sky on the right with the hours left (night / evening /
 * day), the title in Cormorant Garamond and the sky behind the list.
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

test.describe("Chats: Сутки design @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("grouped by hours left, compact time left, title in the UI font", async ({ browser }) => {
    test.setTimeout(150_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const me = await ctx()
    const peers = [
      { name: "Кирилл", hours: 2, sky: "night", photo: "/demo/people/demo-12.jpg" },
      { name: "Дима", hours: 8, sky: "dusk", photo: "/demo/people/demo-14.jpg" },
      { name: "Марк", hours: 22, sky: "day", photo: "/demo/people/demo-4.jpg" },
    ]
    const peerCtx = await Promise.all(peers.map(() => ctx()))
    try {
      const ua = await registerUserViaApi(me, createTestUser("chs-a"))
      await markEmailVerified(ua.email)
      const ids: string[] = []
      for (const [i, p] of peers.entries()) {
        const u = await registerUserViaApi(peerCtx[i], createTestUser(`chs-${i}`))
        await markEmailVerified(u.email)
        ids.push(u.id)
      }
      await withDb(async (sql) => {
        const all = [[ua.id, "Анна", "female", "/demo/people/demo-3.jpg"], ...peers.map((p, i) => [ids[i], p.name, "male", p.photo])]
        for (const [id, name, gender, photo] of all) {
          await sql`UPDATE users SET name=${name}, gender=${gender}, profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
            name,
            photoUrls: [photo],
            sensitiveDataConsentAt: new Date().toISOString(),
          })} WHERE id=${id}`
        }
      })
      for (const [i, p] of peers.entries()) {
        await me.post("/api/discover/like", { data: { targetUserId: ids[i] } })
        const res = await peerCtx[i].post("/api/discover/like", { data: { targetUserId: ua.id } })
        const { matchId } = (await res.json()) as { matchId: string }
        expect(matchId).toBeTruthy()
        await peerCtx[i].post(`/api/matches/${matchId}/message`, { data: { text: `Привет от ${p.name}` } })
        // Time left of this conversation (both places that keep it; the API's match id is not the row id).
        await withDb(async (sql) => {
          const pair = [ua.id, ids[i]]
          const rows = await sql<{ id: string }[]>`UPDATE matches SET expires_at = now() + ${`${p.hours} hours`}::interval
            WHERE user1_id = ANY(${pair}) AND user2_id = ANY(${pair}) RETURNING id`
          expect(rows).toHaveLength(1)
          await sql`UPDATE likes SET expires_at = now() + ${`${p.hours} hours`}::interval WHERE match_id=${rows[0].id}`
        })
      }

      const phone = devices["Pixel 7"]
      for (const theme of ["light", "dark"] as const) {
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
        await page.goto("/app?tab=chat")

        const soon = page.locator(".ttm-app-chats__group", { has: page.getByRole("heading", { name: "Скоро закончатся" }) })
        const ahead = page.locator(".ttm-app-chats__group", { has: page.getByRole("heading", { name: "Активные знакомства" }) })
        await expect(soon.locator(".ttm-app-chats__row", { hasText: "Кирилл" })).toBeVisible({ timeout: 25_000 })
        await expect(ahead.locator(".ttm-app-chats__row", { hasText: "Дима" })).toBeVisible()
        await expect(ahead.locator(".ttm-app-chats__row", { hasText: "Марк" })).toBeVisible()

        // A compact time-left label; the last hours are marked.
        for (const p of peers) {
          const left = page.locator(".ttm-app-chats__row", { hasText: p.name }).locator(".ql-left")
          await expect(left).toHaveText(/\d+ ч/)
          if (p.hours <= 2) await expect(left).toHaveClass(/is-low/)
          else await expect(left).not.toHaveClass(/is-low/)
        }

        // Orbit: one time ring per match above the list; the centre names the match that ends first.
        const rings = page.locator(".kr-time-rings")
        await expect(rings).toHaveAttribute("aria-label", "Время ваших мэтчей: 3")
        await expect(rings.locator(".kr-time-rings__arc")).toHaveCount(3)
        await expect(rings.locator(".kr-time-rings__arc.is-late")).toHaveCount(1)
        await expect(rings.locator(".kr-time-rings__centre")).toContainText("1 ч")
        await expect(rings.locator(".kr-time-rings__centre")).toContainText("Кирилл")
        // Orbit · Nebula: a fresh ring is drawn with the pink → blue gradient (not a flat colour),
        // and the time-left pill has an orbit-gradient rim.
        const fresh = rings.locator(".kr-time-rings__arc.is-fresh").first()
        expect(await fresh.evaluate((el) => getComputedStyle(el).stroke)).toContain("url(")
        const pill = page.locator(".ttm-app-chats__row", { hasText: "Марк" }).locator(".ql-left")
        expect(await pill.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient")
        if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/chats-${theme}.png` })

        // Title in the UI font; the calm background behind the list.
        const title = page.locator(".ttm-app-chats__title")
        expect(await title.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Onest")
        const bg = await page.locator(".ttm-native-app--chat").evaluate((el) => getComputedStyle(el).backgroundImage)
        expect(bg).toContain("radial-gradient")
        if (theme === "dark") expect(bg).toContain("rgba(255, 79, 160")

        // A row still opens the conversation.
        await page.locator(".ttm-app-chats__row", { hasText: "Дима" }).click()
        await expect(page).toHaveURL(/with=/, { timeout: 15_000 })
        await browserCtx.close()
      }
    } finally {
      await me.dispose()
      await Promise.all(peerCtx.map((c) => c.dispose()))
    }
  })
})

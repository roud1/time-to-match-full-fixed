import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Reactions to chat messages: a tap on the other person's message (a finger, not only a mouse)
 * opens the emoji row; the reaction is saved on the server, survives a reload, is seen by the
 * other person and is removed by tapping it again. Only the two people of the match, only on
 * the other person's messages, only the offered emoji.
 * Also: a long chat (more than one page of messages) still shows its newest messages.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

type Detail = {
  match: { messages: { id: string; body: string; isMine: boolean; reactions?: { mine: string | null; theirs: string | null } }[] }
}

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

test.describe("Chat reactions @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("tap a message → react; saved, seen by the other, removed by tapping again; access rules", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const c = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("rx-a"))
    const ub = await registerUserViaApi(b, createTestUser("rx-b"))
    const uc = await registerUserViaApi(c, createTestUser("rx-c"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      await withDb(
        (sql) => sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
          sensitiveDataConsentAt: new Date().toISOString(),
        })} WHERE id IN ${sql([ua.id, ub.id])}`
      )
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const ma = ((await (await a.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      const sentB = await b.post(`/api/matches/${mb}/message`, { data: { text: "Поставь реакцию" } })
      const msgB = ((await sentB.json()) as { message: { id: string } }).message.id
      const sentA = await a.post(`/api/matches/${ma}/message`, { data: { text: "Моё сообщение" } })
      const msgA = ((await sentA.json()) as { message: { id: string } }).message.id

      // Rules (API).
      expect((await a.post(`/api/matches/${ma}/reaction`, { data: { messageId: msgA, emoji: "❤️" } })).status()).toBe(400)
      expect((await a.post(`/api/matches/${ma}/reaction`, { data: { messageId: msgB, emoji: "🍕" } })).status()).toBe(400)
      expect((await c.post(`/api/matches/${ma}/reaction`, { data: { messageId: msgB, emoji: "❤️" } })).status()).toBe(404)

      // A, on a phone (touch): tap B's message → emoji row → ❤️.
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
      const theirBubble = page.locator(".ttm-chat-bubble--them", { hasText: "Поставь реакцию" })
      await expect(theirBubble).toBeVisible({ timeout: 25_000 })
      await theirBubble.tap()
      const bar = page.getByTestId("reaction-bar")
      await expect(bar).toBeVisible()
      await bar.getByRole("button", { name: "Реакция ❤️" }).tap()
      await expect(bar).toBeHidden()
      await expect(theirBubble.getByTestId("message-reactions")).toHaveText("❤️")

      // Saved: B sees it on their own message; A still sees it after a reload.
      await expect
        .poll(async () => {
          const d = (await (await b.get(`/api/matches/${mb}`)).json()) as Detail
          return d.match.messages.find((m) => m.id === msgB)?.reactions?.theirs ?? null
        })
        .toBe("❤️")
      await page.reload()
      await expect(theirBubble.getByTestId("message-reactions")).toHaveText("❤️", { timeout: 25_000 })

      // Own messages have no emoji row.
      await page.locator(".ttm-chat-bubble--me", { hasText: "Моё сообщение" }).tap()
      await expect(page.getByTestId("reaction-bar")).toHaveCount(0)

      // B's open chat shows A's reaction under B's message.
      const ctxB = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await b.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      const pageB = await ctxB.newPage()
      await pageB.goto(`/app?tab=chat&with=${discoverIdToNumeric(ua.id)}`)
      await expect(
        pageB.locator(".ttm-chat-bubble--me", { hasText: "Поставь реакцию" }).getByTestId("message-reactions")
      ).toHaveText("❤️", { timeout: 25_000 })
      await ctxB.close()

      // Tapping the same emoji again removes it.
      await theirBubble.tap()
      await expect(bar.getByRole("button", { name: "Реакция ❤️" })).toHaveAttribute("aria-pressed", "true")
      await bar.getByRole("button", { name: "Реакция ❤️" }).tap()
      await expect(theirBubble.getByTestId("message-reactions")).toHaveCount(0)
      await expect
        .poll(async () => {
          const d = (await (await a.get(`/api/matches/${ma}`)).json()) as Detail
          return d.match.messages.find((m) => m.id === msgB)?.reactions?.mine ?? null
        })
        .toBeNull()
      await browserCtx.close()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id, uc.id])}`)
      await Promise.all([a.dispose(), b.dispose(), c.dispose()])
    }
  })

  test("a long chat still loads its newest messages", async () => {
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("rx-long-a"))
    const ub = await registerUserViaApi(b, createTestUser("rx-long-b"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const ma = ((await (await a.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      expect((await a.post(`/api/matches/${ma}/message`, { data: { text: "первое" } })).ok()).toBe(true)
      // 80 older messages written straight into the table, then one new message.
      await withDb(async (sql) => {
        const [{ match_id }] = await sql<{ match_id: string }[]>`SELECT match_id FROM match_messages WHERE sender_id = ${ua.id} LIMIT 1`
        await sql`
          INSERT INTO match_messages (match_id, sender_id, body, created_at)
          SELECT ${match_id}, ${ub.id}, 'старое ' || g, now() - make_interval(mins => 200 - g)
          FROM generate_series(1, 80) g
        `
      })
      expect((await a.post(`/api/matches/${ma}/message`, { data: { text: "самое новое" } })).ok()).toBe(true)
      const d = (await (await a.get(`/api/matches/${ma}`)).json()) as Detail
      const bodies = d.match.messages.map((m) => m.body)
      expect(bodies.length).toBe(82)
      expect(bodies[bodies.length - 1]).toBe("самое новое")
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await Promise.all([a.dispose(), b.dispose()])
    }
  })
})

import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Chat without a socket (REST + polling): an own message shows at once, before the server
 * answers, and stays after it does; a message from the other person reaches an open chat within
 * a few seconds; several quick messages keep their order.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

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

test.describe("Chat sending @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    test.skip(Boolean(process.env.NEXT_PUBLIC_SOCKET_URL), "Socket.io path has its own delivery")
  })

  test("own message shows at once; the other's arrives in an open chat", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("cs-a"))
    const ub = await registerUserViaApi(b, createTestUser("cs-b"))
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
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id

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
      const input = page.getByRole("textbox", { name: "Сообщение..." })
      await expect(input).toBeVisible({ timeout: 25_000 })
      const send = page.getByRole("button", { name: "Отправить" })
      const log = page.getByRole("log")

      // Hold the server's answer: the message must already be on screen.
      let release: () => void = () => {}
      const held = new Promise<void>((r) => (release = r))
      await page.route("**/api/matches/*/message", async (route) => {
        await held
        await route.continue()
      })
      await input.click()
      await input.pressSequentially("Привет!")
      await send.click()
      await expect(log.getByText("Привет!")).toBeVisible({ timeout: 1_500 })
      // A second message can follow before the first is confirmed.
      await input.pressSequentially("Как дела?")
      await send.click()
      await expect(log.getByText("Как дела?")).toBeVisible({ timeout: 1_500 })
      release()

      // Both saved, in order, and still shown once each.
      await expect
        .poll(async () => {
          const res = await b.get(`/api/matches/${mb}`)
          const body = (await res.json()) as { match: { messages: { body: string }[] } }
          return body.match.messages.map((m) => m.body)
        }, { timeout: 15_000 })
        .toEqual(["Привет!", "Как дела?"])
      await expect(log.getByText("Привет!")).toHaveCount(1)
      await expect(log.getByText("Как дела?")).toHaveCount(1)

      // The other person answers: shows up in the open chat without reopening it.
      await b.post(`/api/matches/${mb}/message`, { data: { text: "Отлично, а у тебя?" } })
      await expect(log.getByText("Отлично, а у тебя?")).toBeVisible({ timeout: 8_000 })
      await browserCtx.close()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await a.dispose()
      await b.dispose()
    }
  })
})

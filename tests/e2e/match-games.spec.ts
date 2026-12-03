import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi, type RegisteredUser } from "./helpers/test-user"

/**
 * Games for two in a regular match chat (not a blind date): the same games, played by the two
 * people of the match only, answers hidden until both answered, closed when the match expires.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

type Snap = {
  game: null | {
    id: string
    key: string
    status: string
    current: number
    total: number
    round: null | { index: number; kind: string; mine: unknown; theirs: unknown; peerAnswered: boolean }
    history: { index: number; mine: { choice?: number } | null; theirs: { choice?: number } | null; matched: boolean | null }[]
    result: null | { answered: number; comparable: number; matches: number }
  }
  startedBy: "me" | "peer" | null
  played: { key: string }[]
  canPlay: boolean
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

async function couple(prefix: string) {
  const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
  const a = await ctx()
  const b = await ctx()
  const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
  test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  const ua = await registerUserViaApi(a, createTestUser(`${prefix}-a`))
  const ub = await registerUserViaApi(b, createTestUser(`${prefix}-b`))
  await markEmailVerified(ua.email)
  await markEmailVerified(ub.email)
  await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
  await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
  const ma = ((await (await a.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
  const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
  return { a, b, ua, ub, ma, mb }
}

const snap = async (api: APIRequestContext, matchId: string): Promise<Snap> => {
  const res = await api.get(`/api/matches/${matchId}/games`)
  expect(res.ok(), await res.text()).toBe(true)
  return (await res.json()) as Snap
}

async function cleanup(users: RegisteredUser[], ...apis: APIRequestContext[]) {
  await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql(users.map((u) => u.id))}`)
  await Promise.all(apis.map((x) => x.dispose()))
}

test.describe("Games for two in a match chat @db", () => {
  test("a full game: invite, hidden answers, reveal, result; outsiders locked out", async () => {
    test.setTimeout(90_000)
    const { a, b, ua, ub, ma, mb } = await couple("mg")
    const c = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const uc = await registerUserViaApi(c, createTestUser("mg-c"))
    try {
      expect((await snap(a, ma)).game).toBeNull()
      const started = await a.post(`/api/matches/${ma}/games`, { data: { game: "this_or_that" } })
      expect(started.ok()).toBe(true)
      const s0 = (await started.json()) as Snap
      expect(s0.game?.status).toBe("active")
      expect(s0.game?.total).toBe(5)
      expect(s0.startedBy).toBe("me")
      // Only one game at a time.
      expect((await b.post(`/api/matches/${mb}/games`, { data: { game: "spark" } })).status()).toBe(409)

      // B sees the invitation.
      const sb = await snap(b, mb)
      expect(sb.startedBy).toBe("peer")
      expect(sb.game?.round?.index).toBe(0)
      const gameId = sb.game!.id

      // A answers round 0 → B sees that A answered, but not what.
      await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: gameId, round: 0, answer: { choice: 1 } } })
      const sb1 = await snap(b, mb)
      expect(sb1.game?.round?.peerAnswered).toBe(true)
      expect(sb1.game?.round?.theirs).toBeNull()
      expect(sb1.game?.round?.mine).toBeNull()
      expect(sb1.game?.history.length).toBe(0)
      // Answering the same round twice is refused.
      expect(
        (await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: gameId, round: 0, answer: { choice: 0 } } })).status()
      ).toBe(409)

      // B answers → round 0 revealed to both.
      await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: gameId, round: 0, answer: { choice: 1 } } })
      const sa1 = await snap(a, ma)
      expect(sa1.game?.history[0]).toMatchObject({ mine: { choice: 1 }, theirs: { choice: 1 }, matched: true })

      // Outsider: no access to anything.
      expect((await c.get(`/api/matches/${ma}/games`)).status()).toBe(404)
      expect((await c.post(`/api/matches/${ma}/games`, { data: { game: "spark" } })).status()).toBe(404)
      expect(
        (await c.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: gameId, round: 1, answer: { choice: 0 } } })).status()
      ).toBe(404)

      // Play the remaining rounds (A picks 0, B picks 0 then 1 alternately).
      for (let round = 1; round < 5; round++) {
        await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: gameId, round, answer: { choice: 0 } } })
        await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: gameId, round, answer: { choice: round % 2 } } })
      }
      const done = await snap(a, ma)
      expect(done.game?.status).toBe("completed")
      expect(done.game?.result).toEqual({ answered: 5, comparable: 5, matches: 3 })
      expect(done.played.map((p) => p.key)).toEqual(["this_or_that"])
      expect((await snap(b, mb)).game?.result).toEqual({ answered: 5, comparable: 5, matches: 3 })
    } finally {
      await cleanup([ua, ub, uc], a, b, c)
    }
  })

  test("an expired match closes its game and cannot start a new one", async () => {
    const { a, b, ua, ub, ma } = await couple("mg-exp")
    try {
      await a.post(`/api/matches/${ma}/games`, { data: { game: "mind_reader" } })
      await withDb(
        (sql) => sql`UPDATE matches SET expires_at = now() - interval '1 minute'
                     WHERE user1_id = LEAST(${ua.id}::uuid, ${ub.id}::uuid) AND user2_id = GREATEST(${ua.id}::uuid, ${ub.id}::uuid)`
      )
      const s = await snap(a, ma)
      expect(s.canPlay).toBe(false)
      expect(s.game?.status).not.toBe("active")
      const again = await a.post(`/api/matches/${ma}/games`, { data: { game: "spark" } })
      expect(again.status()).toBe(409)
      expect(((await again.json()) as { error: string }).error).toBe("match_expired")
    } finally {
      await cleanup([ua, ub], a, b)
    }
  })

  test("in the chat: Play together → pick a game → answer → see the other's answer", async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, b, ua, ub, mb } = await couple("mg-ui")
    try {
      const consentAt = new Date().toISOString()
      await a.put("/api/user/profile", { data: { profile: { sensitiveDataConsentAt: consentAt } } })
      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      const page = await ctx.newPage()
      await page.goto(`/app?tab=chat&with=${discoverIdToNumeric(ub.id)}`)
      const bar = page.getByTestId("chat-games")
      await expect(bar).toBeVisible({ timeout: 25_000 })
      await expect(bar).toContainText("Сыграть вместе")
      await bar.getByRole("button").click()
      const sheet = page.getByTestId("chat-games-sheet")
      await expect(sheet).toBeVisible()
      await sheet.getByRole("button", { name: /Это или то/ }).click()
      // First round: two options.
      const options = sheet.locator(".bd-option")
      await expect(options).toHaveCount(2, { timeout: 10_000 })
      await options.first().click()
      await expect(sheet).toContainText(/Ждём|Ждём ответа|ждём/i, { timeout: 10_000 })
      if (process.env.MG_SCREENSHOT) await page.screenshot({ path: `${process.env.MG_SCREENSHOT}-wait.png` })

      // B answers from the other phone → A's sheet shows the revealed round and the next question.
      const sb = await snap(b, mb)
      await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: sb.game!.id, round: 0, answer: { choice: 0 } } })
      await expect(sheet.locator(".bd-last")).toBeVisible({ timeout: 15_000 })
      await expect(sheet).toContainText("2 / 5")
      if (process.env.MG_SCREENSHOT) await page.screenshot({ path: `${process.env.MG_SCREENSHOT}-reveal.png` })

      // Closing the sheet leaves the game in the bar.
      await sheet.getByRole("button", { name: "Закрыть" }).click()
      await expect(bar).toContainText("Это или то")
      await expect(bar).toContainText("Ваш ход")
      if (process.env.MG_SCREENSHOT) await page.screenshot({ path: `${process.env.MG_SCREENSHOT}-bar.png` })
      await ctx.close()
    } finally {
      await cleanup([ua, ub], a, b)
    }
  })
})

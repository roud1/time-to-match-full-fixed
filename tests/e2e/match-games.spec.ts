import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { execFileSync } from "node:child_process"
import path from "node:path"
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
    round: null | {
      index: number
      kind: string
      prompt: string
      text: Record<string, { q: string; o: string[] }> | null
      mine: unknown
      theirs: unknown
      peerAnswered: boolean
    }
    source: "ai" | "catalog"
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

  test("chat-only games: offered and playable in the chat, refused in a blind date", async () => {
    test.setTimeout(90_000)
    const { a, b, ua, ub, ma, mb } = await couple("mg-new")
    try {
      // Red or green flag: six two-option rounds.
      let s = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "flags" } })).json()) as Snap
      expect(s.game).toMatchObject({ key: "flags", total: 6, status: "active" })
      expect(s.game?.round?.kind).toBe("choice")
      await a.post(`/api/matches/${ma}/games/end`, { data: { sessionId: s.game!.id } })

      // How well do you know me: answer about yourself + guess the other.
      s = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "how_well" } })).json()) as Snap
      expect(s.game).toMatchObject({ key: "how_well", total: 4 })
      const id = s.game!.id
      for (let round = 0; round < 4; round++) {
        await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: id, round, answer: { choice: 0, guess: 1 } } })
        await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: id, round, answer: { choice: 1, guess: 0 } } })
      }
      const howWell = await snap(a, ma)
      // Both guessed the other right in every round: 4 rounds × 2 guesses.
      expect(howWell.game?.result).toEqual({ answered: 4, comparable: 8, matches: 8 })

      // Finish the phrase: free text, hidden until both wrote.
      s = (await (await b.post(`/api/matches/${mb}/games`, { data: { game: "finish_phrase" } })).json()) as Snap
      expect(s.game).toMatchObject({ key: "finish_phrase", total: 3 })
      expect(s.game?.round?.kind).toBe("open")
      const fp = s.game!.id
      await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: fp, round: 0, answer: { text: "улыбается глазами" } } })
      expect(JSON.stringify(await snap(a, ma))).not.toContain("улыбается глазами")
      await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: fp, round: 0, answer: { text: "смеётся над моими шутками" } } })
      const fpA = await snap(a, ma)
      expect(fpA.game?.history[0]).toMatchObject({ mine: { text: "смеётся над моими шутками" }, theirs: { text: "улыбается глазами" } })

      // Unknown game key is refused.
      expect((await a.post(`/api/matches/${ma}/games`, { data: { game: "nope" } })).status()).toBe(400)

      // The chat-only games are not offered in a blind date.
      const [room] = await withDb(
        (sql) => sql<{ id: string }[]>`
          INSERT INTO blind_date_rooms (user_a, user_b, status, ends_at, decide_until)
          VALUES (${ua.id}, ${ub.id}, 'active', now() + interval '10 minutes', now() + interval '20 minutes')
          RETURNING id`
      )
      expect((await a.post(`/api/blind-date/rooms/${room.id}/games`, { data: { game: "flags" } })).status()).toBe(400)
      expect((await a.post(`/api/blind-date/rooms/${room.id}/games`, { data: { game: "this_or_that" } })).ok()).toBe(true)
    } finally {
      await cleanup([ua, ub], a, b)
    }
  })

  test("AI writes fresh questions in both people's languages; catalog fallback avoids repeats", async () => {
    test.setTimeout(90_000)
    const { a, b, ua, ub, ma } = await couple("mg-ai")
    try {
      // The other person uses the app in English; the starter in Russian.
      await withDb((sql) => sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({ pushLocale: "en" })} WHERE id = ${ub.id}`)
      const first = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "would_rather", locale: "ru" } })).json()) as Snap
      test.skip(first.game?.source !== "ai", "AI provider not configured for this server (AI_TEST_PROVIDER)")
      const r0 = first.game!.round!
      expect(r0.prompt).toBe("ai")
      expect(Object.keys(r0.text ?? {}).sort()).toEqual(["en", "ru"])
      expect(r0.text!.ru.o).toHaveLength(2)
      await a.post(`/api/matches/${ma}/games/end`, { data: { sessionId: first.game!.id } })

      // A second game: different questions.
      const second = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "would_rather", locale: "ru" } })).json()) as Snap
      expect(second.game?.source).toBe("ai")
      expect(second.game!.round!.text!.ru.q).not.toBe(r0.text!.ru.q)
      await a.post(`/api/matches/${ma}/games/end`, { data: { sessionId: second.game!.id } })

      // Red / green flag: the AI writes the situation, the two answers are the app's own labels.
      const fl = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "flags", locale: "ru" } })).json()) as Snap
      expect(fl.game?.source).toBe("ai")
      expect(fl.game!.round!.text!.ru.o).toEqual(["🚩 Красный флаг", "💚 Зелёный флаг"])
      expect(fl.game!.round!.text!.en.o).toEqual(["🚩 Red flag", "💚 Green flag"])
      await a.post(`/api/matches/${ma}/games/end`, { data: { sessionId: fl.game!.id } })

      // Over the daily AI limit → the built-in questions, the ones not played yet first.
      await withDb(
        (sql) => sql`INSERT INTO ai_usage (user_id, feature, provider, model, cached)
                     SELECT ${ua.id}, 'match_game_questions', 'test', 'test', false FROM generate_series(1, 20)`
      )
      const prompts = async () => {
        const s = (await (await a.post(`/api/matches/${ma}/games`, { data: { game: "would_rather", locale: "ru" } })).json()) as Snap
        expect(s.game?.source).toBe("catalog")
        const ids: string[] = []
        for (let round = 0; round < 5; round++) {
          const now = await snap(a, ma)
          ids.push(now.game!.round!.prompt)
          await a.post(`/api/matches/${ma}/games/skip`, { data: { sessionId: s.game!.id, round } })
        }
        return ids
      }
      const one = await prompts()
      const two = await prompts()
      // 8 built-in dilemmas, 5 per game: the second game uses all 3 not played yet.
      const unplayed = ["wr1", "wr2", "wr3", "wr4", "wr5", "wr6", "wr7", "wr8"].filter((p) => !one.includes(p))
      expect(unplayed).toHaveLength(3)
      for (const p of unplayed) expect(two).toContain(p)
    } finally {
      await cleanup([ua, ub], a, b)
    }
  })

  test("AI replies are checked: count, languages, repeats, links, option counts", () => {
    const out = execFileSync(process.execPath, [require.resolve("tsx/cli"), path.join(__dirname, "helpers", "ai-questions-harness.ts")], {
      cwd: path.join(__dirname, "..", ".."),
      encoding: "utf8",
      timeout: 60_000,
    })
    const r = JSON.parse(out) as Record<string, unknown>
    expect(r.valid).toBe(true)
    for (const bad of ["tooFew", "missingLanguage", "repeatsInside", "alreadyPlayed", "link", "wrongOptionCount", "sameOptions", "tooLong", "notJson"]) {
      expect(r[bad], bad).toBe(false)
    }
    expect(r.flagOptions).toEqual({
      ru: { q: "Опаздывает", o: ["🚩 Красный флаг", "💚 Зелёный флаг"] },
      en: { q: "Late", o: ["🚩 Red flag", "💚 Green flag"] },
    })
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
      for (const title of ["Продолжи фразу", "Что выберешь?", "Насколько ты меня знаешь", "Красный или зелёный флаг", "Это или то"]) {
        await expect(sheet.getByRole("button", { name: new RegExp(title.replace("?", "\\?")) })).toBeVisible()
      }
      if (process.env.MG_SCREENSHOT) await page.screenshot({ path: `${process.env.MG_SCREENSHOT}-picker.png` })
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

  test("the game ends on the last answer: the summary shows every round, the last one included", async ({ browser }) => {
    test.setTimeout(120_000)
    const { a, b, ua, ub, ma, mb } = await couple("mg-last")
    try {
      await a.put("/api/user/profile", { data: { profile: { sensitiveDataConsentAt: new Date().toISOString() } } })
      const started = await a.post(`/api/matches/${ma}/games`, { data: { game: "this_or_that" } })
      expect(started.ok()).toBe(true)
      const gameId = ((await started.json()) as Snap).game!.id
      // Rounds 1–4 by both people; round 5: only B so far.
      for (let round = 0; round < 4; round++) {
        await a.post(`/api/matches/${ma}/games/answer`, { data: { sessionId: gameId, round, answer: { choice: 0 } } })
        await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: gameId, round, answer: { choice: 1 } } })
      }
      await b.post(`/api/matches/${mb}/games/answer`, { data: { sessionId: gameId, round: 4, answer: { choice: 1 } } })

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
      await expect(bar).toContainText("5/5", { timeout: 25_000 })
      await bar.getByRole("button").click()
      const sheet = page.getByTestId("chat-games-sheet")
      const options = sheet.locator(".bd-option")
      await expect(options).toHaveCount(2, { timeout: 10_000 })
      const lastQuestionOptions = await options.allInnerTexts()
      await options.first().click()

      // The last answer ends the game; the summary lists all five rounds with both answers.
      const rounds = sheet.getByTestId("game-summary-rounds")
      await expect(rounds).toBeVisible({ timeout: 10_000 })
      await expect(rounds.locator(".bd-last")).toHaveCount(5)
      const last = rounds.locator(".bd-last").last()
      await expect(last).toContainText(`Вы: ${lastQuestionOptions[0]}`)
      await expect(last).toContainText(lastQuestionOptions[1])
      if (process.env.MG_SCREENSHOT) await page.screenshot({ path: `${process.env.MG_SCREENSHOT}-summary.png` })

      // The other person sees the same last round in their summary.
      const sb = await snap(b, mb)
      expect(sb.game?.status).toBe("completed")
      expect(sb.game?.history).toHaveLength(5)
      expect(sb.game?.history[4]).toMatchObject({ mine: { choice: 1 }, theirs: { choice: 0 } })
      await ctx.close()
    } finally {
      await cleanup([ua, ub], a, b)
    }
  })
})

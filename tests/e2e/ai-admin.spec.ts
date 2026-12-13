import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * AI setup: the admin panel shows whether a provider is connected, request counts per feature and
 * a one-click check; the chat guide and the connection analysis go through the shared provider
 * (limits + usage rows without text). Runs with the deterministic test provider (AI_TEST_PROVIDER=1).
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"
const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })

async function withDb<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const { default: postgres } = await import("postgres")
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    return await fn(sql)
  } finally {
    await sql.end()
  }
}

async function requireTestAi(api: APIRequestContext): Promise<void> {
  const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
  test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
}

const usageCount = (userId: string, feature: string) =>
  withDb((sql) => sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ai_usage WHERE user_id = ${userId} AND feature = ${feature}`).then(
    (r) => r[0].n
  )

test.describe("AI setup @db", () => {
  test("admin sees the AI status and can check the provider; others cannot", async ({ browser }) => {
    const api = await ctx()
    await requireTestAi(api)
    const user = await registerUserViaApi(api, createTestUser("ai-adm"))
    try {
      await markEmailVerified(user.email)
      expect((await api.get("/api/admin/ai")).status()).toBe(403)
      expect((await api.post("/api/admin/ai")).status()).toBe(403)

      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${user.id}`)
      const status = (await (await api.get("/api/admin/ai")).json()) as {
        configured: boolean
        provider: string | null
        usage: { feature: string; calls: number }[]
      }
      test.skip(status.provider !== "test", "Needs the test AI provider (AI_TEST_PROVIDER=1)")
      expect(status.configured).toBe(true)
      expect(status.usage.map((u) => u.feature)).toEqual(
        expect.arrayContaining(["blind_date_report", "match_game_questions", "connection_analysis", "pulse_chat"])
      )
      // Counts only: no prompts, replies or ids in the status.
      expect(JSON.stringify(status)).not.toContain(user.id)

      const check = (await (await api.post("/api/admin/ai")).json()) as { ok: boolean; reply?: string }
      expect(check).toMatchObject({ ok: true, reply: "OK" })
      expect(await usageCount(user.id, "admin_check")).toBe(1)

      // The block in /admin: state, per-feature rows, the check button and its result.
      const page = await browser.newPage({ baseURL, storageState: await api.storageState() })
      await page.goto("/admin")
      await expect(page.getByTestId("admin-ai-state")).toContainText("test")
      // App-wide counts for the last 24 h (earlier test runs count too).
      await expect(page.getByTestId("admin-ai-usage-admin_check")).toHaveText(/[1-9]\d*$/)
      await page.getByTestId("admin-ai-check").click()
      await expect(page.getByTestId("admin-ai-check-result")).toBeVisible()
      await expect(page.getByTestId("admin-ai-check-result")).not.toHaveClass(/ttm-admin-error/)
      await page.close()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${user.id}`)
      await api.dispose()
    }
  })

  test("the chat guide uses the provider with the conversation and records usage", async () => {
    const api = await ctx()
    await requireTestAi(api)
    const user = await registerUserViaApi(api, createTestUser("ai-pulse"))
    try {
      const res = await api.post("/api/pulse/chat", {
        data: {
          locale: "ru",
          messages: [
            { role: "user", content: "Привет" },
            { role: "assistant", content: "Привет! Чем помочь?" },
            { role: "user", content: "Как начать разговор?" },
          ],
        },
      })
      expect(res.ok()).toBe(true)
      const { reply } = (await res.json()) as { reply: string }
      test.skip(!reply.startsWith("Test guide reply"), "Needs the test AI provider (AI_TEST_PROVIDER=1)")
      // Earlier turns are sent as conversation history, the last one as the question.
      expect(reply).toBe("Test guide reply (3 turns).")
      expect(await usageCount(user.id, "pulse_chat")).toBe(1)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${user.id}`)
      await api.dispose()
    }
  })

  test("with both people's consent the connection analysis goes through the provider", async () => {
    test.setTimeout(60_000)
    const a = await ctx()
    const b = await ctx()
    await requireTestAi(a)
    const ua = await registerUserViaApi(a, createTestUser("ai-ca"))
    const ub = await registerUserViaApi(b, createTestUser("ai-cb"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      for (const c of [a, b]) {
        expect((await c.put("/api/user/profile", { data: { profile: { aiInsightsConsent: true } } })).ok()).toBeTruthy()
      }
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const matchId = ((await (await a.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      for (const text of ["Привет", "Как дела?", "Хорошо", "Отлично", "Пока"]) {
        // Sent through the server (the app's normal path): every 5th message queues the analysis.
        expect((await a.post(`/api/matches/${matchId}/message`, { data: { text } })).ok()).toBeTruthy()
      }
      await expect
        .poll(
          async () =>
            (await withDb((sql) => sql<{ insight: string }[]>`SELECT insight FROM connection_scores WHERE match_id = ${matchId}`))[0]
              ?.insight ?? null,
          { timeout: 30_000 }
        )
        .toMatch(/^Test insight \(\d+ lines\)\.$/)
      expect(await usageCount(ua.id, "connection_analysis")).toBe(1)
      const s = (await (await a.get(`/api/matches/${matchId}/connection-score`)).json()) as { configured: boolean; score: unknown }
      expect(s.configured).toBe(true)
      expect(s.score).not.toBeNull()
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await a.dispose()
      await b.dispose()
    }
  })

  test("a 5th message sent before both consented is analysed when the AI screen is opened", async () => {
    test.setTimeout(60_000)
    const a = await ctx()
    const b = await ctx()
    await requireTestAi(a)
    const ua = await registerUserViaApi(a, createTestUser("ai-ua"))
    const ub = await registerUserViaApi(b, createTestUser("ai-ub"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      // Only A has AI tips on while the first 6 messages are written: the 5th one queues nothing useful.
      expect((await a.put("/api/user/profile", { data: { profile: { aiInsightsConsent: true } } })).ok()).toBeTruthy()
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const matchId = ((await (await a.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      for (const text of ["Привет", "Как дела?", "Хорошо", "Отлично", "Пока", "Ещё тут"]) {
        expect((await a.post(`/api/matches/${matchId}/message`, { data: { text } })).ok()).toBeTruthy()
      }
      const before = (await (await a.get(`/api/matches/${matchId}/connection-score`)).json()) as {
        consent: boolean
        messageCount: number
        score: unknown
      }
      expect(before.consent).toBe(false)
      expect(before.messageCount).toBe(6)
      expect(before.score).toBeNull()

      // B turns AI tips on later; the next count to reach would be 10 — opening the screen catches up now.
      expect((await b.put("/api/user/profile", { data: { profile: { aiInsightsConsent: true } } })).ok()).toBeTruthy()
      const opened = (await (await a.get(`/api/matches/${matchId}/connection-score`)).json()) as { analyzing: boolean }
      expect(opened.analyzing).toBe(true)
      await expect
        .poll(
          async () =>
            ((await (await a.get(`/api/matches/${matchId}/connection-score`)).json()) as { score: { messageCount: number } | null })
              .score?.messageCount ?? null,
          { timeout: 30_000 }
        )
        .toBe(6)
      // Once analysed, opening the screen again queues nothing new.
      const jobs = await withDb((sql) => sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ai_analysis_jobs WHERE match_id = ${matchId} AND message_count = 6`)
      await a.get(`/api/matches/${matchId}/connection-score`)
      const jobsAfter = await withDb((sql) => sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ai_analysis_jobs WHERE match_id = ${matchId} AND message_count = 6`)
      expect(jobsAfter[0].n).toBe(jobs[0].n)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await a.dispose()
      await b.dispose()
    }
  })
})

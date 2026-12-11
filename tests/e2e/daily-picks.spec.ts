import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi, type RegisteredUser } from "./helpers/test-user"

/**
 * The feed as daily picks: up to 10 people a day (a new set at 19:00 local time), each with the
 * facts behind it and a sentence from Kairo AI; "Meet" is a like (with "what caught your eye"),
 * "Not now" takes an optional reason and keeps the person out of the next sets for a while.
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

type Person = { ctx: APIRequestContext; user: RegisteredUser; name: string }
type Group = { viewer: Person; b: Person; c: Person; d: Person; all: Person[] }

type PicksBody = {
  day: string
  nextAt: string
  total: number
  summariesPending: boolean
  picks: {
    profile: { id: string; name: string }
    reasons: { kind: string; names?: string[]; purpose?: string; km?: number }[]
    summary: string | null
    status: string
  }[]
}

/**
 * Анна (looks for men of one exact age, at a spot of her own) and three men of that age next to
 * her: Б shares two interests and her goal, В one interest and another goal, Д nothing.
 */
async function setupGroup(tag: string): Promise<Group> {
  const make = async (suffix: string, name: string): Promise<Person> => {
    const ctx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const user = await registerUserViaApi(ctx, createTestUser(`${tag}-${suffix}`))
    await markEmailVerified(user.email)
    return { ctx, user, name }
  }
  const viewer = await make("a", "Анна")
  const b = await make("b", "Богдан")
  const c = await make("c", "Віктор")
  const d = await make("d", "Данило")
  const lat = 40 + Math.random() * 20
  const lon = -60 - Math.random() * 20
  const peerAge = 40 + Math.floor(Math.random() * 30)
  const rows = [
    [viewer, "female", "men", "/demo/people/demo-3.jpg", 30, "serious", [12, 13]],
    [b, "male", "women", "/demo/people/demo-14.jpg", peerAge, "serious", [12, 13]],
    [c, "male", "women", "/demo/people/demo-16.jpg", peerAge, "flirt", [12]],
    [d, "male", "women", "/demo/people/demo-12.jpg", peerAge, null, []],
  ] as const
  await withDb(async (sql) => {
    for (const [p, gender, lookingFor, photo, age, purpose, interests] of rows) {
      await sql`UPDATE users SET name=${p.name}, gender=${gender}, location_city='Test', location_country='DE',
        latitude=${lat}, longitude=${lon}, location_updated_at=now(), max_distance=50,
        age_min=${peerAge}, age_max=${peerAge}, purpose=${purpose},
        profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
          name: p.name,
          age,
          birthdate: `${new Date().getFullYear() - age}-01-01`,
          city: "Test",
          photoUrls: [photo],
          lookingFor,
          bio: `${p.name}: тест добірки дня, довгий опис про себе для перевірки.`,
          sensitiveDataConsentAt: new Date().toISOString(),
        })} WHERE id=${p.user.id}`
      for (const i of interests) {
        await sql`INSERT INTO user_interests (user_id, interest_id) VALUES (${p.user.id}, ${i}) ON CONFLICT DO NOTHING`
      }
    }
  })
  return { viewer, b, c, d, all: [viewer, b, c, d] }
}

async function dispose(group: Group) {
  for (const p of group.all) await p.ctx.dispose()
}

/** Screenshot for the PR once the photos on screen have loaded (only with SHOT_DIR). */
async function shot(page: import("@playwright/test").Page, opts: { path: string }) {
  await page
    .waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 8000 })
    .catch(() => undefined)
  await page.waitForTimeout(400)
  await page.screenshot(opts)
}

const daily = (p: Person) =>
  p.ctx.get("/api/discover/daily?tz=Europe/Kyiv&locale=uk").then(async (r) => {
    expect(r.ok()).toBeTruthy()
    return (await r.json()) as PicksBody
  })

test.describe("Daily picks @db", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("API: a stable set with reasons, AI sentences, not now, likes, the next day", async () => {
    test.setTimeout(90_000)
    const g = await setupGroup("dp")
    try {
      expect((await g.viewer.ctx.get("/api/discover/daily")).status()).toBe(200)
      const first = await daily(g.viewer)
      expect(first.total).toBe(10)
      expect(first.day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      // The next set: in the future, within a day, at 19:00 Kyiv time.
      const nextAt = new Date(first.nextAt)
      expect(nextAt.getTime()).toBeGreaterThan(Date.now())
      expect(nextAt.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000)
      expect(nextAt.toLocaleTimeString("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit" })).toBe("19:00")

      const ids = first.picks.map((p) => p.profile.id)
      expect(ids).toEqual(expect.arrayContaining([g.b.user.id, g.c.user.id, g.d.user.id]))
      expect(ids).not.toContain(g.viewer.user.id)
      const byId = (body: PicksBody, id: string) => body.picks.find((p) => p.profile.id === id)!
      // Facts: Б shares coffee and nature and the goal; В only coffee; Д nothing but the distance.
      const bReasons = byId(first, g.b.user.id).reasons
      expect(bReasons.find((r) => r.kind === "interests")?.names?.sort()).toEqual(["Кофе", "Природа"].sort())
      expect(bReasons.find((r) => r.kind === "purpose")?.purpose).toBe("serious")
      expect(byId(first, g.c.user.id).reasons.find((r) => r.kind === "purpose")).toBeUndefined()
      expect(byId(first, g.d.user.id).reasons.filter((r) => r.kind !== "near")).toEqual([])
      // More in common comes first.
      expect(ids.indexOf(g.b.user.id)).toBeLessThan(ids.indexOf(g.d.user.id))

      // The same set (and order) all day.
      const again = await daily(g.viewer)
      expect(again.picks.map((p) => p.profile.id)).toEqual(ids)

      // Kairo AI writes the sentences after the set is made (test provider here).
      let withSummaries = again
      for (let i = 0; i < 10 && withSummaries.picks.some((p) => !p.summary); i++) {
        await new Promise((r) => setTimeout(r, 700))
        withSummaries = await daily(g.viewer)
      }
      expect(byId(withSummaries, g.b.user.id).summary).toMatch(/^Test reason \d+: you would get along\.$/)
      // Only catalogue facts go to the AI: one request for the whole set, logged without text.
      const usage = await withDb(
        (sql) => sql`SELECT count(*)::int AS n FROM ai_usage WHERE user_id = ${g.viewer.user.id} AND feature = 'daily_picks'`
      )
      expect(usage[0].n).toBe(1)
      // Another language: sentences are written again for it, the facts stay.
      const en = (await (await g.viewer.ctx.get("/api/discover/daily?tz=Europe/Kyiv&locale=en")).json()) as PicksBody
      expect(en.picks.map((p) => p.profile.id)).toEqual(ids)

      // Not now: only for today's picks, reason from the list.
      const notNow = (data: unknown) => g.viewer.ctx.post("/api/discover/daily/not-now", { data })
      expect((await notNow({ targetUserId: g.c.user.id, reason: "rude" })).status()).toBe(400)
      expect((await notNow({ targetUserId: g.viewer.user.id, reason: "far" })).status()).toBe(404)
      expect((await notNow({ targetUserId: g.c.user.id, reason: "goal", tz: "Europe/Kyiv" })).ok()).toBeTruthy()
      // Someone not in the set cannot be marked (another user's picks are not touched either).
      expect((await g.b.ctx.post("/api/discover/daily/not-now", { data: { targetUserId: g.c.user.id } })).status()).toBe(404)

      // Meet = a like; liked first by Б, so it is mutual.
      expect((await g.b.ctx.post("/api/discover/like", { data: { targetUserId: g.viewer.user.id } })).ok()).toBeTruthy()
      const liked = await g.viewer.ctx.post("/api/discover/like", { data: { targetUserId: g.b.user.id } })
      expect(((await liked.json()) as { matched?: boolean }).matched).toBe(true)
      const after = await daily(g.viewer)
      expect(byId(after, g.b.user.id).status).toBe("matched")
      expect(byId(after, g.c.user.id).status).toBe("not_now")
      expect(byId(after, g.d.user.id).status).toBe("new")

      // The next day: В ("another goal") and Б (already a match) stay out, Д comes back.
      await withDb((sql) => sql`UPDATE daily_picks SET pick_day = pick_day - 1 WHERE user_id = ${g.viewer.user.id}`)
      const tomorrow = await daily(g.viewer)
      const nextIds = tomorrow.picks.map((p) => p.profile.id)
      expect(nextIds).toContain(g.d.user.id)
      expect(nextIds).not.toContain(g.c.user.id)
      expect(nextIds).not.toContain(g.b.user.id)
    } finally {
      await dispose(g)
    }
  })

  test("app: list → person with the reason → meet / not now → that's all for today", async ({ browser }) => {
    test.setTimeout(150_000)
    const g = await setupGroup("dpu")
    try {
      // Б already liked Анна: "Meet" will be mutual.
      expect((await g.b.ctx.post("/api/discover/like", { data: { targetUserId: g.viewer.user.id } })).ok()).toBeTruthy()
      // Only these three in her set, in a fixed order (the set is made on the first request).
      const first = await daily(g.viewer)
      const ids = first.picks.map((p) => p.profile.id)
      await withDb(
        (sql) => sql`DELETE FROM daily_picks WHERE user_id = ${g.viewer.user.id}
          AND pick_user_id <> ALL(${[g.b.user.id, g.c.user.id, g.d.user.id]}::uuid[])`
      )
      expect(ids.length).toBeGreaterThanOrEqual(3)

      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await g.viewer.ctx.storageState(),
        baseURL,
        locale: "uk-UA",
        timezoneId: "Europe/Kyiv",
      })
      await ctx.addCookies([{ name: "ttm-locale", value: "uk", url: baseURL }])
      await ctx.addInitScript(() => {
        localStorage.setItem("lv-theme", "dark")
        localStorage.setItem("locale", "uk")
      })
      const page = await ctx.newPage()
      await page.goto("/app")

      await expect(page.locator(".kr-daily__title")).toHaveText("Сьогодні для вас", { timeout: 25_000 })
      await expect(page.locator(".kr-daily__sub")).toContainText("Нова добірка о 19:00")
      // Orbit: the three people around "Ви"; the first undecided one is shown in the card below.
      await expect(page.locator(".kr-orbit__planet")).toHaveCount(3)
      await expect(page.locator(".kr-orbit__you")).toHaveText("Ви")
      await page.getByRole("button", { name: "Показати: Богдан" }).click()
      await expect(page.getByRole("button", { name: "Показати: Богдан" })).toHaveAttribute("aria-pressed", "true")
      await expect(page.locator(".kr-orbit__peek-name")).toContainText("Богдан")
      if (process.env.SHOT_DIR) await shot(page, { path: `${process.env.SHOT_DIR}/daily-list.png` })

      // Open Б: the story card, why Kairo picked him, "Not now" / "Meet".
      await page.getByRole("button", { name: "Відкрити анкету: Богдан" }).click()
      await expect(page.locator(".ttm-app-swipe__name")).toContainText("Богдан")
      const why = page.locator(".kr-daily__why")
      await expect(why.locator(".kr-daily__why-title")).toHaveText("Чому Kairo вас звів")
      await expect(why).toContainText("Ви обоє любите:")
      await expect(why).toContainText("кава")
      await expect(why).toContainText("Ви обоє шукаєте: серйозні стосунки")
      if (process.env.SHOT_DIR) await shot(page, { path: `${process.env.SHOT_DIR}/daily-one.png` })

      // Meet → "what caught your eye?" → mutual: the match screen.
      await page.locator(".kr-daily__meet").click()
      const sheet = page.locator(".kr-reason__sheet")
      await expect(sheet.locator(".kr-reason__title")).toHaveText("Що вас зачепило?")
      await sheet.getByRole("radio", { name: "Теж люблю: кава" }).click()
      await sheet.locator(".kr-reason__send").click()
      const match = page.locator(".kr-sutki-match")
      await expect(match).toBeVisible({ timeout: 15_000 })
      const [mine] = await withDb(
        (sql) => sql`SELECT reason, is_match FROM likes WHERE from_user=${g.viewer.user.id} AND to_user=${g.b.user.id}`
      )
      expect(mine).toEqual({ reason: { kind: "interest", interest: "Кофе" }, is_match: true })
      await match.locator(".lv-match__secondary").click()
      await expect(match).toBeHidden({ timeout: 10_000 })

      // The next undecided person opens by itself; "Not now" asks what was off (optional).
      await expect(page.locator(".kr-daily__actions .kr-daily__not-now")).toBeVisible()
      const nextName = (await page.locator(".ttm-app-swipe__name").innerText()).trim()
      await page.locator(".kr-daily__not-now").click()
      const nn = page.locator(".kr-not-now")
      await expect(nn.locator(".kr-reason__title")).toHaveText("Що не так?")
      await expect(nn.locator(".kr-reason__chip")).toHaveText([
        "Не мій типаж",
        "Задалеко",
        "Інша мета",
        "Замало про себе",
        "Просто не зараз",
      ])
      await expect(nn.locator(".kr-reason__send")).toBeDisabled()
      await nn.getByRole("radio", { name: "Задалеко" }).click()
      if (process.env.SHOT_DIR) await shot(page, { path: `${process.env.SHOT_DIR}/daily-not-now.png` })
      await nn.locator(".kr-reason__send").click()
      const nextId = nextName.startsWith("Віктор") ? g.c.user.id : g.d.user.id
      await expect
        .poll(async () =>
          withDb(
            (sql) => sql`SELECT decision, not_now_reason FROM daily_picks
              WHERE user_id = ${g.viewer.user.id} AND pick_user_id = ${nextId}`
          ).then((r) => r[0])
        )
        .toEqual({ decision: "not_now", not_now_reason: "far" })

      // The last one: not now without a reason.
      await expect(page.locator(".kr-daily__not-now")).toBeVisible()
      await page.locator(".kr-daily__not-now").click()
      await page.locator(".kr-not-now .kr-reason__skip").click()

      // Everyone decided: the countdown, the day's results, the way to all profiles.
      await expect(page.locator(".kr-daily__done-title")).toHaveText("На сьогодні все")
      await expect(page.locator(".kr-daily__ring-label")).toHaveText("до нової добірки")
      await expect(page.locator(".kr-daily__status.is-matched")).toHaveText("Взаємно · відкрити чат")
      await expect(page.locator(".kr-daily__status.is-not_now")).toHaveCount(2)
      if (process.env.SHOT_DIR) await shot(page, { path: `${process.env.SHOT_DIR}/daily-done.png` })

      // All profiles: the old feed is still there, with the way back.
      await page.locator(".kr-daily__all").first().click()
      await expect(page.locator(".kr-feed-back")).toHaveText("Добірка дня")
      await page.locator(".kr-feed-back").click()
      await expect(page.locator(".kr-daily__done-title")).toBeVisible()
      await ctx.close()
    } finally {
      await dispose(g)
    }
  })
})

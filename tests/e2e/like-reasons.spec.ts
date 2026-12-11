import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi, type RegisteredUser } from "./helpers/test-user"

/**
 * Feed as a story + "what caught your eye":
 *  - the card is a few chapters (photo → about → interests → little touch → more photos), tap to move;
 *  - "Like" asks what caught the eye (shared interest, the photo, about, the little touch) and an
 *    optional note without contacts; the other person sees it in "who liked you";
 *  - after a match both reasons open the chat ("How it started"), the 24-hour timer as before.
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

type Setup = { a: APIRequestContext; b: APIRequestContext; ua: RegisteredUser; ub: RegisteredUser; peerName: string }

/** Анна (looks for men of exactly peerAge, at a spot of her own) and a man with a full profile. */
async function setupPair(): Promise<Setup> {
  const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
  const a = await ctx()
  const b = await ctx()
  const ua = await registerUserViaApi(a, createTestUser("rsn-a"))
  const ub = await registerUserViaApi(b, createTestUser("rsn-b"))
  await markEmailVerified(ua.email)
  await markEmailVerified(ub.email)
  const lat = 40 + Math.random() * 20
  const lon = -60 - Math.random() * 20
  const names = ["Мирон", "Остап", "Тарас", "Богдан", "Ярема", "Назар", "Северин", "Зиновій"]
  const peerName = names[Math.floor(Math.random() * names.length)]
  const peerAge = 40 + Math.floor(Math.random() * 30)
  await withDb(async (sql) => {
    const rows = [
      [ua, "Анна", "female", "men", ["/demo/people/demo-3.jpg"], 30, {}, [12]],
      [
        ub,
        peerName,
        "male",
        "women",
        ["/demo/people/demo-14.jpg", "/demo/people/demo-16.jpg"],
        peerAge,
        { bio: "Інженер, по вихідних у Карпатах.", promptFavorite: "Світанок на Говерлі і кава з термоса" },
        [12, 13],
      ],
    ] as const
    for (const [u, name, gender, lookingFor, photos, age, extra, interests] of rows) {
      await sql`UPDATE users SET name=${name}, gender=${gender}, location_city='Test', location_country='DE',
        latitude=${lat}, longitude=${lon}, location_updated_at=now(), max_distance=50,
        age_min=${peerAge}, age_max=${peerAge}, purpose=${gender === "male" ? "serious" : null},
        bio=${(extra as { bio?: string }).bio ?? null},
        profile = COALESCE(profile,'{}'::jsonb) || ${sql.json({
          name,
          age,
          birthdate: `${new Date().getFullYear() - age}-01-01`,
          city: "Test",
          photoUrls: [...photos],
          lookingFor,
          sensitiveDataConsentAt: new Date().toISOString(),
          ...extra,
        })} WHERE id=${u.id}`
      for (const i of interests) {
        await sql`INSERT INTO user_interests (user_id, interest_id) VALUES (${u.id}, ${i}) ON CONFLICT DO NOTHING`
      }
    }
  })
  return { a, b, ua, ub, peerName }
}

test.describe("Story card and like reasons @db", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("API: reasons are checked against the profile, notes without contacts", async () => {
    const { a, b, ua, ub } = await setupPair()
    try {
      // A note with a messenger handle is refused before a match.
      const contact = await b.post("/api/discover/like", {
        data: { targetUserId: ua.id, reason: { kind: "photo", photo: 0, note: "пиши в telegram @anna_k" } },
      })
      expect(contact.status()).toBe(400)
      expect((await contact.json()).code).toBe("note_contact")
      // An interest Анна does not have is not stored as a label (the like itself goes through).
      const foreign = await b.post("/api/discover/like", {
        data: { targetUserId: ua.id, reason: { kind: "interest", interest: "Сёрфинг" } },
      })
      expect(foreign.ok()).toBeTruthy()
      expect(await withDb((sql) => sql`SELECT reason FROM likes WHERE from_user=${ub.id} AND to_user=${ua.id}`)).toEqual([
        { reason: null },
      ])
      // Their shared interest with a note: stored as given (the catalogue name, trimmed note).
      const ok = await b.post("/api/discover/like", {
        data: { targetUserId: ua.id, reason: { kind: "interest", interest: "кофе", note: "  Кава в суботу? " } },
      })
      expect(ok.ok()).toBeTruthy()
      const [row] = await withDb((sql) => sql`SELECT reason FROM likes WHERE from_user=${ub.id} AND to_user=${ua.id}`)
      expect(row.reason).toEqual({ kind: "interest", interest: "Кофе", note: "Кава в суботу?" })
      // A like without a reason keeps working as before (and does not erase the earlier reason).
      expect((await b.post("/api/discover/like", { data: { targetUserId: ua.id } })).ok()).toBeTruthy()
      // Анна (with Premium) sees what caught his eye.
      await withDb(
        (sql) => sql`INSERT INTO user_subscriptions (user_id, plan, status, premium_until)
          VALUES (${ua.id}, 'free', 'active', ${new Date(Date.now() + 86_400_000)})`
      )
      const incoming = (await (await a.get("/api/likes/incoming")).json()) as {
        profiles: { userId: string; reason: unknown }[]
      }
      expect(incoming.profiles.find((p) => p.userId === ub.id)?.reason).toEqual({
        kind: "interest",
        interest: "Кофе",
        note: "Кава в суботу?",
      })
    } finally {
      await a.dispose()
      await b.dispose()
    }
  })

  test("story chapters, the reason sheet, and both reasons at the top of the chat", async ({ browser }) => {
    test.setTimeout(180_000)
    const { a, b, ua, ub, peerName } = await setupPair()
    try {
      // He liked first, because of her photo, with a note.
      const liked = await b.post("/api/discover/like", {
        data: { targetUserId: ua.id, reason: { kind: "photo", photo: 0, note: "Гарна усмішка" } },
      })
      expect(liked.ok()).toBeTruthy()

      const phone = devices["Pixel 7"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "uk-UA",
      })
      await browserCtx.addCookies([{ name: "ttm-locale", value: "uk", url: baseURL }])
      await browserCtx.addInitScript(() => {
        localStorage.setItem("lv-theme", "dark")
        localStorage.setItem("locale", "uk")
      })
      const page = await browserCtx.newPage()
      // The full feed (one card at a time); the app opens on today's picks by default.
      await page.addInitScript(() => sessionStorage.setItem("kairo-feed-mode", "all"))
      await page.goto("/app")

      const name = page.locator(".ttm-app-swipe__name").first()
      for (let i = 0; i < 25; i++) {
        await expect(name).toBeVisible({ timeout: 25_000 })
        if ((await name.innerText()).trim() === peerName) break
        await page.locator(".ttm-app-feed-actions__btn--nope").first().click()
        await page.waitForTimeout(700)
      }
      await expect(name).toHaveText(peerName)

      // Five chapters: cover, about, interests (+ 2nd photo), little touch, and no photo left over.
      const bars = page.locator(".kr-story__bars i")
      await expect(bars).toHaveCount(4)
      await expect(page.locator(".ttm-app-feed-hint")).toContainText("Торкніться картки")
      const next = page.locator(".ttm-app-swipe__tap--next")
      await next.click()
      await expect(page.locator(".kr-story__page")).toContainText("Інженер, по вихідних у Карпатах.")
      await expect(page.locator(".kr-story__page")).toContainText("Серйозні стосунки")
      await next.click()
      await expect(page.locator(".kr-story__page")).toContainText("Що у вас спільного")
      await expect(page.locator(".kr-story__chips li.is-common")).toHaveText(["Кава"])
      await expect(page.locator(".kr-story__inline-photo")).toBeVisible()
      await next.click()
      await expect(page.locator(".kr-story__page")).toContainText("«Світанок на Говерлі і кава з термоса»")
      await expect(page.locator(".ttm-app-feed-hint")).toContainText("24 години")
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/story-prompt.png` })
      await page.locator(".ttm-app-swipe__tap--prev").click()
      await expect(page.locator(".kr-story__page")).toContainText("Що у вас спільного")

      // Like → "What caught your eye?": the shared interest, a photo, about, the little touch.
      await page.locator(".ttm-app-feed-actions__btn--like").first().click()
      const sheet = page.locator(".kr-reason__sheet")
      await expect(sheet).toBeVisible()
      await expect(sheet.locator(".kr-reason__title")).toHaveText("Що вас зачепило?")
      await expect(sheet.locator(".kr-reason__chip")).toHaveText([
        "Теж люблю: кава",
        "Фото 2",
        "Те, що про себе",
        "Дрібний дотик",
      ])
      // Contacts in the note: explained at once, and the like cannot go out with them.
      const note = sheet.locator(".kr-reason__note input")
      await note.fill("мій інстаграм @anna")
      await expect(sheet.locator(".kr-reason__error")).toContainText("лише після мэтчу")
      await expect(sheet.locator(".kr-reason__send")).toBeDisabled()
      await sheet.getByRole("radio", { name: "Теж люблю: кава" }).click()
      await note.fill("Яка твоя улюблена кавʼярня?")
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/reason-sheet.png` })
      await sheet.locator(".kr-reason__send").click()

      // It was mutual: the match screen, then the chat opens with both reasons on top.
      const dialog = page.locator(".kr-sutki-match")
      await expect(dialog).toBeVisible({ timeout: 15_000 })
      const [mine] = await withDb(
        (sql) => sql`SELECT reason, is_match FROM likes WHERE from_user=${ua.id} AND to_user=${ub.id}`
      )
      expect(mine).toEqual({ reason: { kind: "interest", interest: "Кофе", note: "Яка твоя улюблена кавʼярня?" }, is_match: true })
      await dialog.locator(".lv-match__primary").click()
      const pin = page.locator(".kr-reason-pin")
      await expect(pin).toBeVisible({ timeout: 20_000 })
      await expect(pin.locator(".kr-reason-pin__title")).toHaveText("З чого все почалося")
      await expect(pin.locator(".kr-reason-pin__row")).toHaveText([
        `${peerName}: Фото 1«Гарна усмішка»`,
        "Ви: Теж люблю: кава«Яка твоя улюблена кавʼярня?»",
      ])
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/chat-pin.png` })
      // The usual 24-hour match: one match row, timer about a day.
      const matches = await withDb(
        (sql) => sql`SELECT expires_at FROM matches
          WHERE user1_id = LEAST(${ua.id}::uuid, ${ub.id}::uuid) AND user2_id = GREATEST(${ua.id}::uuid, ${ub.id}::uuid)`
      )
      expect(matches).toHaveLength(1)
      const left = new Date(matches[0].expires_at as Date).getTime() - Date.now()
      expect(left).toBeGreaterThan(23 * 3_600_000)
      expect(left).toBeLessThanOrEqual(24 * 3_600_000 + 60_000)
      await browserCtx.close()
    } finally {
      await a.dispose()
      await b.dispose()
    }
  })

  test("swiping right also asks; \"just like\" sends a like without a reason", async ({ browser }) => {
    test.setTimeout(150_000)
    const { a, b, ua, ub, peerName } = await setupPair()
    try {
      const phone = devices["Pixel 7"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "uk-UA",
      })
      await browserCtx.addCookies([{ name: "ttm-locale", value: "uk", url: baseURL }])
      await browserCtx.addInitScript(() => localStorage.setItem("locale", "uk"))
      const page = await browserCtx.newPage()
      // The full feed (one card at a time); the app opens on today's picks by default.
      await page.addInitScript(() => sessionStorage.setItem("kairo-feed-mode", "all"))
      await page.goto("/app")
      const name = page.locator(".ttm-app-swipe__name").first()
      for (let i = 0; i < 25; i++) {
        await expect(name).toBeVisible({ timeout: 25_000 })
        if ((await name.innerText()).trim() === peerName) break
        await page.locator(".ttm-app-feed-actions__btn--nope").first().click()
        await page.waitForTimeout(700)
      }
      await expect(name).toHaveText(peerName)
      // Drag the card to the right: it comes back and the sheet opens (nothing is sent yet).
      const card = page.locator(".ttm-app-swipe").first()
      const box = (await card.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 220, box.y + box.height * 0.8, { steps: 12 })
      await page.mouse.up()
      const sheet = page.locator(".kr-reason__sheet")
      await expect(sheet).toBeVisible()
      expect(await withDb((sql) => sql`SELECT 1 FROM likes WHERE from_user=${ua.id} AND to_user=${ub.id}`)).toHaveLength(0)
      // Escape closes it, the card is still there.
      await page.keyboard.press("Escape")
      await expect(sheet).toBeHidden()
      await expect(name).toHaveText(peerName)
      // Like again → "just like".
      await page.locator(".ttm-app-feed-actions__btn--like").first().click()
      await sheet.locator(".kr-reason__skip").click()
      await expect(sheet).toBeHidden()
      await expect
        .poll(async () => withDb((sql) => sql`SELECT reason FROM likes WHERE from_user=${ua.id} AND to_user=${ub.id}`), {
          timeout: 15_000,
        })
        .toEqual([{ reason: null }])
      await browserCtx.close()
    } finally {
      await a.dispose()
      await b.dispose()
    }
  })
})

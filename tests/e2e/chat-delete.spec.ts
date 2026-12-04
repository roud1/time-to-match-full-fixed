import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Deleting a conversation in the app (long press / context menu → Удалить). Before, only the local
 * copy was dropped and the next sync with the server brought the chat straight back. Now it stays
 * deleted on this device; a new message brings it back with only the new message.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Delete chat @db", () => {
  test("a deleted chat stays deleted after reload; a new message brings back only the new one", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const ua = await registerUserViaApi(a, createTestUser("cd-a"))
    const ub = await registerUserViaApi(b, createTestUser("cd-b"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET name = 'Delta', profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id IN ${sql([ua.id, ub.id])}`
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] }).matches[0].id
      await b.post(`/api/matches/${mb}/message`, { data: { text: "Старое сообщение" } })

      const phone = devices["Pixel 7"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      const page = await browserCtx.newPage()
      await page.goto("/app?tab=chat")
      const row = page.locator(".ttm-app-chats__row", { hasText: "Delta" })
      await expect(row).toBeVisible({ timeout: 20_000 })
      await row.click({ button: "right" })
      await page.getByRole("alertdialog").getByRole("button", { name: /Удалить|Delete/ }).click()
      await expect(row).toHaveCount(0)

      // Still gone after the app reloads and syncs with the server.
      await page.reload()
      await expect(page.locator(".ttm-app-chats__list, .ttm-app-chats__empty").first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(1500)
      await expect(page.locator(".ttm-app-chats__row", { hasText: "Delta" })).toHaveCount(0)

      // The match is still there: a new message brings the chat back, without the old history.
      await page.waitForTimeout(1100)
      await b.post(`/api/matches/${mb}/message`, { data: { text: "Новое сообщение" } })
      await page.reload()
      const back = page.locator(".ttm-app-chats__row", { hasText: "Delta" })
      await expect(back).toBeVisible({ timeout: 20_000 })
      await back.click()
      await expect(page.getByText("Новое сообщение").first()).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText("Старое сообщение")).toHaveCount(0)
      await browserCtx.close()
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`
      await sql.end()
      await a.dispose()
      await b.dispose()
    }
  })

  test("a match without messages can be deleted too, even when the phone clock is behind", async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ready = (await (await a.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const ua = await registerUserViaApi(a, createTestUser("cd2-a"))
    const ub = await registerUserViaApi(b, createTestUser("cd2-b"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET name = 'Echo', profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id IN ${sql([ua.id, ub.id])}`
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })

      const phone = devices["Pixel 7"]
      const browserCtx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      // This phone's clock is 10 minutes behind the server.
      await browserCtx.addInitScript(() => {
        const shift = 10 * 60 * 1000
        const realNow = Date.now.bind(Date)
        Date.now = () => realNow() - shift
      })
      const page = await browserCtx.newPage()
      await page.goto("/app?tab=chat")
      const row = page.locator(".ttm-app-chats__row", { hasText: "Echo" })
      await expect(row).toBeVisible({ timeout: 20_000 })
      await row.click({ button: "right" })
      await page.getByRole("alertdialog").getByRole("button", { name: /Удалить|Delete/ }).click()
      await expect(row).toHaveCount(0)
      await page.reload()
      await expect(page.locator(".ttm-app-chats__list, .ttm-app-chats__empty").first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(1500)
      await expect(page.locator(".ttm-app-chats__row", { hasText: "Echo" })).toHaveCount(0)
      await expect(page.locator(".kr-time-strip__item", { hasText: "Echo" })).toHaveCount(0)
      await browserCtx.close()
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`
      await sql.end()
      await a.dispose()
      await b.dispose()
    }
  })
})

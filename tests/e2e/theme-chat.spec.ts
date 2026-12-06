import { test, expect, devices, request as playwrightRequest, type Page } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Light theme inside the app: the open chat (room background, timer, the other person's
 * messages, the message field), the feed dock and the map follow the chosen theme. The Kairo
 * shell used to pin its dark palette whatever the setting, so the chat stayed dark with a light
 * header. The dark theme must stay as it was.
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

/** Relative luminance (0 = black, 1 = white) of an element's background colour. */
async function bgLuminance(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (el) => {
        const m = getComputedStyle(el)
          .backgroundColor.match(/[\d.]+/g)!
          .map(Number)
        const [r, g, b] = m.slice(0, 3).map((v) => {
          const c = v / 255
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      },
      undefined,
      { timeout: 10_000 }
    )
}

test.describe("Light theme in the app @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as {
      mode?: string
      database?: string
    }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("chat room, timer, messages and field follow the theme; dark stays dark", async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const ctx = () =>
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const a = await ctx()
    const b = await ctx()
    const ua = await registerUserViaApi(a, createTestUser("th-a"))
    const ub = await registerUserViaApi(b, createTestUser("th-b"))
    try {
      await markEmailVerified(ua.email)
      await markEmailVerified(ub.email)
      await withDb(
        (sql) =>
          sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
            sensitiveDataConsentAt: new Date().toISOString(),
          })} WHERE id IN ${sql([ua.id, ub.id])}`
      )
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      const mb = ((await (await b.get("/api/matches")).json()) as { matches: { id: string }[] })
        .matches[0].id
      expect(
        (
          await b.post(`/api/matches/${mb}/message`, { data: { text: "Привет из светлой темы" } })
        ).ok()
      ).toBe(true)

      const phone = devices["Pixel 7"]
      for (const theme of ["light", "dark"] as const) {
        const browserCtx = await browser.newContext({
          ...phone,
          userAgent: `${phone.userAgent} TTMApp/1`,
          storageState: await a.storageState(),
          baseURL,
          locale: "ru-RU",
        })
        await browserCtx.addInitScript((t) => localStorage.setItem("lv-theme", t), theme)
        const page = await browserCtx.newPage()
        await page.goto(`/app?tab=chat&with=${discoverIdToNumeric(ub.id)}`)
        await expect(page.getByRole("textbox", { name: "Сообщение..." })).toBeVisible({
          timeout: 25_000,
        })
        await expect(page.getByText("Привет из светлой темы")).toBeVisible()
        await expect(page.locator("html")).toHaveAttribute("data-lv-theme", theme)

        for (const sel of [
          ".ttm-chat-area__body",
          ".ttm-chat-area__footer",
          ".kr-sand",
          ".ttm-chat-bubble--them",
          ".ttm-chat-composer__input",
        ]) {
          const lum = await bgLuminance(page, sel)
          if (theme === "light") expect(lum, `${sel} should be light`).toBeGreaterThan(0.6)
          else expect(lum, `${sel} should stay dark`).toBeLessThan(0.1)
        }

        // Text stays readable on the light ground: the message text is dark ink.
        if (theme === "light") {
          const ink = await page
            .locator(".ttm-chat-bubble--them")
            .first()
            .evaluate((el) => getComputedStyle(el).color)
          expect(ink).toBe("rgb(29, 21, 40)")
        }

        await page.goto("/app?tab=map")
        await expect(page.locator(".ttm-app-map__stage")).toBeVisible({ timeout: 20_000 })
        // The dock is a floating pill: its colour is on the inner row.
        for (const sel of [".ttm-app-map__stage", ".ttm-app-dock__inner"]) {
          const lum = await bgLuminance(page, sel)
          if (theme === "light") expect(lum, `${sel} should be light`).toBeGreaterThan(0.6)
          else expect(lum, `${sel} should stay dark`).toBeLessThan(0.1)
        }
        await browserCtx.close()
      }
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await a.dispose()
      await b.dispose()
    }
  })
})

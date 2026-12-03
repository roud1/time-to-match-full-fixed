import { test, expect, devices, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi, type RegisteredUser } from "./helpers/test-user"

/**
 * Moderation: a report carries the reporter's own description, the admin can close it or ban the
 * reported account from /admin, and demo (test) profiles are shown to admins only.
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

function discoverIdToNumeric(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return 200_000 + (Math.abs(h) % 700_000)
}

const newApi = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })

async function user(api: APIRequestContext, prefix: string): Promise<RegisteredUser> {
  const u = await registerUserViaApi(api, createTestUser(prefix))
  await markEmailVerified(u.email)
  await withDb(
    (sql) => sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
      photoUrls: ["/demo/people/demo-3.jpg"],
      sensitiveDataConsentAt: new Date().toISOString(),
    })} WHERE id = ${u.id}`
  )
  return u
}

async function discoverIds(api: APIRequestContext): Promise<string[]> {
  const body = (await (await api.get("/api/discover?limit=200&maxDistance=500")).json()) as { profiles: { id: string }[] }
  return body.profiles.map((p) => p.id)
}

async function matchPeers(api: APIRequestContext): Promise<string> {
  return JSON.stringify(await (await api.get("/api/matches")).json())
}

test.describe("Moderation @db", () => {
  test.beforeEach(async ({ request }) => {
    const ready = (await (await request.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
  })

  test("report from the chat with a description; admin bans from /admin, then unbans", async ({ browser }) => {
    test.setTimeout(150_000)
    const a = await newApi()
    const b = await newApi()
    const admin = await newApi()
    const ua = await user(a, "mod-a")
    const ub = await user(b, "mod-b")
    const uadm = await user(admin, "mod-admin")
    try {
      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${uadm.id}`)
      await a.post("/api/discover/like", { data: { targetUserId: ub.id } })
      await b.post("/api/discover/like", { data: { targetUserId: ua.id } })
      expect(await matchPeers(a)).toContain(ub.id)

      // A reports B from the chat: "Other" needs a description.
      const phone = devices["Pixel 7"]
      const ctxA = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await a.storageState(),
        baseURL,
        locale: "ru-RU",
      })
      const page = await ctxA.newPage()
      await page.goto(`/app?tab=chat&with=${discoverIdToNumeric(ub.id)}`)
      await page.getByRole("button", { name: "Меню чата" }).click({ timeout: 25_000 })
      await page.getByRole("button", { name: "Безопасность и жалобы" }).first().click()
      const dialog = page.getByRole("dialog")
      await dialog.getByRole("button", { name: /Пожаловаться/ }).click()
      await dialog.getByRole("button", { name: "Другое", exact: true }).click()
      const submit = dialog.getByRole("button", { name: "Отправить", exact: true })
      await expect(submit).toBeDisabled()
      const details = "Просит перевести деньги на карту"
      await page.getByTestId("report-details").fill(details)
      await expect(submit).toBeEnabled()
      await submit.click()
      await expect(dialog.getByText("Спасибо, что написали")).toBeVisible({ timeout: 10_000 })
      await ctxA.close()

      const [stored] = await withDb(
        (sql) => sql<{ id: string; reason: string; comment: string }[]>`
          SELECT id, reason, comment FROM reports WHERE reporter_id = ${ua.id} AND reported_user_id = ${ub.id}`
      )
      expect(stored).toMatchObject({ reason: "other", comment: details })

      // Regular users cannot act on reports.
      expect((await a.post(`/api/admin/reports/${stored.id}`, { data: { action: "ban" } })).status()).toBe(403)

      // The admin sees the description and bans B from the panel.
      const ctxAdmin = await browser.newContext({ storageState: await admin.storageState(), baseURL, locale: "ru-RU" })
      const adminPage = await ctxAdmin.newPage()
      adminPage.on("dialog", (d) => void d.accept())
      await adminPage.goto("/admin")
      const card = adminPage.locator(`[data-report-id="${stored.id}"]`)
      await expect(card).toBeVisible({ timeout: 20_000 })
      await expect(card.getByTestId("admin-report-comment")).toContainText(details)
      await card.getByRole("textbox").fill("Мошенничество, заблокирован")
      await card.getByTestId("admin-report-ban").click()
      await expect(card).toHaveCount(0, { timeout: 10_000 })

      // B is signed out everywhere and cannot sign in; A no longer sees B anywhere.
      const [after] = await withDb(
        (sql) => sql<{ status: string; admin_notes: string; is_blocked: boolean }[]>`
          SELECT r.status, r.admin_notes, u.is_blocked FROM reports r JOIN users u ON u.id = r.reported_user_id
          WHERE r.id = ${stored.id}`
      )
      expect(after).toEqual({ status: "resolved", admin_notes: "Мошенничество, заблокирован", is_blocked: true })
      expect((await b.post("/api/v1/auth/refresh")).ok()).toBe(false)
      const relogin = await (await newApi()).post("/api/v1/auth/login", { data: { email: ub.email, password: ub.password } })
      expect(relogin.status()).toBe(403)
      expect(await discoverIds(a)).not.toContain(ub.id)
      expect(await matchPeers(a)).not.toContain(ub.id)

      // Closed tab: the report is there, and the admin can unblock.
      await adminPage.getByTestId("admin-reports-closed").click()
      const closed = adminPage.locator(`[data-report-id="${stored.id}"]`)
      await expect(closed).toContainText("Заблокирован")
      await closed.getByTestId("admin-report-unban").click()
      await expect(closed.getByTestId("admin-report-unban")).toHaveCount(0, { timeout: 10_000 })
      await ctxAdmin.close()

      const back = await (await newApi()).post("/api/v1/auth/login", { data: { email: ub.email, password: ub.password } })
      expect(back.ok(), await back.text()).toBe(true)
      expect(await matchPeers(a)).toContain(ub.id)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id, uadm.id])}`)
      await Promise.all([a, b, admin].map((x) => x.dispose()))
    }
  })

  test("dismiss closes a report without touching the account", async () => {
    const a = await newApi()
    const b = await newApi()
    const ua = await user(a, "mod-d-a")
    const ub = await user(b, "mod-d-b")
    try {
      const sent = await a.post("/api/v1/report", { data: { reportedUserId: ub.id, reasonKey: "spam", comment: "просто не понравился" } })
      expect(sent.ok()).toBe(true)
      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${ua.id}`)
      const queue = (await (await a.get("/api/admin/reports")).json()) as {
        reports: { id: string; reportedUserId: string; comment: string; reportedBlocked: boolean }[]
      }
      const report = queue.reports.find((r) => r.reportedUserId === ub.id)!
      expect(report).toMatchObject({ comment: "просто не понравился", reportedBlocked: false })
      const res = await a.post(`/api/admin/reports/${report.id}`, { data: { action: "dismiss" } })
      expect(await res.json()).toMatchObject({ status: "dismissed", reportedBlocked: false })
      const pending = await (await a.get("/api/admin/reports")).json()
      expect(JSON.stringify(pending)).not.toContain(report.id)
      const closed = await (await a.get("/api/admin/reports?view=closed")).json()
      expect(JSON.stringify(closed)).toContain(report.id)
      expect((await a.post(`/api/admin/reports/00000000-0000-0000-0000-000000000000`, { data: { action: "resolve" } })).status()).toBe(404)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await Promise.all([a, b].map((x) => x.dispose()))
    }
  })

  test("demo (test) profiles are hidden from regular users and shown to admins", async () => {
    const viewer = await newApi()
    const adm = await newApi()
    const demo = await newApi()
    const uv = await user(viewer, "mod-v")
    const uadm = await user(adm, "mod-v-adm")
    const ud = await user(demo, "mod-demo")
    try {
      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${uadm.id}`)
      await withDb(
        (sql) => sql`UPDATE users SET profile = profile || ${sql.json({ demo: true })} WHERE id = ${ud.id}`
      )
      // The demo account liked both: only the admin sees it as an incoming like.
      await demo.post("/api/discover/like", { data: { targetUserId: uv.id } })
      await demo.post("/api/discover/like", { data: { targetUserId: uadm.id } })

      expect(await discoverIds(viewer)).not.toContain(ud.id)
      expect(await discoverIds(adm)).toContain(ud.id)
      const vLikes = (await (await viewer.get("/api/likes/incoming")).json()) as { count: number }
      const aLikes = (await (await adm.get("/api/likes/incoming")).json()) as { count: number }
      expect(vLikes.count).toBe(0)
      expect(aLikes.count).toBe(1)

      // Even with a match, a regular user does not see the demo account in chats.
      await viewer.post("/api/discover/like", { data: { targetUserId: ud.id } })
      await adm.post("/api/discover/like", { data: { targetUserId: ud.id } })
      expect(await matchPeers(viewer)).not.toContain(ud.id)
      expect(await matchPeers(adm)).toContain(ud.id)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([uv.id, uadm.id, ud.id])}`)
      await Promise.all([viewer, adm, demo].map((x) => x.dispose()))
    }
  })
})

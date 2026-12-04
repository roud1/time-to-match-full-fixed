import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"
import { escapeHtml, passwordResetTemplate } from "@/server/email/templates"

/**
 * Password recovery when the server cannot send email: the forgot-password page says so and points
 * to support, and an admin can create a one-time "set a new password" link for the account.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"
const newApi = () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })

async function withDb<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const { default: postgres } = await import("postgres")
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    return await fn(sql)
  } finally {
    await sql.end()
  }
}

async function requirePostgres(api: APIRequestContext) {
  const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
  test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
}

test.describe("Password recovery without email @db", () => {
  test.use({ locale: "ru-RU" })

  test("forgot password: no email on the server → clear message and a support link", async ({ page }) => {
    const api = await newApi()
    await requirePostgres(api)
    const res = await api.post("/api/v1/auth/forgot-password", { data: { email: "someone@ttm-test.local" } })
    test.skip(res.status() !== 503, "Email is configured on this server")
    expect(await res.json()).toMatchObject({ error: "email_unavailable" })
    await api.dispose()

    await page.context().addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
    await page.goto("/forgot-password")
    await page.getByRole("textbox").fill("someone@ttm-test.local")
    await page.getByRole("button", { name: "Отправить ссылку" }).click()
    await expect(page.locator(".ttm-app-login__form-error")).toContainText("Восстановление по почте пока не работает")
    await expect(page.getByTestId("forgot-support")).toHaveAttribute("href", /^mailto:/)
  })

  test("admin creates a one-time link; the user sets a new password with it", async ({ browser }) => {
    test.setTimeout(120_000)
    const admin = await newApi()
    await requirePostgres(admin)
    const plain = await newApi()
    const ua = await registerUserViaApi(admin, createTestUser("reset-admin"))
    const ub = await registerUserViaApi(plain, createTestUser("reset-user"))
    await markEmailVerified(ua.email)
    await markEmailVerified(ub.email)
    try {
      await withDb((sql) => sql`UPDATE users SET role = 'admin' WHERE id = ${ua.id}`)

      // Regular users cannot create links; unknown addresses are reported to the admin.
      expect((await plain.post("/api/admin/password-reset", { data: { email: ua.email } })).status()).toBe(403)
      expect(
        (await admin.post("/api/admin/password-reset", { data: { email: `nobody-${Date.now()}@ttm-test.local` } })).status()
      ).toBe(404)

      // From the admin panel.
      const ctxAdmin = await browser.newContext({ storageState: await admin.storageState(), baseURL, locale: "ru-RU" })
      await ctxAdmin.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
      const adminPage = await ctxAdmin.newPage()
      await adminPage.goto("/admin")
      const box = adminPage.getByTestId("admin-password-reset")
      await box.getByLabel("Email аккаунта").fill(ub.email.toUpperCase())
      await box.getByRole("button", { name: "Создать ссылку" }).click()
      const linkField = box.getByTestId("admin-reset-link")
      await expect(linkField).toHaveValue(/\/reset-password\?token=/, { timeout: 10_000 })
      const link = new URL(await linkField.inputValue())
      await ctxAdmin.close()

      // The link opens the normal "new password" page; the user's other sessions end.
      const ctxUser = await browser.newContext({ locale: "ru-RU" })
      await ctxUser.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL }])
      const userPage = await ctxUser.newPage()
      await userPage.goto(link.pathname + link.search)
      const fields = userPage.locator('input[type="password"]')
      await fields.nth(0).fill("N3w!Passw0rd-kairo")
      await fields.nth(1).fill("N3w!Passw0rd-kairo")
      await userPage.getByRole("button", { name: "Сохранить пароль" }).click()
      await expect
        .poll(async () => (await (await newApi()).post("/api/v1/auth/login", { data: { email: ub.email, password: "N3w!Passw0rd-kairo" } })).ok(), {
          timeout: 15_000,
        })
        .toBe(true)
      await ctxUser.close()

      expect((await plain.post("/api/v1/auth/refresh", { data: {} })).ok()).toBe(false)
      const old = await (await newApi()).post("/api/v1/auth/login", { data: { email: ub.email, password: ub.password } })
      expect(old.status()).toBe(401)
      // One use only.
      const token = link.searchParams.get("token")!
      const again = await (await newApi()).post("/api/v1/auth/reset-password", { data: { token, password: "Other!Passw0rd-1" } })
      expect(again.status()).toBe(400)
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id IN ${sql([ua.id, ub.id])}`)
      await Promise.all([admin, plain].map((x) => x.dispose()))
    }
  })

  test("reset email is Kairo-branded and does not render HTML from the user's name", () => {
    const { subject, html } = passwordResetTemplate({ name: '<img src=x onerror="alert(1)">', resetUrl: "https://example.test/r" })
    expect(subject).toContain("Kairo")
    expect(html).not.toContain("<img src=x")
    expect(html).toContain(escapeHtml("<img src=x"))
  })
})

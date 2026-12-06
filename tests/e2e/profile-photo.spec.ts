import path from "node:path"
import { test, expect, devices, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * A photo added in "Edit profile" reaches the server at once — without S3 (inline photo) and
 * without pressing "Save" (which waits for the other required fields). Before, the inline photo
 * was rejected by the photo API and only stayed on the phone, so nobody else could see it.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

/**
 * The session cookies are Secure (production build). Playwright's API client keeps them but
 * does not send them over plain http to 127.0.0.1 (CI's address), so pass them by hand.
 */
async function sessionCookieHeader(api: import("@playwright/test").APIRequestContext) {
  const cookies = (await api.storageState()).cookies
  return { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") }
}

test.describe("Profile photo upload @db", () => {
  test("a photo added in Edit profile is saved on the server right away", async ({ browser }) => {
    test.setTimeout(90_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const user = await registerUserViaApi(api, createTestUser("photo"))
    await markEmailVerified(user.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id = ${user.id}`

      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
      })
      const page = await ctx.newPage()
      await page.goto("/app")
      await page.waitForLoadState("networkidle")
      await page.goto("/profile")
      await page.locator(".kr-me__edit").click()
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles(path.join(process.cwd(), "public/demo/people/demo-3.jpg"))

      await expect
        .poll(async () => {
          const res = await api.get("/api/profile/photos", { headers: await sessionCookieHeader(api) })
          return ((await res.json()) as { photos?: unknown[] }).photos?.length ?? 0
        }, { timeout: 15_000 })
        .toBe(1)
      await ctx.close()
    } finally {
      await sql`DELETE FROM users WHERE id = ${user.id}`
      await sql.end()
      await api.dispose()
    }
  })

  test("photos that stayed only on the phone are sent to the server on the next app start", async ({ browser }) => {
    test.setTimeout(90_000)
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok", "Requires Postgres")
    const user = await registerUserViaApi(api, createTestUser("photo-repair"))
    await markEmailVerified(user.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await sql`UPDATE users SET profile = COALESCE(profile, '{}'::jsonb) || ${sql.json({
        sensitiveDataConsentAt: new Date().toISOString(),
      })} WHERE id = ${user.id}`
      // A tiny inline JPEG as an older version left it: in the local profile only.
      const dataUrl =
        "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="
      const phone = devices["Pixel 7"]
      const ctx = await browser.newContext({
        ...phone,
        userAgent: `${phone.userAgent} TTMApp/1`,
        storageState: await api.storageState(),
        baseURL,
      })
      await ctx.addInitScript(
        ({ email, name, photo }) => {
          if (localStorage.getItem("ttm-user-profile")) return
          localStorage.setItem(
            "ttm-user-profile",
            JSON.stringify({ email, name, bio: "", gender: "female", lookingFor: "all", registeredAt: Date.now(), photoUrls: [photo] })
          )
          localStorage.setItem("ttm-session", JSON.stringify({ email, remember: true }))
        },
        { email: user.email, name: user.name, photo: dataUrl }
      )
      const page = await ctx.newPage()
      await page.goto("/app")
      await expect
        .poll(async () => {
          const res = await api.get("/api/profile/photos", { headers: await sessionCookieHeader(api) })
          return ((await res.json()) as { photos?: unknown[] }).photos?.length ?? 0
        }, { timeout: 20_000 })
        .toBe(1)
      await ctx.close()
    } finally {
      await sql`DELETE FROM users WHERE id = ${user.id}`
      await sql.end()
      await api.dispose()
    }
  })
})

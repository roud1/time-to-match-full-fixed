import { test, expect } from "@playwright/test"

/**
 * Lost connection: the app shows the Kairo screen (no internet / server not answering), re-checks
 * by itself and disappears when the server answers again. The same static page (/offline.html) is
 * the Android app's start / error screen and the PWA's offline fallback.
 */
test.describe("Connection screens", () => {
  test("no internet → Kairo screen; back online → it goes away", async ({ page, context }) => {
    await page.goto("/")
    await page.waitForLoadState("networkidle")
    await context.setOffline(true)
    const guard = page.getByTestId("connection-guard")
    await expect(guard).toBeVisible()
    await expect(guard).toHaveAttribute("data-state", "offline")
    await expect(guard.getByRole("button")).toBeVisible()
    await context.setOffline(false)
    await expect(guard).toHaveCount(0, { timeout: 15_000 })
  })

  test("server not answering → 'temporarily unavailable', recovers by itself", async ({ page }) => {
    await page.goto("/")
    await page.waitForLoadState("networkidle")
    let down = true
    await page.route("**/api/**", (route) => (down ? route.fulfill({ status: 503, body: "" }) : route.fallback()))
    // A failing API call of the app triggers the check; /api/ready fails too → the screen.
    await page.evaluate(() => fetch("/api/me").catch(() => null))
    const guard = page.getByTestId("connection-guard")
    await expect(guard).toBeVisible({ timeout: 10_000 })
    await expect(guard).toHaveAttribute("data-state", "server")
    await expect(guard).toContainText(/Повторная попытка через|Retrying in/)
    down = false
    await guard.getByRole("button").click()
    await expect(guard).toHaveCount(0, { timeout: 15_000 })
  })

  test("one failed request with a healthy server does not show the screen", async ({ page }) => {
    await page.goto("/")
    await page.waitForLoadState("networkidle")
    await page.route("**/api/me", (route) => route.abort())
    await page.evaluate(() => fetch("/api/me").catch(() => null))
    await page.waitForTimeout(2_000)
    await expect(page.getByTestId("connection-guard")).toHaveCount(0)
  })

  test("static offline page: server down → waits; server back → opens the app", async ({ page }) => {
    let down = true
    await page.route("**/api/ready*", (route) => (down ? route.fulfill({ status: 503, body: "{}" }) : route.fallback()))
    await page.goto("/offline.html")
    await expect(page.locator("body")).toHaveAttribute("data-state", "server")
    await expect(page.locator("h1")).toHaveText(/Kairo/)
    await expect(page.locator("img.logo")).toBeVisible()
    down = false
    await page.locator("#retry").click()
    await page.waitForURL((url) => url.pathname === "/" || url.pathname.startsWith("/app"), { timeout: 15_000 })
  })

  test("/api/ready can be read by the Android app's offline screen (CORS)", async ({ request }) => {
    const res = await request.get("/api/ready", { headers: { origin: "https://localhost" } })
    expect(res.headers()["access-control-allow-origin"]).toBe("*")
    expect(res.headers()["cache-control"]).toContain("no-store")
    const body = (await res.json()) as Record<string, unknown>
    expect(body).not.toHaveProperty("error")
  })
})

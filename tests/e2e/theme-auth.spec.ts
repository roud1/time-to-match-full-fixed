import { test, expect, devices, type Locator } from "@playwright/test"

/**
 * The start page and the sign-in / sign-up / password screens follow the light theme: pale blue
 * background, dark ink. The top bar (back arrow, language switcher) and the start-page headline must
 * be dark ink on a light surface — never light-on-light.
 */
const phone = devices["iPhone 13"]
const { defaultBrowserType: _b, ...phoneOpts } = phone
test.use({ ...phoneOpts, userAgent: `${phone.userAgent} TTMApp/1`, locale: "ru-RU", contextOptions: { reducedMotion: "reduce" } })

async function luminance(loc: Locator, prop: "color" | "backgroundColor"): Promise<number> {
  return loc.first().evaluate((el, p) => {
    const m = getComputedStyle(el)[p].match(/[\d.]+/g)!.map(Number)
    const [r, g, b] = m.slice(0, 3).map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    const alpha = m.length > 3 ? m[3] : 1
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) * alpha
  }, prop)
}

test.describe("Auth screens in the light theme", () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => localStorage.setItem("lv-theme", "light"))
  })

  for (const path of ["/login", "/register", "/forgot-password"]) {
    test(`${path}: back arrow and language switcher readable on the light background`, async ({ page }) => {
      await page.goto(path)
      await expect(page.locator("html")).toHaveAttribute("data-lv-theme", "light")
      const back = page.locator(".ttm-app-back")
      const lang = page.locator(".ttm-lang-switcher button").first()
      await expect(back).toBeVisible({ timeout: 20_000 })
      await expect(lang).toBeVisible()
      expect(await luminance(back, "color"), "back arrow in dark ink").toBeLessThan(0.1)
      expect(await luminance(lang, "color"), "language label in dark ink").toBeLessThan(0.1)
      expect(await luminance(lang, "backgroundColor"), "light pill").toBeGreaterThan(0.6)
      const pageBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
      expect(pageBg, "pale blue page").toBe("rgb(216, 234, 227)")
    })
  }

  test("start page headline in dark ink", async ({ page }) => {
    await page.goto("/")
    const h1 = page.locator("main h1, h1").first()
    await expect(h1).toBeVisible({ timeout: 20_000 })
    expect(await luminance(h1, "color")).toBeLessThan(0.1)
  })
})

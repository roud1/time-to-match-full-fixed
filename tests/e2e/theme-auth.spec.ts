import { test, expect, devices, type Locator } from "@playwright/test"

/**
 * The start page and the sign-in / sign-up / password screens stay dark in the light theme too.
 * Their top bar and the start-page headline must therefore keep light ink on the dark background:
 * before, the headline and the back arrow turned dark ink (almost invisible) and the language
 * switcher a white pill.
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

test.describe("Dark auth screens in the light theme", () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => localStorage.setItem("lv-theme", "light"))
  })

  for (const path of ["/login", "/register", "/forgot-password"]) {
    test(`${path}: back arrow and language switcher readable on the dark background`, async ({ page }) => {
      await page.goto(path)
      await expect(page.locator("html")).toHaveAttribute("data-lv-theme", "light")
      const back = page.locator(".ttm-app-back")
      const lang = page.locator(".ttm-lang-switcher button").first()
      await expect(back).toBeVisible({ timeout: 20_000 })
      await expect(lang).toBeVisible()
      expect(await luminance(back, "color"), "back arrow in light ink").toBeGreaterThan(0.6)
      expect(await luminance(lang, "color"), "language label in light ink").toBeGreaterThan(0.6)
      expect(await luminance(lang, "backgroundColor"), "no white pill").toBeLessThan(0.1)
    })
  }

  test("start page headline in light ink", async ({ page }) => {
    await page.goto("/")
    const h1 = page.locator("main h1, h1").first()
    await expect(h1).toBeVisible({ timeout: 20_000 })
    expect(await luminance(h1, "color")).toBeGreaterThan(0.6)
  })
})

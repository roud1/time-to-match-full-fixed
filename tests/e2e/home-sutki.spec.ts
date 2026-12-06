import { expect, test } from "@playwright/test"

/** Start page: calm night (dark theme) or pale blue (light theme), the brand serif for the headline only, a readable button in the UI font. */
test.describe("Start page: Сутки design", () => {
  for (const theme of ["dark", "light"]) {
    test(`background by theme and serif headline (${theme} theme)`, async ({ page, context, baseURL }) => {
      // Russian copy: the Cyrillic part of the font must load too.
      await context.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL! }])
      await page.addInitScript((t) => {
        try {
          localStorage.setItem("lv-theme", t)
          localStorage.setItem("locale", "ru")
        } catch {}
      }, theme)
      await page.goto("/")
      const h1 = page.locator("#lv-home-title")
      await expect(h1).toBeVisible()

      // The page follows the theme: the night in the dark one, pale blue in the light one.
      const dark = theme === "dark"
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
        .toBe(dark ? "rgb(21, 19, 43)" : "rgb(203, 218, 240)")

      // The headline uses Cormorant Garamond (and the font file really loaded); the button the UI font.
      expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Cormorant Garamond")
      const cta = page.locator("main a[href='/register'], main a[href='/app']").first()
      expect(await cta.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Manrope")
      await page.waitForFunction(() => document.fonts.check('300 24px "Cormorant Garamond"', "Сутки"), null, { timeout: 10_000 })

      // Cream button with night ink (dark theme); deep violet with cream ink (light theme).
      const [fg, btn] = await cta.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
      expect(btn).toBe(dark ? "rgb(245, 235, 221)" : "rgb(42, 35, 70)")
      expect(fg).toBe(dark ? "rgb(21, 19, 43)" : "rgb(245, 235, 221)")

      // iPhone home-screen app: the strip iOS leaves under the page takes the colour of the page's bottom edge.
      await page.evaluate(() => document.documentElement.setAttribute("data-ios-pwa", "1"))
      // (html fades its colour on theme changes, so wait for the end of the fade)
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
        .toBe(dark ? "rgb(36, 30, 61)" : "rgb(203, 218, 240)")
    })
  }
})

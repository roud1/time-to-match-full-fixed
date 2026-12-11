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
        .toBe(dark ? "rgb(11, 10, 22)" : "rgb(246, 243, 251)")

      // The headline and the button use Onest (and the font file really loaded).
      expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Onest")
      const cta = page.locator("main a[href='/register'], main a[href='/app']").first()
      expect(await cta.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Onest")
      await page.waitForFunction(() => document.fonts.check('300 24px "Onest"', "Сутки"), null, { timeout: 10_000 })
      // Thin, neat type: the headline is Light 300, and letters are drawn smaller than the font size
      // (font-size-adjust 0.47 against Onest's 0.527), the same on every screen.
      const [w, adjust] = await h1.evaluate((el) => [getComputedStyle(el).fontWeight, getComputedStyle(el).fontSizeAdjust])
      expect(w).toBe("300")
      expect(adjust).toContain("0.47")

      // Pink → orange gradient button over solid pink: dark ink (dark theme); deep pink with white ink (light theme).
      const [fg, btn] = await cta.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
      expect(btn).toBe(dark ? "rgb(255, 95, 162)" : "rgb(194, 48, 122)")
      expect(fg).toBe(dark ? "rgb(26, 10, 23)" : "rgb(255, 255, 255)")

      // iPhone home-screen app: the strip iOS leaves under the page takes the colour of the page's bottom edge.
      await page.evaluate(() => document.documentElement.setAttribute("data-ios-pwa", "1"))
      // (html fades its colour on theme changes, so wait for the end of the fade)
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
        .toBe(dark ? "rgb(11, 10, 22)" : "rgb(246, 243, 251)")
    })
  }
})

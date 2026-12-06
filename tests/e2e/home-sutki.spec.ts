import { expect, test } from "@playwright/test"

/** Start page in the "Сутки" design: night sky, Cormorant Garamond display type, readable button. */
test.describe("Start page: Сутки design", () => {
  for (const theme of ["dark", "light"]) {
    test(`night sky and Cormorant Garamond headline (${theme} theme)`, async ({ page, context, baseURL }) => {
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

      // The page background is the night sky in both themes.
      const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
      expect(bg).toBe("rgb(20, 18, 56)")

      // Headline and main button use Cormorant Garamond, and the font file really loaded.
      expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Cormorant Garamond")
      const cta = page.locator("main a[href='/register'], main a[href='/app']").first()
      expect(await cta.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Cormorant Garamond")
      await page.waitForFunction(() => document.fonts.check('300 24px "Cormorant Garamond"', "Сутки"), null, { timeout: 10_000 })

      // Warm light button with dark ink.
      const [fg, btn] = await cta.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
      expect(btn).toBe("rgb(255, 242, 214)")
      expect(fg).toBe("rgb(27, 22, 68)")

      // iPhone home-screen app: the strip iOS leaves under the page gets the dawn colour, not a dark band.
      await page.evaluate(() => document.documentElement.setAttribute("data-ios-pwa", "1"))
      // (html fades its colour on theme changes, so wait for the end of the fade)
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor))
        .toBe("rgb(141, 82, 116)")
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundImage)).toContain(
        "linear-gradient",
      )
    })
  }
})

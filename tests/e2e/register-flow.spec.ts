import { test, expect, devices, type Locator } from "@playwright/test"

/**
 * Sign-up walked through the real UI: all four steps, validation on each, and the finished profile
 * landing on /welcome — with no uncaught page errors on the way (the location sync once looped into
 * "Maximum call stack size exceeded" on submit). Also checks the light theme keeps picked choices
 * and the "Back" button readable.
 */
const phone = devices["iPhone 13"]
const { defaultBrowserType: _b, ...phoneOpts } = phone
test.use({ ...phoneOpts, userAgent: `${phone.userAgent} TTMApp/1`, locale: "ru-RU", contextOptions: { reducedMotion: "reduce" } })

async function luminance(loc: Locator, prop: "color" | "backgroundColor"): Promise<number> {
  return loc.evaluate((el, p) => {
    const m = getComputedStyle(el)[p].match(/[\d.]+/g)!.map(Number)
    const [r, g, b] = m.slice(0, 3).map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }, prop)
}

test.describe("Sign-up flow", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: "ttm-locale", value: "ru", url: baseURL! }])
    await context.addInitScript(() => localStorage.setItem("locale", "ru"))
  })

  test("four steps with validation end on /welcome without page errors", async ({ page }) => {
    test.setTimeout(90_000)
    const pageErrors: string[] = []
    page.on("pageerror", (e) => pageErrors.push(String(e)))
    const next = () => page.getByRole("button", { name: "Далее" }).click()
    const progress = page.getByRole("progressbar")

    await page.goto("/register")
    await expect(progress).toHaveAttribute("aria-label", /1\/4/, { timeout: 20_000 })

    // Step 1: empty submit shows errors and stays.
    await next()
    await expect(page.locator(".ttm-app-login__error").first()).toBeVisible()
    await expect(progress).toHaveAttribute("aria-valuenow", "1")
    const inputs = page.locator("main input")
    await inputs.nth(0).fill("Аня")
    await inputs.nth(1).fill(`reg-flow-${Date.now()}@ttm-test.local`)
    await inputs.nth(2).fill("E2eTest!Pass123")
    await inputs.nth(3).fill("E2eTest!Pass123")
    await next()
    await expect(progress).toHaveAttribute("aria-valuenow", "2")

    // Step 2: birthdate, gender, city, interests.
    await page.getByRole("textbox", { name: "ДД.ММ.ГГГГ" }).fill("15.05.1996")
    // "Looking for" follows "I am" until it is picked by hand.
    const lookMen = page.getByRole("button", { name: "Мужчин", exact: true })
    const lookWomen = page.getByRole("button", { name: "Женщин", exact: true })
    const lookAll = page.getByRole("button", { name: "Всех", exact: true })
    await expect(lookWomen).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("button", { name: "Женщина" }).click()
    await expect(lookMen).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("button", { name: "Другое" }).click()
    await expect(lookAll).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("button", { name: "Мужчина" }).click()
    await expect(lookWomen).toHaveAttribute("aria-pressed", "true")
    await lookAll.click()
    await page.getByRole("button", { name: "Женщина" }).click()
    await expect(lookAll, "a hand-picked choice stays").toHaveAttribute("aria-pressed", "true")
    await lookMen.click()
    await page.getByRole("combobox", { name: "Ваш город" }).click()
    await page.getByRole("option").nth(2).click()
    for (const n of ["Кофе", "Книги", "Природа"]) await page.getByRole("button", { name: n, exact: true }).click()
    await next()
    await expect(progress).toHaveAttribute("aria-valuenow", "3")

    // Step 3: errors first, then the picks (chips report their state).
    await next()
    await expect(progress).toHaveAttribute("aria-valuenow", "3")
    for (const n of ["Любопытство", "Глубина", "Серьёзные отношения", "Уютно", "Сияние", "С юмором", "Качество, не количество"]) {
      const chip = page.getByRole("button", { name: n, exact: true })
      await chip.click()
      await expect(chip).toHaveAttribute("aria-pressed", "true")
    }
    await next()
    await expect(progress).toHaveAttribute("aria-valuenow", "4")

    // Step 4: consent required; the checkbox is a visible 24px box.
    const terms = page.locator("#terms")
    const box = await terms.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24)
    await page.getByRole("button", { name: "Создать профиль" }).last().click()
    await expect(page).toHaveURL(/\/register/)
    await page.locator("main textarea").first().fill("Люблю кофе и долгие прогулки.")
    await terms.click()
    await page.locator("#sensitive-consent").click()
    await page.getByRole("button", { name: "Создать профиль" }).last().click()
    await page.waitForURL(/\/welcome/, { timeout: 30_000 })

    // No photo yet: welcome stays and asks for one (a text-only profile used to skip straight to the feed).
    await expect(page.locator(".lv-onboard #guided-name")).toHaveValue("Аня", { timeout: 15_000 })
    await expect(page).toHaveURL(/\/welcome/)
    await expect(page.locator(".lv-onboard__cta")).toBeDisabled()

    // Skipping lands on the feed gate: the missing photo row opens the editor, the bar shows 2 of 3 done.
    await page.locator(".lv-onboard__skip").click()
    await page.waitForURL(/\/app/, { timeout: 20_000 })
    const photoRow = page.locator(".ttm-gate__step-link")
    await expect(photoRow).toHaveCount(1)
    await expect(photoRow).toHaveAttribute("href", "/profile?edit=1")
    await expect(page.locator(".ttm-gate__bar span.is-done")).toHaveCount(2)
    await expect(page.locator(".ttm-gate__bar span").nth(2)).not.toHaveClass(/is-done/)

    // The city picked from the list shows as a name, not as its internal id ("bar", "kyiv").
    await page.goto("/profile")
    const city = page.locator(".kr-me__sub").first()
    await expect(city).toBeVisible({ timeout: 20_000 })
    await expect(city).not.toHaveText(/^[a-z][a-z0-9-]*$/)

    expect(pageErrors, "no uncaught page errors").toEqual([])
  })

  test("light theme: picked choice and Back stay readable", async ({ page, context }) => {
    await context.addInitScript(() => localStorage.setItem("lv-theme", "light"))
    await page.goto("/register")
    await expect(page.locator("html")).toHaveAttribute("data-lv-theme", "light", { timeout: 20_000 })
    const inputs = page.locator("main input")
    await inputs.nth(0).fill("Аня")
    await inputs.nth(1).fill(`reg-light-${Date.now()}@ttm-test.local`)
    await inputs.nth(2).fill("E2eTest!Pass123")
    await inputs.nth(3).fill("E2eTest!Pass123")
    await page.getByRole("button", { name: "Далее" }).click()
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2")

    const picked = page.getByRole("button", { name: "Женщина" })
    await picked.click()
    expect(await luminance(picked, "color"), "picked choice text in dark ink").toBeLessThan(0.1)
    const back = page.locator(".ttm-reg-actions > button").first()
    await expect(back).toBeVisible()
    expect(await luminance(back, "color"), "Back label in dark ink").toBeLessThan(0.1)
  })
})

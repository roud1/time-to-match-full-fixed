import { test, expect, request as playwrightRequest } from "@playwright/test"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"
import { buildNotificationContent, resolveNotificationLocale } from "@/server/notifications/copy"
import { pageMetadataFor } from "@/server/i18n/page-metadata"
import { localizeIcebreakerText, ICEBREAKER_TRANSLATIONS } from "@/client/lib/icebreakers/translations"
import { getMatchConversationStarters } from "@/client/lib/match-conversation-starters"
import { LOCALES } from "@/client/lib/i18n/config"
import { fetchPendingForDelivery } from "@/server/notifications/repository"
import ru from "@/client/lib/i18n/locales/ru.json"
import uk from "@/client/lib/i18n/locales/uk.json"
import en from "@/client/lib/i18n/locales/en.json"
import de from "@/client/lib/i18n/locales/de.json"
import es from "@/client/lib/i18n/locales/es.json"
import pl from "@/client/lib/i18n/locales/pl.json"
import fr from "@/client/lib/i18n/locales/fr.json"
import it from "@/client/lib/i18n/locales/it.json"
import tr from "@/client/lib/i18n/locales/tr.json"

const MESSAGES = { ru, uk, en, de, es, pl, fr, it, tr } as unknown as Record<string, Record<string, unknown>>

/**
 * Texts that used to reach people only in Russian (or as a sports "match"): tab titles,
 * scheduled reminders, first-message suggestions, the verification gesture.
 */

async function withDb<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL is required")
  const { default: postgres } = await import("postgres")
  const sql = postgres(url, { max: 1 })
  try {
    return await fn(sql)
  } finally {
    await sql.end()
  }
}

test.describe("Localization", () => {
  test("page titles follow the chosen language and name Kairo once", async ({ request }) => {
    const titleOf = async (path: string, locale: string) => {
      const html = await (await request.get(path, { headers: { cookie: `ttm-locale=${locale}` } })).text()
      return {
        title: html.match(/<title>([^<]*)<\/title>/)?.[1],
        description: html.match(/<meta name="description" content="([^"]*)"/)?.[1],
      }
    }
    expect((await titleOf("/login", "de")).title).toBe("Anmelden · Kairo")
    expect((await titleOf("/login", "uk")).title).toBe("Вхід · Kairo")
    expect((await titleOf("/login", "ru")).title).toBe("Вход · Kairo")
    const register = await titleOf("/register", "tr")
    expect(register.title).toBe("Kayıt ol · Kairo")
    expect(register.description).toBe(pageMetadataFor("register", "tr").description)
    // Pages without their own title get the site title in that language.
    expect((await titleOf("/privacy", "es")).title).toBe(pageMetadataFor("site", "es").title)
  })

  test("every page title exists in all 9 languages", () => {
    for (const key of ["site", "login", "register", "forgotPassword", "resetPassword", "welcome", "feed", "profile", "blindDate"] as const) {
      for (const locale of LOCALES) {
        const { title, description } = pageMetadataFor(key, locale)
        expect(title.length, `${key}/${locale}`).toBeGreaterThan(1)
        expect(description.length, `${key}/${locale}`).toBeGreaterThan(5)
        expect(title).not.toMatch(/Kairo$/i) // the layout template adds " · Kairo"
      }
    }
  })

  test("scheduled reminders: 9 languages, saved language wins, name escaped in email", () => {
    expect(resolveNotificationLocale("uk-UA")).toBe("uk")
    expect(resolveNotificationLocale("tr")).toBe("tr")
    const de = buildNotificationContent({
      type: "match_expiring",
      leadHours: 6,
      peerName: "<b>Lea</b>",
      referenceId: null,
      appOrigin: "https://example.test",
      locale: "de",
    })
    expect(de.title).toBe("Das Match mit <b>Lea</b> verglüht")
    expect(de.html).toContain("&lt;b&gt;Lea&lt;/b&gt;")
    expect(de.html).not.toContain("<b>Lea</b>")
    for (const locale of LOCALES) {
      const c = buildNotificationContent({
        type: "profile_expiring",
        leadHours: 3,
        peerName: null,
        referenceId: null,
        appOrigin: "https://example.test",
        locale,
      })
      expect(c.body, locale).toContain("3")
      expect(c.body, locale).not.toContain("{h}")
    }
  })

  test("scheduled reminder is built in the language saved on the phone", async ({ baseURL }) => {
    test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required")
    const request = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } })
    const me = await registerUserViaApi(request, createTestUser("l10n"))
    await markEmailVerified(me.email)
    try {
      const token = `test-token-l10n-${Date.now()}-abcdefghijklmnop`
      expect((await request.post("/api/push/device", { data: { token, platform: "android", locale: "pl-PL" } })).status()).toBe(200)
      await withDb(
        (sql) => sql`
          INSERT INTO notifications (user_id, type, reference_id, lead_hours, scheduled_for)
          VALUES (${me.id}, 'profile_expiring', NULL, 1, now() - interval '1 minute')
        `
      )
      const rows = (await fetchPendingForDelivery(1000)).filter((r) => r.user_id === me.id)
      expect(rows).toHaveLength(1)
      expect(rows[0].locale).toBe("pl")
      const content = buildNotificationContent({
        type: rows[0].type,
        leadHours: rows[0].lead_hours,
        peerName: rows[0].peer_name,
        referenceId: rows[0].reference_id,
        appOrigin: "https://example.test",
        locale: resolveNotificationLocale(rows[0].locale),
      })
      expect(content.title).toBe("Ostatnia godzina twojego profilu")
    } finally {
      await withDb((sql) => sql`DELETE FROM users WHERE id = ${me.id}`)
      await request.dispose()
    }
  })

  test("first-message suggestions are translated", () => {
    const stored = Object.keys(ICEBREAKER_TRANSLATIONS)
    expect(stored.length).toBe(20)
    for (const text of stored) {
      for (const locale of LOCALES) {
        const out = localizeIcebreakerText(text, locale)
        if (locale === "ru") expect(out).toBe(text)
        else expect(out, `${locale}: ${text}`).not.toBe(text)
      }
    }
    // Unknown (e.g. added later by an admin) stays as stored.
    expect(localizeIcebreakerText("Привет!", "en")).toBe("Привет!")

    const de = getMatchConversationStarters("de", undefined, ["travel"])
    expect(de[0]).toBe("Wohin würdest du jetzt sofort fahren, wenn du könntest?")
    expect(de).toHaveLength(3)
    for (const locale of LOCALES) {
      expect(getMatchConversationStarters(locale, undefined, ["music", "pets"]), locale).toHaveLength(3)
    }
  })

  test("no sports 'match' and the verification gesture exists in every language", () => {
    const sports: Record<string, RegExp> = { es: /\bpartido/i, pl: /\bmecz/i, it: /\bpartit[ae]\b/i, tr: /\bmaç/i }
    for (const locale of LOCALES) {
      const messages = MESSAGES[locale]
      for (const gesture of ["peace", "nose_touch", "ok_sign", "thumbs_up", "open_palm"]) {
        expect(messages[`verifyGesture_${gesture}`], `${locale} ${gesture}`).toBeTruthy()
      }
      const re = sports[locale]
      if (re) {
        const bad = Object.entries(messages).filter(([, v]) => typeof v === "string" && re.test(v))
        expect(bad, locale).toEqual([])
      }
    }
  })
})

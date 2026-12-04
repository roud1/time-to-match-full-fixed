/** Server only (imported from app/layout.tsx): bundles every language, never shipped to the browser. */
import { createHash } from "node:crypto"
import { LOCALES, type Locale } from "@/client/lib/i18n/config"
import { mergeLocalePacks, SSR_MESSAGES_KEY, type LocaleMessages } from "@/client/lib/i18n/messages"
import enMessages from "@/client/lib/i18n/locales/en.json"
import ukMessages from "@/client/lib/i18n/locales/uk.json"
import deMessages from "@/client/lib/i18n/locales/de.json"
import esMessages from "@/client/lib/i18n/locales/es.json"
import plMessages from "@/client/lib/i18n/locales/pl.json"
import frMessages from "@/client/lib/i18n/locales/fr.json"
import itMessages from "@/client/lib/i18n/locales/it.json"
import trMessages from "@/client/lib/i18n/locales/tr.json"
import ruMessages from "@/client/lib/i18n/locales/ru.json"

const PACKS: Record<Locale, Partial<LocaleMessages>> = {
  ru: ruMessages as LocaleMessages,
  en: enMessages as Partial<LocaleMessages>,
  uk: ukMessages as Partial<LocaleMessages>,
  de: deMessages as Partial<LocaleMessages>,
  es: esMessages as Partial<LocaleMessages>,
  pl: plMessages as Partial<LocaleMessages>,
  fr: frMessages as Partial<LocaleMessages>,
  it: itMessages as Partial<LocaleMessages>,
  tr: trMessages as Partial<LocaleMessages>,
}

const cache = new Map<Locale, { dict: LocaleMessages; json: string; version: string }>()

function entry(locale: Locale) {
  let e = cache.get(locale)
  if (!e) {
    const dict = mergeLocalePacks(locale, (loc) => PACKS[loc])
    const json = JSON.stringify(dict)
    const version = createHash("sha256").update(json).digest("hex").slice(0, 12)
    e = { dict, json, version }
    cache.set(locale, e)
  }
  return e
}

/** Server: the merged dictionary for the page's language. */
export function getLocaleMessages(locale: Locale): LocaleMessages {
  return entry(locale).dict
}

/**
 * URL of the language file the page loads in <head> (served by app/i18n/[file]/route.ts). The name
 * carries a content hash, so the browser keeps it forever and fetches a new one only after a text
 * changes — instead of the ~160 KB dictionary being inlined into every page's HTML.
 */
export function getLocaleScriptPath(locale: Locale): string {
  return `/i18n/${locale}.${entry(locale).version}.js`
}

/** Body of that file: puts the dictionary where I18nProvider reads it before hydrating. */
export function getLocaleScript(locale: Locale): { body: string; version: string } {
  const { json, version } = entry(locale)
  const literal = JSON.stringify(json).replace(/</g, "\\u003c")
  return { body: `window.__TTM_I18N__=${JSON.stringify({ locale, version })};window.__TTM_I18N__.dict=JSON.parse(${literal});`, version }
}

export function allLocaleScriptFiles(): string[] {
  return LOCALES.map((l) => `${l}.${entry(l).version}.js`)
}

// Client components are server-rendered in this same process but from a separate module graph:
// they read the dictionary through this global instead of a prop (a prop would be serialized
// into the HTML again).
;(globalThis as Record<string, unknown>)[SSR_MESSAGES_KEY] = getLocaleMessages

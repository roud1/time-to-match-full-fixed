import { containsContactDetails } from "@/client/lib/contact-details"
import { LOCALES, type Locale } from "@/client/lib/i18n/config"
import { localizeInterestName } from "@/client/lib/interest-labels"
import { aiBudgetAvailable, getAiProvider, recordAiUsage } from "@/server/ai/provider"
import { getDb } from "@/server/db"
import { log } from "@/server/log"
import type { PickReason } from "@/server/daily-picks/types"

export const DAILY_PICKS_AI_FEATURE = "daily_picks"

const LANGUAGE: Record<Locale, string> = {
  ru: "Russian",
  uk: "Ukrainian",
  en: "English",
  de: "German",
  es: "Spanish",
  pl: "Polish",
  fr: "French",
  it: "Italian",
  tr: "Turkish",
}

const PURPOSE_EN: Record<string, string> = {
  serious: "a serious relationship",
  flirt: "flirting and something light",
  friendship: "friendship",
}

export function readLocale(value: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(value ?? "") ? (value as Locale) : "uk"
}

export type SummaryInput = {
  pickUserId: string
  gender: "male" | "female"
  reasons: PickReason[]
  /** The other person's interests that the viewer does not share (names only). */
  otherInterests: string[]
}

/**
 * The facts sent to the AI: no names, ids, photos, "about me" or any free text a person wrote —
 * only catalogue interests, the dating goal and a rounded distance.
 */
export function factsLine(n: number, input: SummaryInput): string {
  const parts = [`gender=${input.gender}`]
  for (const r of input.reasons) {
    if (r.kind === "interests") parts.push(`shared interests: ${r.names.map((x) => localizeInterestName(x, "en")).join(", ")}`)
    if (r.kind === "purpose") parts.push(`both looking for ${PURPOSE_EN[r.purpose] ?? r.purpose}`)
    if (r.kind === "near") parts.push(`lives about ${r.km} km away`)
  }
  if (input.otherInterests.length > 0) {
    parts.push(`their other interests: ${input.otherInterests.slice(0, 4).map((x) => localizeInterestName(x, "en")).join(", ")}`)
  }
  return `${n}: ${parts.join("; ")}`
}

export const SUMMARY_SYSTEM =
  "You are Kairo's matchmaker in a dating app. For each numbered line of facts about a person " +
  "write ONE warm, natural sentence (at most 90 characters) telling the user why they might click " +
  "with this person. Use only the given facts; never invent anything, never mention names, numbers " +
  "of a score, apps or contacts. Speak to the user informally as \"you\"; refer to the person by " +
  "the given gender. Reply with JSON only: {\"1\": \"…\", \"2\": \"…\"}."

/** Keeps a sentence only if it is short, single-line and free of contact details. */
export function cleanSummary(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.replace(/\s+/g, " ").trim().replace(/^["«„]|["»“]$/g, "")
  if (text.length < 8 || text.length > 160) return null
  if (containsContactDetails(text)) return null
  return text
}

function parseReply(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const running = new Set<string>()

/**
 * Writes the AI sentences for the viewer's picks that have none in this language (one request
 * for all of them). Runs after the response; failures leave the template sentences in place.
 */
export async function writeSummaries(viewerId: string, day: string, locale: Locale, inputs: SummaryInput[]): Promise<void> {
  const key = `${viewerId}:${day}:${locale}`
  if (inputs.length === 0 || running.has(key)) return
  const provider = getAiProvider()
  const db = getDb()
  if (!provider || !db) return
  running.add(key)
  try {
    // Another request may have written them a moment ago: only people still without a sentence.
    const done = await db<{ pick_user_id: string }[]>`
      SELECT pick_user_id FROM daily_picks
      WHERE user_id = ${viewerId} AND pick_day = ${day} AND summary IS NOT NULL AND summary_locale = ${locale}
    `
    const written = new Set(done.map((r) => r.pick_user_id))
    inputs = inputs.filter((input) => !written.has(input.pickUserId))
    if (inputs.length === 0) return
    if (!(await aiBudgetAvailable(viewerId, DAILY_PICKS_AI_FEATURE))) return
    const lines = inputs.map((input, i) => factsLine(i + 1, input))
    const completion = await provider.complete({
      system: SUMMARY_SYSTEM,
      user: `Language: ${LANGUAGE[locale]}.\n${lines.join("\n")}`,
      maxTokens: 900,
      timeoutMs: 25_000,
      temperature: 0.7,
    })
    await recordAiUsage({ userId: viewerId, feature: DAILY_PICKS_AI_FEATURE, completion })
    const reply = parseReply(completion.text)
    if (!reply) return
    for (const [i, input] of inputs.entries()) {
      const sentence = cleanSummary(reply[String(i + 1)])
      if (!sentence) continue
      await db`
        UPDATE daily_picks SET summary = ${sentence}, summary_locale = ${locale}
        WHERE user_id = ${viewerId} AND pick_day = ${day} AND pick_user_id = ${input.pickUserId}
      `
    }
  } catch (err) {
    log.warn("daily_picks_summary_failed", { err: err instanceof Error ? err.message : String(err) })
  } finally {
    running.delete(key)
  }
}

/** True while summaries for this viewer and day are being written. */
export function summariesRunning(viewerId: string, day: string, locale: Locale): boolean {
  return running.has(`${viewerId}:${day}:${locale}`)
}

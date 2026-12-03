/**
 * Fresh questions for the games in a match chat, written by the AI when a game starts, so two
 * people who play again do not get the same questions.
 *
 * - Only the game type, the languages and the questions this couple already saw are sent — no
 *   names, profiles or messages.
 * - The reply is checked strictly (count, lengths, no links / contacts, no repeats); anything off
 *   and the caller falls back to the built-in questions (preferring ones not played yet).
 * - Usage goes through the shared AI provider: daily limits per user and for the app, recorded in
 *   ai_usage without any text.
 */

import { aiBudgetAvailable, extractJsonObject, getAiProvider, recordAiUsage } from "@/server/ai/provider"
import { log } from "@/server/log"
import type { GameKey, RoundDef } from "@/server/blind-date/games/catalog"
import gameTexts from "@/client/lib/blind-date-games-text.json"

export const AI_FEATURE = "match_game_questions"

type Spec = { kind: "choice" | "predict" | "open"; rounds: number; options: number; brief: string; fixedOptions?: "flags" }

/** Games whose questions the AI writes (structured games keep their fixed rounds). */
const SPECS: Partial<Record<GameKey, Spec>> = {
  would_rather: {
    kind: "choice",
    rounds: 5,
    options: 2,
    brief:
      'Playful "would you rather" dilemmas for two people getting to know each other. "q" is a short topic (2-4 words), the two options are short alternatives (1-5 words each).',
  },
  this_or_that: {
    kind: "choice",
    rounds: 5,
    options: 2,
    brief: 'Quick "this or that" preference questions. "q" is a short everyday topic, the two options are 1-3 words each.',
  },
  spark: {
    kind: "choice",
    rounds: 5,
    options: 2,
    brief: 'Lightning "X or Y?" questions answered in 15 seconds. "q" is the question itself ("Sea or mountains?"), options are the two words.',
  },
  flags: {
    kind: "choice",
    rounds: 6,
    options: 2,
    fixedOptions: "flags",
    brief:
      'Situations about how someone behaves while dating, to judge as a red flag or a green flag. "q" is one short situation (max 90 characters), debatable rather than obvious; "o" must be an empty list.',
  },
  how_well: {
    kind: "predict",
    rounds: 4,
    options: 3,
    brief:
      '"How well do you know me" questions: each person answers about themselves and guesses the other. "q" is about personal habits or preferences, with three short, distinct options (1-5 words).',
  },
  mind_reader: {
    kind: "predict",
    rounds: 3,
    options: 3,
    brief: 'Questions about personality and habits with three short options; each person answers and guesses the other.',
  },
  finish_phrase: {
    kind: "open",
    rounds: 3,
    options: 0,
    brief:
      'Beginnings of sentences that each person finishes in their own words ("I fall for someone when they…"). "q" ends with "…"; "o" must be an empty list. Warm, curious, a little flirty at most.',
  },
  without_masks: {
    kind: "open",
    rounds: 2,
    options: 0,
    brief: 'Honest, warm open questions that help two people get to know each other a little deeper. "o" must be an empty list.',
  },
}

export function aiQuestionsSupported(key: GameKey): boolean {
  return key in SPECS
}

const LANG_NAMES: Record<string, string> = {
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

export function normalizeLang(raw: string | null | undefined): string | null {
  const l = (raw ?? "").slice(0, 2).toLowerCase()
  return l in LANG_NAMES ? l : null
}

/** Lower-case letters and digits only — "Coffee or tea?" and "coffee, or tea" count as the same. */
export function questionKey(q: string): string {
  return q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
}

const BANNED = /(https?:\/\/|www\.|@|\+?\d[\d\s-]{6,}\d|telegram|whatsapp|instagram)/i
const Q_MAX = 140
const O_MAX = 48

function flagOptions(lang: string): string[] {
  const texts = gameTexts as unknown as Record<string, { prompts: Record<string, { o: string[] }> }>
  return texts[lang]?.prompts.fl1?.o ?? texts.en.prompts.fl1.o
}

type Raw = { q?: unknown; o?: unknown }

/** Validates the model's reply into rounds; null when anything is wrong. */
export function parseRounds(reply: unknown, spec: Spec, langs: string[], avoid: Set<string>): RoundDef[] | null {
  const rounds = (reply as { rounds?: unknown })?.rounds
  if (!Array.isArray(rounds) || rounds.length < spec.rounds) return null
  const seen = new Set<string>()
  const out: RoundDef[] = []
  for (const raw of rounds.slice(0, spec.rounds) as Raw[]) {
    const text: Record<string, { q: string; o: string[] }> = {}
    for (const lang of langs) {
      const q = (raw.q as Record<string, unknown> | undefined)?.[lang]
      if (typeof q !== "string") return null
      const question = q.replace(/\s+/g, " ").trim()
      if (!question || question.length > Q_MAX || BANNED.test(question)) return null
      let options: string[] = []
      if (spec.fixedOptions === "flags") {
        options = flagOptions(lang)
      } else if (spec.options > 0) {
        if (!Array.isArray(raw.o) || raw.o.length !== spec.options) return null
        for (const opt of raw.o as Record<string, unknown>[]) {
          const v = opt?.[lang]
          if (typeof v !== "string") return null
          const o = v.replace(/\s+/g, " ").trim()
          if (!o || o.length > O_MAX || BANNED.test(o)) return null
          options.push(o)
        }
        if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return null
      }
      const k = questionKey(question)
      if (avoid.has(k) || seen.has(k)) return null
      seen.add(k)
      text[lang] = { q: question, o: options }
    }
    out.push({ kind: spec.kind, prompt: "ai", options: spec.options, text })
  }
  return out
}

function buildPrompt(spec: Spec, langs: string[], avoid: string[]) {
  const langList = langs.map((l) => `"${l}" (${LANG_NAMES[l]})`).join(" and ")
  const optionShape =
    spec.options > 0 && !spec.fixedOptions
      ? `"o": [${Array.from({ length: spec.options }, () => `{${langs.map((l) => `"${l}": "..."`).join(", ")}}`).join(", ")}]`
      : `"o": []`
  const system = [
    "You write questions for a game two adults play in the chat of a dating app (Kairo).",
    "Tone: friendly, playful, respectful; suitable for people who just matched.",
    "Never: sexual or explicit content, politics, religion, money/income, health, body or appearance judgements, anything about children or minors, alcohol or drugs as the point of a question, requests for contact details or meeting addresses.",
    "Every question must be new and clearly different from the others and from the list of questions already used.",
    `Write every text in ${langList}; translations must mean the same.`,
    "Answer with JSON only, no other text.",
  ].join("\n")
  const user = [
    `Game: ${spec.brief}`,
    `Write exactly ${spec.rounds} rounds.`,
    `JSON shape: {"rounds": [{"q": {${langs.map((l) => `"${l}": "..."`).join(", ")}}, ${optionShape}}]}`,
    avoid.length ? `Already used — do not repeat or rephrase these:\n${avoid.map((a) => `- ${a}`).join("\n")}` : "",
    `Random seed: ${Math.random().toString(36).slice(2, 10)}`,
  ]
    .filter(Boolean)
    .join("\n\n")
  return { system, user }
}

/**
 * AI-written rounds for `key`, or null (AI not set up, over the daily limit, slow or invalid
 * reply). `avoidTexts`: questions this couple already played, in any language.
 */
export async function generateAiRounds(input: {
  key: GameKey
  userId: string
  langs: string[]
  avoidTexts: string[]
}): Promise<RoundDef[] | null> {
  const spec = SPECS[input.key]
  if (!spec) return null
  const provider = getAiProvider()
  if (!provider) return null
  const langs = [...new Set(input.langs.map(normalizeLang).filter((l): l is string => Boolean(l)))].slice(0, 2)
  if (langs.length === 0) langs.push("en")
  if (!(await aiBudgetAvailable(input.userId, AI_FEATURE).catch(() => false))) return null

  const avoidList = [...new Set(input.avoidTexts)].slice(-80)
  const avoid = new Set(avoidList.map(questionKey))
  const { system, user } = buildPrompt(spec, langs, avoidList)
  try {
    const completion = await provider.complete({ system, user, maxTokens: 1400, timeoutMs: 15_000 })
    await recordAiUsage({ userId: input.userId, feature: AI_FEATURE, completion })
    const rounds = parseRounds(extractJsonObject(completion.text), spec, langs, avoid)
    if (!rounds) log.warn("match_game_ai_invalid", { game: input.key, provider: completion.provider })
    return rounds
  } catch (err) {
    log.warn("match_game_ai_failed", { game: input.key, err: err instanceof Error ? err.message : String(err) })
    return null
  }
}

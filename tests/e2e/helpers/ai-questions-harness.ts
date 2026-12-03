/**
 * Checks the validation of AI-written game questions (server/match-games/ai-questions.ts
 * `parseRounds`) on hand-made replies and prints the outcome per case as JSON.
 * Started by tests/e2e/match-games.spec.ts through `tsx` (resolves the "@/…" imports).
 */
import { parseRounds, questionKey } from "@/server/match-games/ai-questions"

const choice = { kind: "choice" as const, rounds: 2, options: 2, brief: "" }
const flags = { kind: "choice" as const, rounds: 1, options: 2, brief: "", fixedOptions: "flags" as const }
const round = (q: string, o: string[] = ["A", "B"]) => ({ q: { ru: q, en: `${q} (en)` }, o: o.map((x) => ({ ru: x, en: x })) })
const ok = (v: unknown) => v !== null

const cases = {
  valid: ok(parseRounds({ rounds: [round("Кофе или чай?"), round("Море или горы?")] }, choice, ["ru", "en"], new Set())),
  tooFew: ok(parseRounds({ rounds: [round("Кофе или чай?")] }, choice, ["ru", "en"], new Set())),
  missingLanguage: ok(
    parseRounds({ rounds: [{ q: { ru: "Кофе?" }, o: [{ ru: "A" }, { ru: "B" }] }, round("Море?")] }, choice, ["ru", "en"], new Set())
  ),
  repeatsInside: ok(parseRounds({ rounds: [round("Кофе или чай?"), round("кофе, или чай")] }, choice, ["ru", "en"], new Set())),
  alreadyPlayed: ok(parseRounds({ rounds: [round("Кофе или чай?"), round("Море или горы?")] }, choice, ["ru", "en"], new Set([questionKey("КОФЕ ИЛИ ЧАЙ")]))),
  link: ok(parseRounds({ rounds: [round("Пиши в telegram?"), round("Море?")] }, choice, ["ru", "en"], new Set())),
  wrongOptionCount: ok(parseRounds({ rounds: [round("Кофе?", ["A", "B", "C"]), round("Море?")] }, choice, ["ru", "en"], new Set())),
  sameOptions: ok(parseRounds({ rounds: [round("Кофе?", ["Да", "да"]), round("Море?")] }, choice, ["ru", "en"], new Set())),
  tooLong: ok(parseRounds({ rounds: [round("x".repeat(200)), round("Море?")] }, choice, ["ru", "en"], new Set())),
  notJson: ok(parseRounds(null, choice, ["ru"], new Set())),
  flagOptions: parseRounds({ rounds: [{ q: { ru: "Опаздывает", en: "Late" }, o: [] }] }, flags, ["ru", "en"], new Set())?.[0]?.text,
}
process.stdout.write(JSON.stringify(cases))

/**
 * AI provider abstraction. Features ask for a completion through `getAiProvider()` and never talk
 * to a vendor SDK directly, so the provider can be swapped (OpenRouter today) and tests can run
 * without network access.
 *
 * Every call is recorded in `ai_usage` (tokens, provider, model — never prompt or reply text) and
 * limited per user and globally per day.
 */

import { getDb } from "@/server/db"
import { log } from "@/server/log"
import {
  getActiveOpenRouterModel,
  getOpenRouterClient,
  getOpenRouterModel,
  isOpenRouterConfigured,
  listFreeOpenRouterModels,
  setActiveOpenRouterModel,
} from "@/server/openrouter"

export type AiCompletionRequest = {
  system: string
  user: string
  maxTokens: number
  timeoutMs: number
  /** Earlier turns of a conversation (oldest first), sent between the system prompt and `user`. */
  history?: { role: "user" | "assistant"; content: string }[]
  temperature?: number
}

/** Features that call the provider; each has its own daily limits and usage rows in `ai_usage`. */
export const AI_FEATURES = [
  "blind_date_report",
  "match_game_questions",
  "connection_analysis",
  "pulse_chat",
  "admin_check",
  "daily_picks",
] as const

export type AiCompletion = {
  text: string
  provider: string
  model: string
  inputTokens: number | null
  outputTokens: number | null
}

export interface AiProvider {
  readonly name: string
  complete(req: AiCompletionRequest): Promise<AiCompletion>
}

/** Last provider failure in this server process (shown to admins; no prompt or reply text). */
let lastAiError: { at: string; model: string; status: number | null; message: string } | null = null

export function getLastAiError() {
  return lastAiError
}

/** Short, text-free description of a provider error (HTTP status + the vendor's error message). */
function describeAiError(err: unknown): { status: number | null; message: string } {
  const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : null
  const raw = err instanceof Error ? err.message : String(err)
  // The SDK message starts with the status ("404 This model…"); it is shown separately.
  const message = raw.replace(/^\d{3}\s+/, "").replace(/sk-[\w-]+/g, "[key]").slice(0, 200)
  return { status, message }
}

/** The model itself is unusable right now (gone, turned paid, overloaded): another one may answer. */
function isModelUnavailable(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status
  return status === 404 || status === 429 || status === 503
}

/** At most this many models per request, so a reply never waits on a long chain of fallbacks. */
const MAX_MODEL_ATTEMPTS = 4

class OpenRouterProvider implements AiProvider {
  readonly name = "openrouter"
  async complete(req: AiCompletionRequest): Promise<AiCompletion> {
    const deadline = Date.now() + req.timeoutMs
    const tried: string[] = []
    let candidates = [getActiveOpenRouterModel(), getOpenRouterModel()].filter((m): m is string => Boolean(m))
    let discovered = false
    for (;;) {
      const model = candidates.find((m) => !tried.includes(m))
      if (!model) {
        if (discovered) break
        discovered = true
        candidates = await listFreeOpenRouterModels()
        continue
      }
      tried.push(model)
      try {
        const completion = await this.call({ ...req, timeoutMs: Math.max(1_000, deadline - Date.now()) }, model)
        if (model !== getActiveOpenRouterModel()) {
          log.info("ai_model_selected", { configured: getOpenRouterModel(), model })
        }
        setActiveOpenRouterModel(model === getOpenRouterModel() ? null : model)
        lastAiError = null // the shown error is a current problem, not a past one that a fallback solved
        return completion
      } catch (err) {
        lastAiError = { at: new Date().toISOString(), model, ...describeAiError(err) }
        log.warn("ai_provider_failed", { model, status: lastAiError.status, err: lastAiError.message })
        const canRetry = isModelUnavailable(err) && tried.length < MAX_MODEL_ATTEMPTS && deadline - Date.now() > 2_000
        if (!canRetry) throw err
        if (model === getActiveOpenRouterModel()) setActiveOpenRouterModel(null)
      }
    }
    const err = new Error("No free model answered (OpenRouter lists none, or all are busy)")
    lastAiError = { at: new Date().toISOString(), model: "—", status: null, message: err.message }
    throw err
  }

  private async call(req: AiCompletionRequest, model: string): Promise<AiCompletion> {
    const res = await getOpenRouterClient().chat.completions.create(
      {
        model,
        max_tokens: req.maxTokens,
        temperature: req.temperature ?? 0.6,
        messages: [
          { role: "system", content: req.system },
          ...(req.history ?? []),
          { role: "user", content: req.user },
        ],
      },
      { timeout: req.timeoutMs, maxRetries: 0 }
    )
    return {
      text: res.choices[0]?.message?.content ?? "",
      provider: this.name,
      model,
      inputTokens: res.usage?.prompt_tokens ?? null,
      outputTokens: res.usage?.completion_tokens ?? null,
    }
  }
}

/**
 * Deterministic provider for automated tests (AI_TEST_PROVIDER=1). It never runs on Render and
 * echoes only the number of transcript lines it received, so tests can prove what was sent.
 */
let testQuestionCounter = 0

/** Test provider reply for game questions: numbered, never repeating, in the requested languages. */
function testGameQuestions(req: AiCompletionRequest): string {
  const rounds = Number(/Write exactly (\d+) rounds/.exec(req.user)?.[1] ?? 3)
  const shape = /JSON shape: (.*)/.exec(req.user)?.[1] ?? ""
  const langs = [...(/"q": \{([^}]*)\}/.exec(shape)?.[1] ?? '"en"').matchAll(/"([a-z]{2})"/g)].map((m) => m[1])
  const optionCount = (/"o": \[(.*)\]\}\]\}$/.exec(shape)?.[1].match(/\{/g) ?? []).length
  const all = (f: (l: string) => string) => Object.fromEntries(langs.map((l) => [l, f(l)]))
  return JSON.stringify({
    rounds: Array.from({ length: rounds }, () => {
      const n = ++testQuestionCounter
      return {
        q: all((l) => `[${l}] AI question ${n}`),
        o: Array.from({ length: optionCount }, (_, i) => all((l) => `[${l}] option ${n}.${i + 1}`)),
      }
    }),
  })
}

class TestProvider implements AiProvider {
  readonly name = "test"
  async complete(req: AiCompletionRequest): Promise<AiCompletion> {
    const reply = (text: string) => ({ text, provider: this.name, model: "test", inputTokens: req.user.length, outputTokens: 20 })
    if (req.system.includes("questions for a game two adults play")) {
      return { ...reply(testGameQuestions(req)), outputTokens: 80 }
    }
    if (req.system.includes("relationship analyzer")) {
      const lines = req.user.split("\n").filter((l) => /^(User|Match): /.test(l)).length
      return reply(
        JSON.stringify({
          sync: 61, chemistry: "high", bond: "growing", energy: "growing", emotionalState: "warming",
          connectionState: "growing_connection", personality: "slow_burn",
          insight: `Test insight (${lines} lines).`, atmosphereLevel: 58, memories: [],
        })
      )
    }
    if (req.system.includes("Kairo AI")) return reply(`Test guide reply (${(req.history?.length ?? 0) + 1} turns).`)
    if (req.system.includes("health check")) return reply("OK")
    if (req.system.includes("Kairo's matchmaker")) {
      const numbers = [...req.user.matchAll(/^(\d+): /gm)].map((m) => m[1])
      return reply(JSON.stringify(Object.fromEntries(numbers.map((n) => [n, `Test reason ${n}: you would get along.`]))))
    }
    const lines = req.user.split("\n").filter((l) => /^(Me|Them): /.test(l)).length
    return {
      text: JSON.stringify({
        summary: `Test summary (${lines} lines).`,
        themes: ["travel", "books", "40% compatible"],
        starters: ["What was the best trip you ever took?", "You are clearly a narcissist."],
      }),
      provider: this.name,
      model: "test",
      inputTokens: req.user.length,
      outputTokens: 40,
    }
  }
}

export function isTestAiProviderEnabled(): boolean {
  return process.env.AI_TEST_PROVIDER === "1" && !process.env.RENDER
}

/** The configured provider, or null when AI is not set up (callers fall back to local logic). */
export function getAiProvider(): AiProvider | null {
  if (isTestAiProviderEnabled()) return new TestProvider()
  if (isOpenRouterConfigured()) return new OpenRouterProvider()
  return null
}

function intEnv(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

/** Per-person daily defaults where 5 is too few (the guide chat is a conversation). */
const PER_USER_DEFAULTS: Record<string, number> = { pulse_chat: 20 }

/**
 * Daily limits per feature: per user and for the whole app (cost protection).
 * `AI_DAILY_LIMIT_PER_USER_<FEATURE>` (e.g. `AI_DAILY_LIMIT_PER_USER_PULSE_CHAT`) overrides one feature.
 */
export async function aiBudgetAvailable(userId: string, feature: string): Promise<boolean> {
  const sql = getDb()
  if (!sql) return false
  const perUser = intEnv(
    `AI_DAILY_LIMIT_PER_USER_${feature.toUpperCase()}`,
    intEnv("AI_DAILY_LIMIT_PER_USER", PER_USER_DEFAULTS[feature] ?? 5)
  )
  const global = intEnv("AI_DAILY_LIMIT_GLOBAL", 500)
  const [row] = await sql<{ mine: number; all: number }[]>`
    SELECT
      count(*) FILTER (WHERE user_id = ${userId})::int AS mine,
      count(*)::int AS all
    FROM ai_usage
    WHERE feature = ${feature} AND created_at > now() - interval '24 hours' AND NOT cached
  `
  if (row.all >= global) return false // app-wide cost cap applies to everyone
  if (row.mine < perUser) return true
  const { isAdminUser } = await import("@/server/auth/admin")
  return isAdminUser(userId) // admin accounts: no per-user daily limit
}

export async function recordAiUsage(input: {
  userId: string
  feature: string
  completion: Pick<AiCompletion, "provider" | "model" | "inputTokens" | "outputTokens"> | null
  provider?: string
  cached?: boolean
}): Promise<void> {
  const sql = getDb()
  if (!sql) return
  try {
    await sql`
      INSERT INTO ai_usage (user_id, feature, provider, model, input_tokens, output_tokens, cached)
      VALUES (${input.userId}, ${input.feature}, ${input.completion?.provider ?? input.provider ?? "none"},
        ${input.completion?.model ?? null}, ${input.completion?.inputTokens ?? null},
        ${input.completion?.outputTokens ?? null}, ${input.cached ?? false})
    `
  } catch (err) {
    log.warn("ai_usage_record_failed", { err: err instanceof Error ? err.message : String(err) })
  }
}

/** First JSON object in a model reply (models sometimes wrap it in prose or code fences). */
export function extractJsonObject(text: string): unknown {
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

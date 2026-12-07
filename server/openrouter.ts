import OpenAI from "openai"

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

let client: OpenAI | null = null

export function isOpenRouterConfigured(): boolean {
  const key = process.env.OPENROUTER_API_KEY?.trim()
  return Boolean(key && key.length > 8)
}

export function getOpenRouterClient(): OpenAI {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim()
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not configured")
  }
  if (!client) {
    client = new OpenAI({
      apiKey,
      baseURL: process.env.OPENROUTER_BASE_URL?.trim() || OPENROUTER_BASE_URL,
      defaultHeaders: {
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://timetomatch.app",
        "X-Title": "Kairo",
      },
    })
  }
  return client
}

/**
 * The model set in OPENROUTER_MODEL, or null: then the best free model OpenRouter currently lists
 * is picked automatically (free slugs change too often for a hard-coded default).
 */
export function getOpenRouterModel(): string | null {
  return process.env.OPENROUTER_MODEL?.trim() || null
}

/**
 * Free models come and go on OpenRouter (a ":free" slug can turn paid overnight → 404). When the
 * configured model fails with 404/429, the provider falls back to the free models OpenRouter
 * currently lists (public `GET /models`, no key needed), cached for 6 hours, and remembers the one
 * that answered so later requests start with it. Budget stays at $0: only models whose prompt and
 * completion prices are both 0 are used.
 */
type OpenRouterModelInfo = {
  id: string
  context_length?: number
  pricing?: { prompt?: string; completion?: string }
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
}

const FREE_TTL_MS = 6 * 60 * 60 * 1000
/** Families that follow instructions and return JSON reliably enough; tried first. */
const PREFERRED = /(deepseek|llama-3\.3|llama-4|qwen3|qwen-2\.5-72b|gemma-3-27b|mistral-small|gpt-oss|glm|kimi|nemotron)/i

let freeCache: { at: number; ids: string[] } | null = null
let activeModel: string | null = null

export function rankFreeModels(models: OpenRouterModelInfo[]): string[] {
  const isZero = (p?: string) => p !== undefined && Number(p) === 0
  return models
    .filter((m) => m.id.endsWith(":free") && isZero(m.pricing?.prompt) && isZero(m.pricing?.completion))
    .filter((m) => {
      const out = m.architecture?.output_modalities
      const inp = m.architecture?.input_modalities
      return (!out || out.includes("text")) && (!inp || inp.includes("text"))
    })
    .sort((a, b) => {
      const pa = PREFERRED.test(a.id) ? 1 : 0
      const pb = PREFERRED.test(b.id) ? 1 : 0
      if (pa !== pb) return pb - pa
      return (b.context_length ?? 0) - (a.context_length ?? 0)
    })
    .map((m) => m.id)
}

export async function listFreeOpenRouterModels(): Promise<string[]> {
  if (freeCache && Date.now() - freeCache.at < FREE_TTL_MS) return freeCache.ids
  const base = (process.env.OPENROUTER_BASE_URL?.trim() || OPENROUTER_BASE_URL).replace(/\/$/, "")
  try {
    const res = await fetch(`${base}/models`, { signal: AbortSignal.timeout(8_000), cache: "no-store" })
    if (!res.ok) return freeCache?.ids ?? []
    const body = (await res.json()) as { data?: OpenRouterModelInfo[] }
    freeCache = { at: Date.now(), ids: rankFreeModels(body.data ?? []) }
    return freeCache.ids
  } catch {
    return freeCache?.ids ?? []
  }
}

/** The model that last answered (may differ from the configured one after a fallback). */
export function getActiveOpenRouterModel(): string | null {
  return activeModel ?? getOpenRouterModel()
}

export function setActiveOpenRouterModel(model: string | null): void {
  activeModel = model
}

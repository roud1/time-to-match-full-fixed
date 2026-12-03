import { authFetch } from "@/client/lib/auth/fetch"
import type { GameKey } from "@/server/blind-date/games/catalog"
import type { Answer } from "@/server/blind-date/games/engine"
import type { MatchGamesSnapshot } from "@/server/match-games/service"

export type { MatchGamesSnapshot }

type Result = { ok: true; data: MatchGamesSnapshot } | { ok: false; status: number; error: string }

async function call(url: string, body?: unknown): Promise<Result> {
  try {
    const res = await authFetch(url, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = (await res.json().catch(() => ({}))) as MatchGamesSnapshot & { error?: string }
    if (!res.ok) return { ok: false, status: res.status, error: data.error ?? "error" }
    return { ok: true, data }
  } catch {
    return { ok: false, status: 0, error: "network" }
  }
}

const base = (matchId: string) => `/api/matches/${encodeURIComponent(matchId)}/games`

/** Games for two in a match chat (api/handlers/matches/[id]/games). */
export const matchGamesApi = {
  get: (matchId: string) => call(base(matchId)),
  start: (matchId: string, game: GameKey, category?: string, locale?: string) =>
    call(base(matchId), { game, category, locale }),
  answer: (matchId: string, sessionId: string, round: number, answer: Answer) =>
    call(`${base(matchId)}/answer`, { sessionId, round, answer }),
  skip: (matchId: string, sessionId: string, round: number) => call(`${base(matchId)}/skip`, { sessionId, round }),
  end: (matchId: string, sessionId: string) => call(`${base(matchId)}/end`, { sessionId }),
}

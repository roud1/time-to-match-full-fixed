/**
 * Games for two in a regular match chat — the Blind Date games (same catalog and engine:
 * server/blind-date/games/*), stored per match in `match_game_sessions` (migration 034).
 *
 * Rules:
 *  - only the two people of the match, and only while the match is alive (not expired);
 *  - one active game per match (unique index), started by either person;
 *  - every change runs in a transaction with the session row locked;
 *  - a person's answer is hidden from the other until the round is complete (engine `viewFor`).
 */

import { getDb } from "@/server/db"
import { trackServerEvent } from "@/server/analytics/track"
import { isPremium } from "@/server/monetization/subscription.service"
import { GAMES, isCompatCategory, type CompatCategory, type GameKey, type RoundDef } from "@/server/blind-date/games/catalog"
import { aiQuestionsSupported, generateAiRounds } from "@/server/match-games/ai-questions"
import gameTexts from "@/client/lib/blind-date-games-text.json"
import {
  applyAnswer,
  isFinished,
  newGameState,
  skipRound,
  summarize,
  tick,
  viewFor,
  type Answer,
  type EngineError,
  type GameResult,
  type GameState,
  type GameView,
  type Side,
} from "@/server/blind-date/games/engine"

type Sql = NonNullable<ReturnType<typeof getDb>>

type MatchRow = { id: string; user1_id: string; user2_id: string; status: string; expires_at: Date }

type SessionRow = {
  id: string
  match_id: string
  game_key: GameKey
  status: "active" | "completed" | "abandoned"
  started_by: string | null
  state: GameState
  result: GameResult | null
  updated_at: Date
}

export type MatchGameError = EngineError | "not_found" | "match_expired" | "game_active" | "premium_required"

export type MatchGamesSnapshot = {
  /** The active game, or the most recent finished one. */
  game: GameView | null
  /** Who started the shown game: me / peer (null when unknown). */
  startedBy: "me" | "peer" | null
  played: { key: GameKey; category: string | null; result: GameResult | null }[]
  /** Changes whenever a game changes — lets the client skip re-rendering. */
  version: string
  /** False once the match expired: games can be looked at, not played. */
  canPlay: boolean
}

const COLUMNS = "id, match_id, game_key, status, started_by, state, result, updated_at"

function db(): Sql {
  const sql = getDb()
  if (!sql) throw new Error("database_unavailable")
  return sql
}

/** The match if `userId` is one of its two people. */
async function loadMatch(matchId: string, userId: string): Promise<MatchRow | null> {
  const [row] = await db()<MatchRow[]>`
    SELECT id, user1_id, user2_id, status, expires_at FROM matches
    WHERE id = ${matchId} AND (user1_id = ${userId} OR user2_id = ${userId})
  `
  return row ?? null
}

const sideOf = (m: MatchRow, userId: string): Side => (m.user1_id === userId ? "a" : "b")
const isAlive = (m: MatchRow) => m.status !== "expired" && new Date(m.expires_at).getTime() > Date.now()

function finalize(state: GameState): { status: SessionRow["status"]; result: GameResult | null } {
  if (!isFinished(state)) return { status: "active", result: null }
  const result = summarize(state)
  return { status: result.answered > 0 ? "completed" : "abandoned", result }
}

async function saveState(tx: Sql, row: SessionRow, state: GameState): Promise<SessionRow> {
  const { status, result } = finalize(state)
  const [saved] = await tx<SessionRow[]>`
    UPDATE match_game_sessions
    SET state = ${tx.json(state as never)}, status = ${status}, result = ${result ? tx.json(result as never) : null},
        completed_at = ${status === "active" ? null : new Date()}, updated_at = now()
    WHERE id = ${row.id}
    RETURNING ${tx.unsafe(COLUMNS)}
  `
  return saved
}

/** Questions this couple already played: catalog prompt ids and every written question text. */
async function playedQuestions(matchId: string): Promise<{ ids: Set<string>; texts: string[] }> {
  const rows = await db()<{ state: GameState }[]>`
    SELECT state FROM match_game_sessions WHERE match_id = ${matchId} ORDER BY created_at DESC LIMIT 40
  `
  const texts = gameTexts as unknown as Record<string, { prompts: Record<string, { q: string }> }>
  const ids = new Set<string>()
  const written: string[] = []
  for (const { state } of rows) {
    for (const r of (state.rounds ?? []) as RoundDef[]) {
      if (r.text) {
        for (const t of Object.values(r.text)) written.push(t.q)
      } else if (r.prompt && r.prompt !== "tt") {
        ids.add(r.prompt)
        const q = texts.en?.prompts[r.prompt]?.q
        if (q) written.push(q)
      }
    }
  }
  return { ids, texts: written.reverse() }
}

/** Languages to write AI questions in: the starter's app language and the other person's. */
async function playerLangs(starterLocale: string | undefined, peerId: string): Promise<string[]> {
  const [peer] = await db()<{ lang: string | null }[]>`
    SELECT COALESCE(
      u.profile->>'pushLocale',
      (SELECT locale FROM push_devices d WHERE d.user_id = u.id ORDER BY last_seen_at DESC LIMIT 1)
    ) AS lang
    FROM users u WHERE u.id = ${peerId}
  `
  return [starterLocale ?? "", peer?.lang ?? ""].filter(Boolean)
}

export async function startMatchGame(
  matchId: string,
  userId: string,
  key: GameKey,
  category?: string,
  locale?: string
): Promise<{ ok: true } | { ok: false; code: MatchGameError }> {
  const match = await loadMatch(matchId, userId)
  if (!match) return { ok: false, code: "not_found" }
  if (!isAlive(match)) return { ok: false, code: "match_expired" }
  const def = GAMES[key]
  if (def.premium && !(await isPremium(userId).catch(() => false))) return { ok: false, code: "premium_required" }
  // Checked before asking the AI, so a second "start" does not cost a generation.
  const [busy] = await db()`SELECT 1 FROM match_game_sessions WHERE match_id = ${matchId} AND status = 'active'`
  if (busy) return { ok: false, code: "game_active" }

  const peerId = match.user1_id === userId ? match.user2_id : match.user1_id
  const played = await playedQuestions(matchId)
  let rounds: RoundDef[] | null = null
  if (aiQuestionsSupported(key)) {
    rounds = await generateAiRounds({
      key,
      userId,
      langs: await playerLangs(locale, peerId),
      avoidTexts: played.texts,
    })
  }
  const source = rounds ? "ai" : "catalog"
  const cat: CompatCategory | undefined = key === "compat" ? (isCompatCategory(category) ? category : "values") : undefined
  const state: GameState = {
    ...newGameState(rounds ?? def.build({ category: cat, random: Math.random, exclude: played.ids }), new Date(), {
      roundSeconds: def.roundSeconds,
      category: cat,
    }),
    source,
  }
  try {
    await db()`
      INSERT INTO match_game_sessions (match_id, game_key, started_by, state)
      VALUES (${matchId}, ${key}, ${userId}, ${db().json(state as never)})
    `
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return { ok: false, code: "game_active" }
    throw err
  }
  void trackServerEvent("match_game_started", { userId, properties: { matchId, game: key, source } })
  void import("@/server/push/notify")
    .then(({ pushGameInvite }) => pushGameInvite({ recipientId: peerId, senderId: userId, matchId }))
    .catch(() => null)
  return { ok: true }
}

async function mutate(
  matchId: string,
  userId: string,
  sessionId: string,
  fn: (state: GameState, side: Side, now: Date) => { ok: true; state: GameState } | { ok: false; code: EngineError }
): Promise<{ ok: true } | { ok: false; code: MatchGameError }> {
  const match = await loadMatch(matchId, userId)
  if (!match) return { ok: false, code: "not_found" }
  if (!isAlive(match)) return { ok: false, code: "match_expired" }
  const side = sideOf(match, userId)
  const outcome = await db().begin(async (tx) => {
    const [row] = await tx<SessionRow[]>`
      SELECT ${tx.unsafe(COLUMNS)} FROM match_game_sessions
      WHERE id = ${sessionId} AND match_id = ${matchId} AND status = 'active'
      FOR UPDATE
    `
    if (!row) return { ok: false as const, code: "not_found" as const }
    const now = new Date()
    const r = fn(tick(row.state, now), side, now)
    if (!r.ok) return r
    const saved = await saveState(tx as unknown as Sql, row, r.state)
    return { ok: true as const, saved }
  })
  if (!outcome.ok) return outcome
  if (outcome.saved.status !== "active") {
    void trackServerEvent("match_game_finished", {
      userId,
      properties: { matchId, game: outcome.saved.game_key, status: outcome.saved.status, ...(outcome.saved.result ?? {}) },
    })
  }
  return { ok: true }
}

export function answerMatchGame(matchId: string, userId: string, sessionId: string, round: number, answer: Answer) {
  return mutate(matchId, userId, sessionId, (state, side, now) => applyAnswer(state, side, round, answer, now))
}

export function skipMatchGameRound(matchId: string, userId: string, sessionId: string, round: number) {
  return mutate(matchId, userId, sessionId, (state, _side, now) => skipRound(state, round, now))
}

/** Either person ends the game; it still counts when at least one round was played by both. */
export async function endMatchGame(
  matchId: string,
  userId: string,
  sessionId: string
): Promise<{ ok: true } | { ok: false; code: MatchGameError }> {
  const match = await loadMatch(matchId, userId)
  if (!match) return { ok: false, code: "not_found" }
  const done = await db().begin(async (tx) => {
    const [row] = await tx<SessionRow[]>`
      SELECT ${tx.unsafe(COLUMNS)} FROM match_game_sessions
      WHERE id = ${sessionId} AND match_id = ${matchId} AND status = 'active' FOR UPDATE
    `
    if (!row) return false
    const result = summarize(row.state)
    await tx`
      UPDATE match_game_sessions
      SET status = ${result.answered > 0 ? "completed" : "abandoned"}, result = ${tx.json(result as never)},
          completed_at = now(), updated_at = now()
      WHERE id = ${row.id}
    `
    return true
  })
  return done ? { ok: true } : { ok: false, code: "not_found" }
}

/** Timed games (Spark): a round that ran out is skipped even when nobody acts. */
async function tickActive(matchId: string): Promise<void> {
  const sql = db()
  const [active] = await sql<SessionRow[]>`
    SELECT ${sql.unsafe(COLUMNS)} FROM match_game_sessions WHERE match_id = ${matchId} AND status = 'active'
  `
  if (!active || tick(active.state, new Date()) === active.state) return
  await sql.begin(async (tx) => {
    const [row] = await tx<SessionRow[]>`
      SELECT ${tx.unsafe(COLUMNS)} FROM match_game_sessions WHERE id = ${active.id} AND status = 'active' FOR UPDATE
    `
    if (!row) return
    const next = tick(row.state, new Date())
    if (next !== row.state) await saveState(tx as unknown as Sql, row, next)
  })
}

/** What `userId` sees of the games in this match, or null when it is not their match. */
export async function matchGamesSnapshot(matchId: string, userId: string): Promise<MatchGamesSnapshot | null> {
  const match = await loadMatch(matchId, userId)
  if (!match) return null
  const alive = isAlive(match)
  if (alive) await tickActive(matchId)
  const me = sideOf(match, userId)
  const sql = db()
  let rows = await sql<SessionRow[]>`
    SELECT ${sql.unsafe(COLUMNS)} FROM match_game_sessions
    WHERE match_id = ${matchId} ORDER BY created_at DESC LIMIT 20
  `
  // An unfinished game of an expired match is over: close it so it is not shown as playable.
  if (!alive && rows[0]?.status === "active") {
    const result = summarize(rows[0].state)
    await sql`
      UPDATE match_game_sessions
      SET status = ${result.answered > 0 ? "completed" : "abandoned"}, result = ${sql.json(result as never)},
          completed_at = now(), updated_at = now()
      WHERE id = ${rows[0].id} AND status = 'active'
    `
    rows = await sql<SessionRow[]>`
      SELECT ${sql.unsafe(COLUMNS)} FROM match_game_sessions
      WHERE match_id = ${matchId} ORDER BY created_at DESC LIMIT 20
    `
  }
  const latest = rows[0] ?? null
  return {
    game: latest
      ? viewFor({ id: latest.id, key: latest.game_key, status: latest.status, state: latest.state, result: latest.result }, me)
      : null,
    startedBy: latest?.started_by ? (latest.started_by === userId ? "me" : "peer") : null,
    played: rows
      .filter((r) => r.status === "completed")
      .map((r) => ({ key: r.game_key, category: r.state.category ?? null, result: r.result })),
    version: latest ? `${latest.id}:${new Date(latest.updated_at).getTime()}:${rows.length}` : "none",
    canPlay: alive,
  }
}

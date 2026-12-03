"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import "./app-chats.css"
import "@/client/components/blind-date/blind-date.css"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Dices, X } from "lucide-react"
import { useI18n, type TranslationKey } from "@/client/lib/i18n"
import { useMatchForProfile } from "@/client/hooks/use-matches"
import { gameText } from "@/client/lib/blind-date-games-text"
import { PairGames, type PairGamesActions } from "@/client/components/games/pair-games"
import { CHAT_GAME_KEYS } from "@/server/blind-date/games/catalog"
import { matchGamesApi, type MatchGamesSnapshot } from "@/client/lib/match-games-client"

/**
 * Games for two in a match chat. Above the composer: "Play together", or the state of the game
 * in progress (your turn / waiting / the other person invites you). Tapping opens a sheet with
 * the same games as Blind Date. Polls the server while the chat is open (faster during a game).
 */
export function ChatGames({ profileId, peerName }: { profileId: number; peerName: string }) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const match = useMatchForProfile(profileId)
  const matchId = match?.id ?? null
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const key = ["match-games", matchId] as const

  const { data } = useQuery({
    queryKey: key,
    enabled: Boolean(matchId),
    queryFn: async () => {
      const res = await matchGamesApi.get(matchId!)
      if (!res.ok) throw new Error(res.error)
      return res.data
    },
    refetchInterval: (q) => {
      const snap = q.state.data as MatchGamesSnapshot | undefined
      return open || snap?.game?.status === "active" ? 3_000 : 15_000
    },
    refetchIntervalInBackground: false,
    staleTime: 2_000,
  })

  // Timer of timed rounds (Spark).
  const timed = Boolean(data?.game?.status === "active" && data.game.roundEndsAt)
  useEffect(() => {
    if (!timed || !open) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [timed, open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  if (!matchId || !data) return null
  const game = data.game
  const active = game?.status === "active" ? game : null
  if (!data.canPlay && !active) return null

  const name = (peerName || "").split(/\s+/)[0] || peerName
  const fill = (s: string) => s.replace("{name}", name)
  const errorText = (code: string) =>
    t(`mgErr_${code}` as TranslationKey) || t(`bdErr_${code}` as TranslationKey) || t("bdErr_generic")

  const apply = async (call: Promise<{ ok: true; data: MatchGamesSnapshot } | { ok: false; error: string }>) => {
    const res = await call
    if (!res.ok) {
      // Someone else changed the game meanwhile: show the current state.
      void qc.invalidateQueries({ queryKey: key })
      return res.error
    }
    setError(null)
    qc.setQueryData(key, res.data)
    return null
  }
  const actions: PairGamesActions = {
    start: (k, category) => apply(matchGamesApi.start(matchId, k, category, locale)),
    answer: (sessionId, round, answer) => apply(matchGamesApi.answer(matchId, sessionId, round, answer)),
    skip: (sessionId, round) => apply(matchGamesApi.skip(matchId, sessionId, round)),
    end: (sessionId) => apply(matchGamesApi.end(matchId, sessionId)),
  }

  // What the bar above the composer says.
  let status: string | null = null
  let tone: "turn" | "wait" | "invite" | null = null
  if (active?.round) {
    const r = active.round
    const myTurn =
      r.kind === "two_truths"
        ? r.author === "me"
          ? !r.mine
          : Boolean(r.statements) && !r.mine
        : !r.mine
    if (myTurn && data.startedBy === "peer" && active.current === 0 && !r.peerAnswered) {
      status = fill(t("mgInvite"))
      tone = "invite"
    } else if (myTurn) {
      status = t("mgYourTurn")
      tone = "turn"
    } else {
      status = fill(t("mgWaiting"))
      tone = "wait"
    }
  }

  const title = active ? gameText(locale).games[active.key].title : null

  return (
    <>
      <div className={`kr-chat-games${tone ? ` kr-chat-games--${tone}` : ""}`} data-testid="chat-games">
        <button
          type="button"
          className="kr-chat-games__btn"
          onClick={() => {
            setError(null)
            setOpen(true)
          }}
          aria-haspopup="dialog"
        >
          <span className="kr-chat-games__icon" aria-hidden>
            <Dices />
          </span>
          {active ? (
            <span className="kr-chat-games__text">
              <span className="kr-chat-games__title">
                {title} · {Math.min(active.current + 1, active.total)}/{active.total}
              </span>
              <span className="kr-chat-games__status">{status}</span>
            </span>
          ) : (
            <span className="kr-chat-games__text">
              <span className="kr-chat-games__title">{t("mgPlayTogether")}</span>
            </span>
          )}
          {active && <span className="kr-chat-games__cta">{t("mgOpen")}</span>}
        </button>
      </div>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="kr-games-sheet" role="dialog" aria-modal="true" aria-label={t("mgSheetTitle")} onClick={() => setOpen(false)}>
            <div className="kr-games-sheet__panel" onClick={(e) => e.stopPropagation()} data-testid="chat-games-sheet">
              <div className="kr-games-sheet__head">
                <span className="kr-games-sheet__title">{t("mgSheetTitle")}</span>
                <button type="button" className="kr-games-sheet__close" onClick={() => setOpen(false)} aria-label={t("mgClose")}>
                  <X aria-hidden />
                </button>
              </div>
              {error && (
                <p className="kr-games-sheet__error" role="alert">
                  {error}
                </p>
              )}
              <div className="kr-games-sheet__body">
                <PairGames
                  game={data.canPlay ? game : active}
                  gamesPlayed={data.played}
                  peerName={name}
                  now={now}
                  actions={actions}
                  onError={(code) => setError(errorText(code))}
                  intro={t("mgIntro")}
                  keys={CHAT_GAME_KEYS}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

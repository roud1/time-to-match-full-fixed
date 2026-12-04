"use client"

import { useEffect, useState } from "react"
import { Brain, Check, ChevronRight, Dices, Drama, Eye, Flag, Flame, HeartHandshake, PenLine, Scale, SkipForward, Sparkles, Split, Wine, X } from "lucide-react"
import { useI18n, type TranslationKey } from "@/client/lib/i18n"
import { gameText, roundText } from "@/client/lib/blind-date-games-text"
import type { GameAnswer, GameResult, GameView } from "@/client/lib/blind-date-client"
import { BLIND_GAME_KEYS, COMPAT_CATEGORY_KEYS, type GameKey } from "@/server/blind-date/games/catalog"

/**
 * Games for two (This or That, Mind Reader, Two Truths and a Lie, …): picker, rounds, results.
 * Shared by Blind Date and the regular match chat; the host passes the current game and the
 * actions (each resolves to null on success or an error code, after the host refreshed its data).
 */
export type PairGamesActions = {
  start: (key: GameKey, category?: string) => Promise<string | null>
  answer: (sessionId: string, round: number, answer: GameAnswer) => Promise<string | null>
  skip: (sessionId: string, round: number) => Promise<string | null>
  end: (sessionId: string) => Promise<string | null>
}

export type PairGamesProps = {
  game: GameView | null
  gamesPlayed: { key: GameKey; category: string | null; result: GameResult | null }[]
  peerName: string
  now: number
  actions: PairGamesActions
  onError: (code: string) => void
  /** Text above the list of games (default: the Blind Date intro). */
  intro?: string
  /** Games offered in the picker (default: the Blind Date games). */
  keys?: readonly GameKey[]
}

type RoundView = NonNullable<GameView["round"]>

const ICONS: Record<GameKey, typeof Brain> = {
  this_or_that: Scale,
  mind_reader: Brain,
  two_truths: Drama,
  without_masks: HeartHandshake,
  perfect_date: Wine,
  spark: Flame,
  compat: Dices,
  finish_phrase: PenLine,
  would_rather: Split,
  how_well: Eye,
  flags: Flag,
}

function fill(text: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)), text)
}

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(pattern)
  } catch {
    /* not supported */
  }
}

export function PairGames(props: PairGamesProps) {
  const { game } = props
  const [dismissedId, setDismissedId] = useState<string | null>(null)

  if (game && game.status === "active") return <GamePlay {...props} game={game} />
  if (game && game.status !== "active" && dismissedId !== game.id) {
    return <GameSummary peerName={props.peerName} game={game} onClose={() => setDismissedId(game.id)} />
  }
  return <GamePicker gamesPlayed={props.gamesPlayed} actions={props.actions} onError={props.onError} intro={props.intro} keys={props.keys ?? BLIND_GAME_KEYS} />
}

// ───────────────────────── picker ─────────────────────────

function GamePicker({
  gamesPlayed,
  actions,
  onError,
  intro,
  keys,
}: {
  gamesPlayed: PairGamesProps["gamesPlayed"]
  actions: PairGamesActions
  onError: (c: string) => void
  intro?: string
  keys: readonly GameKey[]
}) {
  const { t, locale } = useI18n()
  const text = gameText(locale)
  const [openCompat, setOpenCompat] = useState(false)
  const [busy, setBusy] = useState(false)
  const played = new Set(gamesPlayed.map((g) => (g.key === "compat" ? `compat:${g.category}` : g.key)))

  const start = async (key: GameKey, category?: string) => {
    if (busy) return
    setBusy(true)
    const err = await actions.start(key, category)
    setBusy(false)
    if (err) onError(err)
  }

  return (
    <div className="bd-games">
      <p className="bd-games__intro">{intro ?? t("bdGamesIntro")}</p>
      {busy && (
        <p className="bd-games__intro bd-games__preparing" role="status">
          <Sparkles aria-hidden /> {t("gamesPreparing")}
        </p>
      )}
      <ul className="bd-games__list">
        {keys.map((key) => {
          const Icon = ICONS[key]
          const isCompat = key === "compat"
          return (
            <li key={key}>
              <button
                type="button"
                className="bd-gitem"
                disabled={busy}
                aria-expanded={isCompat ? openCompat : undefined}
                onClick={() => (isCompat ? setOpenCompat((v) => !v) : void start(key))}
              >
                <span className="bd-gitem__icon" aria-hidden>
                  <Icon />
                </span>
                <span className="bd-gitem__text">
                  <span className="bd-gitem__title">
                    {text.games[key].title}
                    {played.has(key) && <Check className="bd-gitem__done" aria-label={t("bdGamePlayed")} />}
                  </span>
                  <span className="bd-gitem__desc">{text.games[key].desc}</span>
                </span>
                <ChevronRight className="bd-gitem__chev" aria-hidden />
              </button>
              {isCompat && openCompat && (
                <div className="bd-compat-cats">
                  {COMPAT_CATEGORY_KEYS.map((c) => (
                    <button key={c} type="button" className="bd-chip bd-chip--btn" disabled={busy} onClick={() => void start("compat", c)}>
                      {text.categories[c]}
                      {played.has(`compat:${c}`) && <Check aria-hidden />}
                    </button>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ───────────────────────── playing ─────────────────────────

function GamePlay({ game, now, peerName, actions, onError }: PairGamesProps & { game: GameView }) {
  const { t, locale } = useI18n()
  const title = gameText(locale).games[game.key].title
  const round = game.round
  const last = game.history[game.history.length - 1] ?? null
  const [busy, setBusy] = useState(false)

  // A small buzz when a round is revealed as a match.
  useEffect(() => {
    if (last?.matched) vibrate(25)
  }, [last?.index, last?.matched])

  const send = async (answer: GameAnswer) => {
    if (!round || busy) return
    setBusy(true)
    const err = await actions.answer(game.id, round.index, answer)
    setBusy(false)
    if (err) onError(err)
  }
  const skip = async () => {
    if (!round || busy) return
    setBusy(true)
    const err = await actions.skip(game.id, round.index)
    setBusy(false)
    if (err) onError(err)
  }
  const end = async () => {
    const err = await actions.end(game.id)
    if (err) onError(err)
  }

  const timeLeft = game.roundEndsAt ? Math.max(0, Date.parse(game.roundEndsAt) - now) : null

  return (
    <div className="bd-games bd-play">
      <div className="bd-play__head">
        <span className="bd-play__title">
          {title}
          {game.source === "ai" && (
            <span className="bd-play__ai" title={t("gamesAiBadge")}>
              <Sparkles aria-hidden /> {t("gamesAiShort")}
            </span>
          )}
        </span>
        <span className="bd-play__step">
          {Math.min(game.current + 1, game.total)} / {game.total}
        </span>
        <button type="button" className="bd-play__end" onClick={() => void end()}>
          <X aria-hidden />
          {t("bdGameEnd")}
        </button>
      </div>
      {timeLeft !== null && (
        <div className="bd-play__timer" aria-hidden>
          <span style={{ width: `${(timeLeft / 15000) * 100}%` }} />
        </div>
      )}

      {last && <LastRound game={game} round={last} peerName={peerName} />}

      {round && (
        <div className="bd-round">
          <RoundBody round={round} peerName={peerName} busy={busy} onAnswer={(a) => void send(a)} />
          {(round.kind === "two_truths" || !round.mine) && (
            <button type="button" className="bd-round__skip" onClick={() => void skip()} disabled={busy}>
              <SkipForward aria-hidden />
              {t("bdGameSkip")}
            </button>
          )}
        </div>
      )}
      {round === null && <p className="bd-round__wait">{t("bdGameFinishing")}</p>}
    </div>
  )
}

function OptionButtons({
  prompt,
  count,
  selected,
  disabled,
  onPick,
}: {
  prompt: { q: string; o: string[] }
  count: number
  selected?: number
  disabled: boolean
  onPick: (i: number) => void
}) {
  const p = prompt
  return (
    <div className={`bd-options bd-options--${count === 2 ? "two" : "list"}`}>
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          className={`bd-option${selected === i ? " is-picked" : ""}`}
          disabled={disabled}
          aria-pressed={selected === i}
          onClick={() => onPick(i)}
        >
          {p.o[i] ?? `#${i + 1}`}
        </button>
      ))}
    </div>
  )
}

function RoundBody({
  round,
  peerName,
  busy,
  onAnswer,
}: {
  round: RoundView
  peerName: string
  busy: boolean
  onAnswer: (a: GameAnswer) => void
}) {
  const { t, locale } = useI18n()
  const p = roundText(locale, round)
  const [self, setSelf] = useState<number | null>(null)
  const [text, setText] = useState("")
  const [statements, setStatements] = useState(["", "", ""])
  const [lie, setLie] = useState<number | null>(null)

  useEffect(() => {
    setSelf(null)
    setText("")
    setStatements(["", "", ""])
    setLie(null)
  }, [round.index])

  const waiting = <p className="bd-round__wait">{fill(t("bdGameWaiting"), { name: peerName })}</p>

  if (round.kind === "choice") {
    return (
      <>
        <p className="bd-round__q">{p.q}</p>
        <OptionButtons prompt={p} count={round.options} selected={round.mine?.choice} disabled={busy || Boolean(round.mine)} onPick={(i) => onAnswer({ choice: i })} />
        {round.mine && waiting}
      </>
    )
  }

  if (round.kind === "predict") {
    if (round.mine) {
      return (
        <>
          <p className="bd-round__q">{p.q}</p>
          {waiting}
        </>
      )
    }
    return (
      <>
        <p className="bd-round__q">{p.q}</p>
        <p className="bd-round__label">{self === null ? t("bdGameAboutYou") : fill(t("bdGameGuessPeer"), { name: peerName })}</p>
        {self === null ? (
          <OptionButtons prompt={p} count={round.options} disabled={busy} onPick={(i) => setSelf(i)} />
        ) : (
          <OptionButtons prompt={p} count={round.options} disabled={busy} onPick={(i) => onAnswer({ choice: self, guess: i })} />
        )}
      </>
    )
  }

  if (round.kind === "open") {
    return (
      <>
        <p className="bd-round__q">{p.q}</p>
        {round.mine ? (
          <>
            <p className="bd-round__mine">“{round.mine.text}”</p>
            {waiting}
          </>
        ) : (
          <form
            className="bd-round__form"
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) onAnswer({ text })
            }}
          >
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3} placeholder={t("bdGameYourAnswer")} aria-label={t("bdGameYourAnswer")} />
            <p className="bd-round__hint">{t("bdGameHiddenUntilBoth")}</p>
            <button type="submit" className="bd-btn bd-btn--primary" disabled={busy || !text.trim()}>
              {t("bdSend")}
            </button>
          </form>
        )}
      </>
    )
  }

  // two_truths
  if (round.author === "me") {
    if (round.mine) return <p className="bd-round__wait">{fill(t("bdGameTTWaitGuess"), { name: peerName })}</p>
    const ready = statements.every((s) => s.trim()) && lie !== null
    return (
      <form
        className="bd-round__form"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onAnswer({ statements, lie: lie! })
        }}
      >
        <p className="bd-round__q">{t("bdGameTTWrite")}</p>
        {statements.map((s, i) => (
          <div key={i} className="bd-tt-row">
            <input
              value={s}
              maxLength={160}
              onChange={(e) => setStatements((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
              placeholder={fill(t("bdGameTTFact"), { n: i + 1 })}
              aria-label={fill(t("bdGameTTFact"), { n: i + 1 })}
            />
            <label className={`bd-tt-lie${lie === i ? " is-on" : ""}`}>
              <input type="radio" name="bd-lie" checked={lie === i} onChange={() => setLie(i)} />
              {t("bdGameTTLie")}
            </label>
          </div>
        ))}
        <button type="submit" className="bd-btn bd-btn--primary" disabled={busy || !ready}>
          {t("bdSend")}
        </button>
      </form>
    )
  }
  if (!round.statements) return <p className="bd-round__wait">{fill(t("bdGameTTPeerWriting"), { name: peerName })}</p>
  if (round.mine) return waiting
  return (
    <>
      <p className="bd-round__q">{fill(t("bdGameTTGuess"), { name: peerName })}</p>
      <div className="bd-options bd-options--list">
        {round.statements.map((s, i) => (
          <button key={i} type="button" className="bd-option" disabled={busy} onClick={() => onAnswer({ guess: i })}>
            {s}
          </button>
        ))}
      </div>
    </>
  )
}

/** The result of a completed round (the one just played, or every round in the summary). */
function LastRound({
  game,
  round,
  peerName,
  withQuestion = false,
}: {
  game: GameView
  round: GameView["history"][number]
  peerName: string
  /** Also show the question (summary list); "open" rounds always show it. */
  withQuestion?: boolean
}) {
  const { t, locale } = useI18n()
  const p = roundText(locale, round)
  const question = withQuestion && round.kind !== "open" && round.kind !== "two_truths" ? <span className="bd-last__q">{p.q}</span> : null
  if (round.skipped) {
    return (
      <p className="bd-last bd-last--muted">
        {question}
        {t("bdGameSkipped")}
      </p>
    )
  }
  const opt = (i?: number) => (i === undefined ? "—" : (p.o[i] ?? `#${i + 1}`))
  let body: React.ReactNode
  if (round.kind === "choice") {
    body = (
      <>
        <span>{t("bdGameYou")}: <b>{opt(round.mine?.choice)}</b></span>
        <span>{peerName}: <b>{opt(round.theirs?.choice)}</b></span>
      </>
    )
  } else if (round.kind === "predict") {
    body = (
      <>
        <span>{fill(t("bdGamePeerIs"), { name: peerName })}: <b>{opt(round.theirs?.choice)}</b></span>
        <span>{t("bdGameYourGuess")}: <b>{opt(round.mine?.guess)}</b></span>
      </>
    )
  } else if (round.kind === "open") {
    body = (
      <>
        <span className="bd-last__q">{p.q}</span>
        <span>{t("bdGameYou")}: “{round.mine?.text}”</span>
        <span>{peerName}: “{round.theirs?.text}”</span>
      </>
    )
  } else {
    const authorAnswer = round.author === "me" ? round.mine : round.theirs
    const guess = round.author === "me" ? round.theirs?.guess : round.mine?.guess
    const lieText = authorAnswer?.statements?.[authorAnswer.lie ?? 0]
    body = (
      <>
        <span>{t("bdGameTTLieWas")}: <b>{lieText}</b></span>
        <span>{guess === authorAnswer?.lie ? t("bdGameTTGuessed") : t("bdGameTTFooled")}</span>
      </>
    )
  }
  const label: TranslationKey | null = round.matched === null ? null : round.matched ? "bdGameMatch" : "bdGameDifferent"
  return (
    <div className={`bd-last${round.matched ? " bd-last--match" : ""}`} key={`${game.id}-${round.index}`}>
      {question}
      {label && (
        <span className="bd-last__tag">
          {round.matched ? <Sparkles aria-hidden /> : null}
          {t(label)}
        </span>
      )}
      {body}
    </div>
  )
}

// ───────────────────────── summary ─────────────────────────

function GameSummary({ peerName, game, onClose }: { peerName: string; game: GameView; onClose: () => void }) {
  const { t, locale } = useI18n()
  const text = gameText(locale)
  const r = game.result
  const name = peerName
  let headline: string
  if (game.status === "abandoned" || !r) headline = t("bdGameNoResult")
  else if (r.comparable === 0) headline = fill(t("bdGameAnsweredBoth"), { n: r.answered })
  else headline = fill(t("bdGameScore"), { m: r.matches, n: r.comparable })

  const pdChoices =
    game.key === "perfect_date"
      ? game.history
          .filter((h) => !h.skipped && h.mine?.choice !== undefined && h.mine.choice === h.theirs?.choice)
          .map((h) => roundText(locale, h).o[h.mine!.choice!])
      : []

  return (
    <div className="bd-games bd-summary">
      <span className="bd-summary__icon" aria-hidden>
        <Sparkles />
      </span>
      <p className="bd-summary__title">
        {text.games[game.key].title}
        {game.category && game.key === "compat" ? ` · ${text.categories[game.category as keyof typeof text.categories]}` : ""}
      </p>
      <p className="bd-summary__score">{headline}</p>
      {game.key === "perfect_date" && pdChoices.length > 0 && (
        <p className="bd-summary__extra">{fill(t("bdGamePerfectDate"), { plan: pdChoices.join(" · ") })}</p>
      )}
      {/* Every round's answers, the last one included (the game ends on it, so it is never
          shown as "the round just played"). */}
      {game.history.length > 0 && (
        <div className="bd-summary__rounds" data-testid="game-summary-rounds">
          {game.history.map((h) => (
            <LastRound key={h.index} game={game} round={h} peerName={name} withQuestion />
          ))}
        </div>
      )}
      <p className="bd-summary__note">{t("bdGameDisclaimer")}</p>
      <button type="button" className="bd-btn bd-btn--primary" onClick={onClose}>
        <Dices aria-hidden />
        {t("bdGameAnother")}
      </button>
    </div>
  )
}

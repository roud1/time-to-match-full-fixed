"use client"

import "./daily-picks.css"
import "./like-reason.css"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft, Heart, MapPin, Sparkles, Users } from "lucide-react"
import { KairoMark } from "@/client/components/brand/kairo-mark"
import { AppFeedCard, type StoryPosition } from "@/client/components/app/app-feed-card"
import { DailyOrbit } from "@/client/components/app/daily-orbit"
import { LikeReasonSheet } from "@/client/components/app/like-reason-sheet"
import { MatchCelebrationScreen } from "@/client/components/app/match-celebration-screen"
import { SwipeProfileDetailScreen } from "@/client/components/app/swipe-profile-detail-screen"
import { SafetyHubDialog } from "@/client/components/trust/safety-hub-dialog"
import { ProfilePhotoImage } from "@/client/components/ui/profile-photo-image"
import { usePremiumUpgrade } from "@/client/components/premium/premium-upgrade-context"
import { useI18n } from "@/client/lib/i18n"
import type { TranslationKey } from "@/client/lib/i18n/messages"
import { localizeInterestName } from "@/client/lib/interest-labels"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { getPeerTrustSignals } from "@/client/lib/demo-trust-signals"
import { discoverProfileToSwipe } from "@/client/lib/discover/map-profile"
import type { DiscoverFilters } from "@/client/lib/discover/types"
import { resolveDiscoverViewerPosition } from "@/client/lib/discover/viewer-position"
import {
  fetchDailyPicks,
  NOT_NOW_REASONS,
  postNotNow,
  type DailyPick,
  type DailyPicks as DailyPicksData,
  type NotNowReason,
  type PickReason,
  type PickStatus,
} from "@/client/lib/discover/daily-api"
import type { LikeReason } from "@/client/lib/likes/like-reason"
import { isFirstMatchPending } from "@/client/lib/product-experience"
import { recordSwipe } from "@/client/lib/social-store"
import { trackEvent } from "@/client/lib/analytics-client"
import { cn } from "@/client/lib/utils"

type Translate = (key: TranslationKey) => string

const PURPOSES = ["serious", "flirt", "friendship"] as const

/** One line per fact ("You both love: mountains, coffee"). */
export function pickReasonLines(reasons: PickReason[], t: Translate, locale: string): string[] {
  const lines: string[] = []
  for (const r of reasons) {
    if (r.kind === "interests" && r.names.length > 0) {
      const list = r.names.map((n) => localizeInterestName(n, locale as never).toLowerCase()).join(", ")
      lines.push(t("dailyWhyInterests").replace("{list}", list))
    } else if (r.kind === "purpose" && (PURPOSES as readonly string[]).includes(r.purpose)) {
      const purpose = t(`datingPurpose_${r.purpose}` as TranslationKey).toLowerCase()
      lines.push(t("dailyWhyPurpose").replace("{purpose}", purpose))
    } else if (r.kind === "near") {
      lines.push(t("dailyWhyNear").replace("{km}", String(r.km)))
    }
  }
  return lines
}

function formatClock(iso: string, locale: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "19:00"
  return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000))
  const h = Math.floor(total / 60)
  const m = total % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

type DailyPicksProps = {
  filters: DiscoverFilters
  onOpenFilters: () => void
  /** Opens the full feed (every profile, one card at a time). */
  onShowAll: () => void
}

/**
 * The feed as Kairo's daily picks: up to ten people a day (a new set at 19:00), each with a short
 * reason. "Meet" sends a like (with "what caught your eye"); "Not now" asks what was off and
 * tunes tomorrow's set. A mutual "Meet" opens the usual 24-hour chat.
 */
export function DailyPicks({ filters, onOpenFilters, onShowAll }: DailyPicksProps) {
  const { t, locale, location } = useI18n()
  const router = useRouter()
  const { openUpgrade } = usePremiumUpgrade()
  const [data, setData] = useState<DailyPicksData | null>(null)
  const [failed, setFailed] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [story, setStory] = useState<StoryPosition | null>(null)
  const [reasonFor, setReasonFor] = useState<{ profile: SwipeProfile; photo: number } | null>(null)
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [notNowFor, setNotNowFor] = useState<DailyPick | null>(null)
  const [busy, setBusy] = useState(false)
  const [matched, setMatched] = useState<{ profile: SwipeProfile; first: boolean } | null>(null)
  const [detail, setDetail] = useState<{ profile: SwipeProfile; photo: number } | null>(null)
  const [safetyOpen, setSafetyOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const polls = useRef(0)

  const position = resolveDiscoverViewerPosition(location.position)
  const lat = position?.lat ?? null
  const lng = position?.lng ?? null

  const load = useCallback(async () => {
    const next = await fetchDailyPicks(filters, lat != null && lng != null ? { lat, lng } : null, locale)
    if (!next) {
      setFailed(true)
      return
    }
    setFailed(false)
    setData(next)
  }, [filters, lat, lng, locale])

  useEffect(() => {
    polls.current = 0
    void load()
  }, [load])

  // Kairo AI writes the reasons after the set is made: look again a few times.
  useEffect(() => {
    if (!data?.summariesPending || polls.current >= 3) return
    const id = window.setTimeout(() => {
      polls.current += 1
      void load()
    }, 5000)
    return () => window.clearTimeout(id)
  }, [data, load])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  // A new set at 19:00: reload once the time has come.
  useEffect(() => {
    if (!data) return
    const due = new Date(data.nextAt).getTime()
    if (Number.isFinite(due) && now >= due + 2000) {
      setOpenId(null)
      polls.current = 0
      void load()
    }
  }, [now, data, load])

  const cards = useMemo(
    () => (data?.picks ?? []).map((p) => ({ pick: p, swipe: discoverProfileToSwipe(p.profile, locale) })),
    [data, locale]
  )
  const open = cards.find((c) => c.pick.profile.id === openId) ?? null

  const setStatus = useCallback((id: string, status: PickStatus) => {
    setData((prev) =>
      prev ? { ...prev, picks: prev.picks.map((p) => (p.profile.id === id ? { ...p, status } : p)) } : prev
    )
  }, [])

  /** After a decision: the next undecided person, else back to the list. */
  const advance = useCallback(
    (fromId: string) => {
      const list = data?.picks ?? []
      const from = list.findIndex((p) => p.profile.id === fromId)
      const next = [...list.slice(from + 1), ...list.slice(0, Math.max(from, 0))].find(
        (p) => p.status === "new" && p.profile.id !== fromId
      )
      setOpenId(next?.profile.id ?? null)
    },
    [data]
  )

  const sendLike = useCallback(
    async (swipe: SwipeProfile, reason: LikeReason | null) => {
      const id = swipe.userId
      if (!id || busy) return
      setBusy(true)
      try {
        const res = await recordSwipe(swipe, "right", locale, location.position, reason ? { reason } : undefined)
        if (res.likeLimitReached) {
          openUpgrade("likes")
          return
        }
        if (res.noteRejected) {
          setReasonError(t(res.noteRejected === "note_contact" ? "likeReasonNoteContact" : "likeReasonNoteTooLong"))
          setReasonFor({ profile: swipe, photo: 0 })
          return
        }
        if (res.serverError) {
          setReasonError(t("dailyActionFailed"))
          setReasonFor({ profile: swipe, photo: 0 })
          return
        }
        trackEvent("swipe_like")
        setStatus(id, res.matched ? "matched" : "liked")
        if (res.matched) setMatched({ profile: swipe, first: isFirstMatchPending() })
        advance(id)
      } finally {
        setBusy(false)
      }
    },
    [busy, locale, location.position, openUpgrade, t, setStatus, advance]
  )

  const sendNotNow = useCallback(
    async (pick: DailyPick, reason: NotNowReason | null) => {
      if (busy) return
      setBusy(true)
      try {
        const ok = await postNotNow(pick.profile.id, reason)
        if (!ok) return
        trackEvent("swipe_pass")
        setNotNowFor(null)
        setStatus(pick.profile.id, "not_now")
        advance(pick.profile.id)
      } finally {
        setBusy(false)
      }
    },
    [busy, setStatus, advance]
  )

  const nextClock = data ? formatClock(data.nextAt, locale) : "19:00"
  const remaining = data ? new Date(data.nextAt).getTime() - now : 0

  const dialogs = (
    <>
      <LikeReasonSheet
        profile={reasonFor?.profile ?? null}
        photoIndex={reasonFor?.photo ?? 0}
        error={reasonError}
        busy={busy}
        onCancel={() => {
          setReasonFor(null)
          setReasonError(null)
        }}
        onSend={(reason) => {
          const target = reasonFor?.profile
          setReasonFor(null)
          setReasonError(null)
          if (target) void sendLike(target, reason)
        }}
      />
      <NotNowSheet
        pick={notNowFor}
        busy={busy}
        onCancel={() => setNotNowFor(null)}
        onSend={(reason) => notNowFor && void sendNotNow(notNowFor, reason)}
      />
      <SwipeProfileDetailScreen
        profile={detail?.profile ?? null}
        initialPhotoIndex={detail?.photo ?? 0}
        trust={detail ? getPeerTrustSignals(detail.profile.id) : undefined}
        onClose={() => setDetail(null)}
        onLike={() => {
          const d = detail
          setDetail(null)
          if (d) {
            setReasonError(null)
            setReasonFor({ profile: d.profile, photo: d.photo })
          }
        }}
        onNope={() => {
          setDetail(null)
          if (open) setNotNowFor(open.pick)
        }}
        onOpenSafety={() => {
          setDetail(null)
          setSafetyOpen(true)
        }}
      />
      <SafetyHubDialog
        open={safetyOpen}
        onOpenChange={setSafetyOpen}
        profileId={open?.swipe.id ?? 0}
        profileName={open?.swipe.name ?? ""}
        serverUserId={open?.swipe.userId}
        context="discover"
        onAfterBlock={() => {
          if (!open) return
          const id = open.pick.profile.id
          setOpenId(null)
          setData((prev) => (prev ? { ...prev, picks: prev.picks.filter((p) => p.profile.id !== id) } : prev))
        }}
      />
      <MatchCelebrationScreen
        profile={matched?.profile ?? null}
        isFirstMatch={matched?.first ?? false}
        onClose={() => setMatched(null)}
      />
    </>
  )

  if (!data) {
    return (
      <div className="kr-daily">
        {failed ? (
          <div className="ql-empty" role="alert">
            <p className="ql-empty__title">{t("dailyLoadError")}</p>
            <div className="ql-empty__actions">
              <button type="button" className="ql-btn ql-btn--primary" onClick={() => void load()}>
                {t("dailyRetry")}
              </button>
            </div>
          </div>
        ) : (
          <div className="kr-daily__loading" aria-busy aria-label={t("dailyTitle")}>
            {[0, 1, 2].map((i) => (
              <span key={i} className="kr-daily__ghost" />
            ))}
          </div>
        )}
      </div>
    )
  }

  // ── One person: the story card, why Kairo picked them, the decision ──────────────
  if (open) {
    const { pick, swipe } = open
    const lines = pickReasonLines(pick.reasons, t, locale)
    const decided = pick.status !== "new"
    return (
      <div className="kr-daily kr-daily--one">
        {dialogs}
        <button type="button" className="kr-daily__back" onClick={() => setOpenId(null)}>
          <ChevronLeft aria-hidden strokeWidth={1.8} />
          {t("dailyBack")}
        </button>
        <div className="kr-daily__card">
          <AppFeedCard
            profile={swipe}
            likeLabel={t("discoverConnectLabel")}
            nopeLabel={t("discoverPassLabel")}
            safetyAria={t("trustSafetyOpenAria")}
            onOpenSafety={() => setSafetyOpen(true)}
            onOpenProfile={(photo) => setDetail({ profile: swipe, photo })}
            onStoryChange={setStory}
          />
        </div>
        <section className="kr-daily__why" aria-label={t("dailyWhyTitle")}>
          <p className="kr-daily__why-title">{t("dailyWhyTitle")}</p>
          {pick.summary && (
            <p className="kr-daily__ai">
              <Sparkles aria-hidden strokeWidth={1.7} />
              <span>
                {pick.summary}
                <span className="sr-only"> ({t("dailyAiNote")})</span>
              </span>
            </p>
          )}
          {(lines.length > 0 ? lines : [t("dailyWhyFilters")]).map((line) => (
            <p key={line} className="kr-daily__fact">
              {line}
            </p>
          ))}
        </section>
        {decided ? (
          <StatusLine status={pick.status} onOpenChat={() => router.push(`/app?tab=chat&with=${swipe.id}`)} />
        ) : (
          <div className="kr-daily__actions">
            <button
              type="button"
              className="kr-daily__not-now"
              disabled={busy}
              onClick={() => setNotNowFor(pick)}
            >
              {t("dailyNotNow")}
            </button>
            <button
              type="button"
              className="kr-daily__meet"
              disabled={busy}
              onClick={() => {
                setReasonError(null)
                setReasonFor({ profile: swipe, photo: story?.photo ?? 0 })
              }}
            >
              <Heart aria-hidden fill="currentColor" strokeWidth={0} />
              {t("dailyMeet")}
            </button>
          </div>
        )}
      </div>
    )
  }

  const undecided = data.picks.filter((p) => p.status === "new").length

  // ── Nobody today ────────────────────────────────────────────────────────────────
  if (data.picks.length === 0) {
    return (
      <div className="kr-daily">
        {dialogs}
        <div className="ql-empty" role="status">
          <span className="ql-empty__mark" aria-hidden>
            <KairoMark size={40} />
          </span>
          <p className="ql-empty__title">{t("dailyEmptyTitle")}</p>
          <p className="ql-empty__body">{t("dailyEmptyBody").replace("{time}", nextClock)}</p>
          <div className="ql-empty__actions">
            <button type="button" className="ql-btn ql-btn--primary" onClick={onOpenFilters}>
              {t("discoverEmptyChangeSearch")}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const list = (
    <ul className="kr-daily__list">
      {cards.map(({ pick, swipe }) => {
        const line = pick.summary ?? pickReasonLines(pick.reasons, t, locale)[0] ?? t("dailyWhyFilters")
        return (
          <li key={pick.profile.id}>
            <button
              type="button"
              className={cn("kr-daily__pick", pick.status !== "new" && "is-decided")}
              onClick={() => {
                setStory(null)
                setOpenId(pick.profile.id)
              }}
              aria-label={t("dailyOpenAria").replace("{name}", swipe.name)}
            >
              <span className="kr-daily__photo">
                <ProfilePhotoImage src={swipe.image} className="object-cover object-[center_20%]" sizes="88px" />
              </span>
              <span className="kr-daily__pick-body">
                <span className="kr-daily__name">
                  {swipe.name}, {swipe.age}
                </span>
                <span className="kr-daily__line">
                  <Sparkles aria-hidden strokeWidth={1.7} />
                  <span>{line}</span>
                </span>
                {pick.status !== "new" && (
                  <span className={cn("kr-daily__status", `is-${pick.status}`)}>{statusText(pick.status, t)}</span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  // ── Everyone decided: countdown to the next set ─────────────────────────────────
  if (undecided === 0) {
    const due = new Date(data.nextAt).getTime()
    const progress = Math.min(1, Math.max(0, 1 - remaining / (24 * 3600_000)))
    return (
      <div className="kr-daily kr-daily--done">
        {dialogs}
        <div className="kr-daily__ring" style={{ ["--p" as string]: String(progress) }} aria-hidden={!Number.isFinite(due)}>
          <span className="kr-daily__ring-time">{formatCountdown(remaining)}</span>
          <span className="kr-daily__ring-label">{t("dailyUntilNext")}</span>
        </div>
        <h2 className="kr-daily__done-title">{t("dailyDoneTitle")}</h2>
        <p className="kr-daily__done-body">{t("dailyDoneBody").replace("{time}", nextClock)}</p>
        {list}
        <button type="button" className="kr-daily__all" onClick={onShowAll}>
          <Users aria-hidden strokeWidth={1.7} />
          {t("dailyAllProfiles")}
        </button>
      </div>
    )
  }

  // ── Today's picks: the people on orbits around you ───────────────────────────────
  // The selected person: the last one looked at, else the first one still undecided.
  const orbitSelected =
    (selectedId && data.picks.some((p) => p.profile.id === selectedId) ? selectedId : null) ??
    data.picks.find((p) => p.status === "new")?.profile.id ??
    data.picks[0]?.profile.id ??
    null
  return (
    <div className="kr-daily">
      {dialogs}
      <header className="kr-daily__head">
        <h1 className="kr-daily__title">{t("dailyTitle")}</h1>
        <p className="kr-daily__sub">
          {(data.picks.length >= data.total ? t("dailySubtitle") : t("dailySubtitleFew"))
            .replace("{count}", String(data.picks.length))
            .replace("{time}", nextClock)}
        </p>
      </header>
      <DailyOrbit
        cards={cards}
        selectedId={orbitSelected}
        onSelect={setSelectedId}
        onOpen={(id) => {
          setStory(null)
          setSelectedId(id)
          setOpenId(id)
        }}
        lineFor={(pick) => pick.summary ?? pickReasonLines(pick.reasons, t, locale)[0] ?? t("dailyWhyFilters")}
      />
      <div className="kr-daily__foot">
        <button type="button" className="kr-daily__all" onClick={onShowAll}>
          <Users aria-hidden strokeWidth={1.7} />
          {t("dailyAllProfiles")}
        </button>
        <button type="button" className="kr-daily__all" onClick={onOpenFilters}>
          <MapPin aria-hidden strokeWidth={1.7} />
          {t("discoverFiltersTitle")}
        </button>
      </div>
    </div>
  )
}

function statusText(status: PickStatus, t: Translate): string {
  if (status === "matched") return t("dailyStatusMatched")
  if (status === "liked") return t("dailyStatusLiked")
  if (status === "not_now") return t("dailyStatusNotNow")
  return ""
}

function StatusLine({ status, onOpenChat }: { status: PickStatus; onOpenChat: () => void }) {
  const { t } = useI18n()
  if (status === "matched") {
    return (
      <div className="kr-daily__actions">
        <button type="button" className="kr-daily__meet" onClick={onOpenChat}>
          {t("dailyOpenChat")}
        </button>
      </div>
    )
  }
  return <p className={cn("kr-daily__decided", `is-${status}`)}>{statusText(status, t)}</p>
}

function NotNowSheet({
  pick,
  busy,
  onCancel,
  onSend,
}: {
  pick: DailyPick | null
  busy: boolean
  onCancel: () => void
  onSend: (reason: NotNowReason | null) => void
}) {
  const { t } = useI18n()
  const titleId = useId()
  const [picked, setPicked] = useState<NotNowReason | null>(null)

  useEffect(() => {
    setPicked(null)
  }, [pick?.profile.id])

  useEffect(() => {
    if (!pick) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [pick, onCancel])

  if (!pick) return null
  return (
    <div className="kr-reason" role="presentation">
      <button type="button" className="kr-reason__scrim" aria-label={t("swipeProfileClose")} onClick={onCancel} />
      <section className="kr-reason__sheet kr-not-now" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <span className="kr-reason__grab" aria-hidden />
        <h2 id={titleId} className="kr-reason__title">
          {t("dailyNotNowTitle")}
        </h2>
        <p className="kr-reason__sub">{t("dailyNotNowSub").replace("{name}", pick.profile.name)}</p>
        <div className="kr-reason__chips" role="radiogroup" aria-labelledby={titleId}>
          {NOT_NOW_REASONS.map((r) => {
            const on = picked === r
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? "kr-reason__chip is-on" : "kr-reason__chip"}
                onClick={() => setPicked(on ? null : r)}
              >
                {t(`dailyNotNow_${r}` as TranslationKey)}
              </button>
            )
          })}
        </div>
        <button type="button" className="kr-reason__send" disabled={busy || !picked} onClick={() => onSend(picked)}>
          {t("dailyNotNowDone")}
        </button>
        <button type="button" className="kr-reason__skip" disabled={busy} onClick={() => onSend(null)}>
          {t("dailyNotNowSkip")}
        </button>
      </section>
    </div>
  )
}

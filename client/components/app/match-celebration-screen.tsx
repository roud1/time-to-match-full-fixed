"use client"

import Image from "@/client/components/ui/smart-image"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useI18n } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { getMatchConversationStarters } from "@/client/lib/match-conversation-starters"
import { sendMessage } from "@/client/lib/social-store"
import { getProfilePhotos } from "@/client/lib/profile-photos"
import { getUserProfile } from "@/client/lib/user-profile"
import { markFirstMatchCelebrated } from "@/client/lib/product-experience"
import { PushPromptBanner } from "@/client/components/pwa/push-prompt-banner"
import { trackProductEvent } from "@/client/lib/analytics-client"
import { trackFunnelOnce } from "@/client/lib/analytics-funnel"
import { parseTimeLeftToMs } from "@/client/lib/profile-timer-mood"
import "./match-celebration-luvia.css"
import { X } from "lucide-react"

const MATCH_WINDOW_MS = 24 * 60 * 60 * 1000

/** Hours and minutes left, e.g. "24:00" (the big clock of the screen). */
function formatMatchTimer(timeLeft: string): string {
  const parsed = parseTimeLeftToMs(timeLeft)
  // A brand-new match always starts a full 24h window; an unparsable or expired profile timer must not show 0:00.
  const ms = parsed <= 0 ? MATCH_WINDOW_MS : Math.min(parsed, MATCH_WINDOW_MS)
  const minutes = Math.floor(ms / 60_000)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}

type MatchCelebrationScreenProps = {
  profile: SwipeProfile | null
  onClose: () => void
  isFirstMatch?: boolean
}

export function MatchCelebrationScreen({
  profile,
  onClose,
  isFirstMatch = false,
}: MatchCelebrationScreenProps) {
  const { t, locale, location } = useI18n()
  const router = useRouter()
  const reduce = useReducedMotion()
  const open = profile != null
  const [mounted, setMounted] = useState(false)
  const [pushPromptDismissed, setPushPromptDismissed] = useState(false)

  useEffect(() => { setMounted(true) }, [])

  useEffect(() => {
    if (open) {
      trackProductEvent("match_created", { first: isFirstMatch })
      if (isFirstMatch) trackFunnelOnce("first_match")
    }
  }, [open, isFirstMatch])

  useEffect(() => {
    if (open && isFirstMatch) markFirstMatchCelebrated()
  }, [open, isFirstMatch])

  useEffect(() => {
    if (!open) return
    const prev = document.documentElement.style.overflow
    document.documentElement.style.overflow = "hidden"
    return () => { document.documentElement.style.overflow = prev }
  }, [open])

  const me = getUserProfile()
  // Find shared interests between me and the match
  const sharedInterests = (me?.interests ?? []).filter((i) =>
    profile?.interests?.includes(i)
  )
  const starters = getMatchConversationStarters(locale, me?.gender, sharedInterests)
  const myPhoto = me ? getProfilePhotos(me)[0] : null

  const goToChat = (starterText?: string) => {
    if (!profile) return
    if (starterText?.trim()) {
      sendMessage(profile.id, starterText.trim(), locale, location.position)
    }
    onClose()
    router.push(`/app?tab=chat&with=${profile.id}`)
  }

  if (!mounted) return null

  const timerValue = profile ? formatMatchTimer(profile.timeLeft) : "24:00"

  return createPortal(
    <AnimatePresence>
      {open && profile && (
        <motion.div
          key={profile.id}
          role="dialog"
          aria-modal
          aria-labelledby="match-celebration-title"
          className="lv-match kr-sutki-match"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0.15 : 0.32 }}
        >
          <button type="button" onClick={onClose} className="lv-match__close" aria-label={t("lvClose")}>
            <X aria-hidden strokeWidth={2} />
          </button>

          <div className="lv-match__body">
            {/* Orbit: your orbits crossed; the clock below is the 24 hours to start talking. */}
            <p className="kr-sutki-match__eyebrow">{t("krMatchTitle")}</p>
            <h1 id="match-celebration-title" className="kr-sutki-match__title kr-sky-display">
              {t("krMatchOrbits")}
            </h1>
            <motion.div
              className="kr-sutki-match__pair"
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              aria-hidden
            >
              {/* Orbit: their orbit and yours cross; each photo sits in its own ring. */}
              <span className="kr-orbit-match__orb is-them">
                <span className="kr-sutki-match__photo">
                  <Image src={profile.image} alt="" fill className="object-cover" sizes="170px" priority />
                </span>
              </span>
              <span className="kr-orbit-match__orb is-me">
                <span className="kr-sutki-match__photo">
                  {myPhoto ? (
                    <Image src={myPhoto} alt="" fill className="object-cover" sizes="170px" priority />
                  ) : (
                    <span className="lv-match__photo-empty" />
                  )}
                </span>
              </span>
            </motion.div>
            <motion.p
              className="kr-sutki-match__clock"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              {timerValue}
            </motion.p>
            <p className="kr-sutki-match__subtitle">{t("krMatchSubtitle")}</p>
            {starters.length > 0 && (
              <div className="lv-match__starters">
                <p className="lv-match__starters-label">{t("lvMatchStarters")}</p>
                <ul>
                  {starters.slice(0, 3).map((text) => (
                    <li key={text}>
                      <button type="button" onClick={() => goToChat(text)}>
                        {text}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="lv-match__actions">
            <button type="button" onClick={() => goToChat()} className="lv-match__primary">
              {t("krMatchWrite").replace("{name}", profile.name)}
            </button>
            <button type="button" onClick={onClose} className="lv-match__secondary">
              {t("lvMatchKeepSwiping")}
            </button>
            {isFirstMatch && !pushPromptDismissed && (
              <PushPromptBanner className="mt-1" onDismiss={() => setPushPromptDismissed(true)} />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

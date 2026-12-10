"use client"

import "./like-reason.css"
import { useEffect, useId, useState } from "react"
import { Heart } from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { LIKE_NOTE_MAX, type LikeReason } from "@/client/lib/likes/like-reason"
import { likeReasonOptions, likeReasonText, sameLikeReason } from "@/client/lib/likes/like-reason-labels"
import { containsContactDetails } from "@/client/lib/contact-details"

type LikeReasonSheetProps = {
  /** The profile being liked; null keeps the sheet closed. */
  profile: SwipeProfile | null
  /** Photo on screen when "Like" was pressed (offered as "Photo N"). */
  photoIndex: number
  /** Server message to show (e.g. the note was refused). */
  error?: string | null
  busy?: boolean
  onCancel: () => void
  /** Like with a reason (null: "just like"). */
  onSend: (reason: LikeReason | null) => void
}

/**
 * "What caught your eye?" — shown when someone likes a profile. The choice (and an optional short
 * note) goes with the like: the other person sees it, and after a match it opens the chat.
 */
export function LikeReasonSheet({ profile, photoIndex, error, busy, onCancel, onSend }: LikeReasonSheetProps) {
  const { t, locale } = useI18n()
  const titleId = useId()
  const [picked, setPicked] = useState<LikeReason | null>(null)
  const [note, setNote] = useState("")

  useEffect(() => {
    setPicked(null)
    setNote("")
  }, [profile?.id])

  useEffect(() => {
    if (!profile) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [profile, onCancel])

  if (!profile) return null

  const options = likeReasonOptions(profile, photoIndex)
  const trimmed = note.replace(/\s+/g, " ").trim()
  const noteProblem = trimmed && containsContactDetails(trimmed) ? t("likeReasonNoteContact") : null
  const shownError = noteProblem ?? error ?? null
  const canSend = !busy && !noteProblem && (picked !== null || trimmed.length > 0)

  const send = () => {
    if (!canSend) return
    const base: LikeReason = picked ?? { kind: "about" }
    onSend(trimmed ? { ...base, note: trimmed } : base)
  }

  return (
    <div className="kr-reason" role="presentation">
      <button type="button" className="kr-reason__scrim" aria-label={t("swipeProfileClose")} onClick={onCancel} />
      <section className="kr-reason__sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <span className="kr-reason__grab" aria-hidden />
        <h2 id={titleId} className="kr-reason__title">
          {t("likeReasonTitle")}
        </h2>
        <p className="kr-reason__sub">{t("likeReasonSubtitle").replace("{name}", profile.name)}</p>

        <div className="kr-reason__chips" role="radiogroup" aria-labelledby={titleId}>
          {options.map((opt) => {
            const on = sameLikeReason(opt, picked)
            return (
              <button
                key={`${opt.kind}-${opt.interest ?? ""}-${opt.photo ?? ""}`}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? "kr-reason__chip is-on" : "kr-reason__chip"}
                onClick={() => setPicked(on ? null : opt)}
              >
                {likeReasonText(opt, t, locale)}
              </button>
            )
          })}
        </div>

        <label className="kr-reason__note">
          <span className="sr-only">{t("likeReasonNotePlaceholder")}</span>
          <input
            type="text"
            value={note}
            maxLength={LIKE_NOTE_MAX}
            placeholder={t("likeReasonNotePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") send()
            }}
          />
        </label>
        {shownError && (
          <p className="kr-reason__error" role="alert">
            {shownError}
          </p>
        )}

        <button type="button" className="kr-reason__send" disabled={!canSend} onClick={send}>
          <Heart aria-hidden fill="currentColor" strokeWidth={0} />
          {t("lvLikeAria")}
        </button>
        <button type="button" className="kr-reason__skip" disabled={busy} onClick={() => onSend(null)}>
          {t("likeReasonSkip")}
        </button>
      </section>
    </div>
  )
}

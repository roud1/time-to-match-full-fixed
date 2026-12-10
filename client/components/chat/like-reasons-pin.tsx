"use client"

import "@/client/components/app/like-reason.css"
import { useI18n } from "@/client/lib/i18n"
import type { LikeReason } from "@/client/lib/likes/like-reason"
import { likeReasonText } from "@/client/lib/likes/like-reason-labels"

type LikeReasonsPinProps = {
  peerName: string
  reasons: { mine: LikeReason | null; peer: LikeReason | null } | null | undefined
}

/** Top of a new chat: what caught each person's eye when they liked — the first topic. */
export function LikeReasonsPin({ peerName, reasons }: LikeReasonsPinProps) {
  const { t, locale } = useI18n()
  if (!reasons || (!reasons.mine && !reasons.peer)) return null

  const row = (who: string, reason: LikeReason) => (
    <p className="kr-reason-pin__row">
      <span className="kr-reason-pin__who">{who}: </span>
      <b>{likeReasonText(reason, t, locale)}</b>
      {reason.note && <span className="kr-reason-pin__note">«{reason.note}»</span>}
    </p>
  )

  return (
    <section className="kr-reason-pin" aria-label={t("chatReasonsTitle")}>
      <p className="kr-reason-pin__title">{t("chatReasonsTitle")}</p>
      {reasons.peer && row(peerName, reasons.peer)}
      {reasons.mine && row(t("chatReasonsYou"), reasons.mine)}
    </section>
  )
}

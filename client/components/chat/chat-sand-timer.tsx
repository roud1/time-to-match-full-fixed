"use client"

import { Hourglass, Snowflake } from "lucide-react"
import { useChatMatchExpiry } from "@/client/hooks/use-chat-match-expiry"
import { useMatchForProfile } from "@/client/hooks/use-matches"
import { useNow } from "@/client/hooks/use-now"
import type { BondUiState } from "@/client/hooks/use-match-bond"
import { useI18n } from "@/client/lib/i18n"
import { clockLeft, timeLeft } from "@/client/lib/match-time-left"
import { BOND_PROLONG_HOURS } from "@/server/matches/bond-constants"
import { cn } from "@/client/lib/utils"

/**
 * The match's time in the chat header (app): a live clock and a bar of "sand" running out over
 * the 24 hours, and what keeps it going — messages add time, a frozen match stands still.
 */
export function ChatSandTimer({ profileId, bond }: { profileId: number; bond: BondUiState }) {
  const { t } = useI18n()
  const expiry = useChatMatchExpiry(profileId)
  const match = useMatchForProfile(profileId)
  const now = useNow(1000)
  const expiresAt = expiry?.expiresAt ?? match?.expiresAt ?? null
  const frozen = expiry?.isFrozen ?? match?.isFrozen ?? false
  const left = timeLeft(expiresAt, now)
  if (!left) return null

  let hint: string
  if (left.unlimited) hint = t("sandNoLimit")
  else if (frozen) hint = t("sandFrozen")
  else if (bond.lastProlongedFlash) hint = t("sandProlonged").replace("{h}", String(BOND_PROLONG_HOURS))
  else if (left.expired) hint = t("sandExpired")
  else
    hint = t("sandUntilNext")
      .replace("{n}", String(Math.max(1, bond.messagesUntilNext)))
      .replace("{h}", String(BOND_PROLONG_HOURS))

  return (
    <div
      className={cn("kr-sand", left.low && "is-low", frozen && "is-frozen", bond.lastProlongedFlash && "is-prolonged")}
      data-testid="chat-sand-timer"
    >
      <div className="kr-sand__line">
        <span className="kr-sand__label">
          {frozen ? <Snowflake aria-hidden /> : <Hourglass aria-hidden />}
          {t("sandLabel")}
        </span>
        <span className="kr-sand__clock kr-sky-display" aria-label={t("sandLabel")}>
          {clockLeft(left)}
        </span>
      </div>
      <div
        className="kr-sand__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(left.fraction * 100)}
        aria-label={t("sandLabel")}
      >
        <i style={{ width: `${Math.max(left.fraction * 100, left.expired ? 0 : 2)}%` }} />
      </div>
      <p className="kr-sand__hint">{hint}</p>
    </div>
  )
}

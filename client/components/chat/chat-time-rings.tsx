"use client"

import { shortLeft, type TimeLeft } from "@/client/lib/match-time-left"
import { useId } from "react"
import { useI18n } from "@/client/lib/i18n"
import { cn } from "@/client/lib/utils"

const MAX_RINGS = 5
const SIZE = 96
const STROKE = 6
const GAP = 3

type Ring = { id: number; name: string; left: TimeLeft; frozen: boolean }

/**
 * Orbit design: every live match is a ring around the centre; the coloured arc is the share of
 * its 24 hours still left (mint, sand under 6 h, coral in the last hours); the text shows the
 * soonest end beside the rings. Decorative summary of the list below, which carries the same facts as text.
 */
export function ChatTimeRings({ rings, units }: { rings: Ring[]; units: { h: string; min: string; none?: string } }) {
  const { t } = useI18n()
  const gradId = `kr-rings-${useId().replace(/:/g, "")}`
  const shown = rings
    .filter((r) => !r.left.unlimited && !r.left.expired)
    .sort((a, b) => b.left.ms - a.left.ms)
    .slice(0, MAX_RINGS)
  if (shown.length === 0) return null
  const soonest = shown[shown.length - 1]!

  return (
    <figure className="kr-time-rings" aria-label={t("chatsRingsAria").replace("{count}", String(shown.length))}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="kr-time-rings__svg" aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="kr-time-rings__stop-a" />
            <stop offset="1" className="kr-time-rings__stop-b" />
          </linearGradient>
        </defs>
        {shown.map((ring, i) => {
          const r = SIZE / 2 - STROKE / 2 - i * (STROKE + GAP)
          const c = 2 * Math.PI * r
          const frac = ring.frozen ? 1 : ring.left.fraction
          const tone = ring.frozen ? "frozen" : ring.left.low ? "late" : ring.left.ms < 6 * 3_600_000 ? "warm" : "fresh"
          return (
            <g key={ring.id}>
              <circle className="kr-time-rings__track" cx={SIZE / 2} cy={SIZE / 2} r={r} strokeWidth={STROKE} />
              <circle
                className={cn("kr-time-rings__arc", `is-${tone}`)}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={r}
                strokeWidth={STROKE}
                strokeDasharray={`${Math.max(0.001, frac) * c} ${c}`}
                style={tone === "fresh" ? { stroke: `url(#${gradId})` } : undefined}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
              />
            </g>
          )
        })}
      </svg>
      <span className="kr-time-rings__centre" aria-hidden>
        <b>{shortLeft(soonest.left, units)}</b>
        <small>{soonest.name}</small>
      </span>
      <figcaption className="kr-time-rings__caption">{t("chatsRingsCaption")}</figcaption>
    </figure>
  )
}

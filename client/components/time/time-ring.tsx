"use client"

import type { ReactNode } from "react"
import type { TimeLeft } from "@/client/lib/match-time-left"
import { cn } from "@/client/lib/utils"

/**
 * The match's remaining time as a ring of "sand" around an avatar: full at 24 h, empty at 0,
 * warm when under 4 h, a quiet violet ring when the match is frozen.
 */
export function TimeRing({
  left,
  frozen = false,
  size = 64,
  children,
  className,
}: {
  left: TimeLeft | null
  frozen?: boolean
  size?: number
  children: ReactNode
  className?: string
}) {
  const pct = left ? Math.round(left.fraction * 100) : 0
  return (
    <span
      className={cn("kr-time-ring", left?.low && "is-low", frozen && "is-frozen", !left && "is-none", className)}
      style={{ ["--kr-ring-p" as string]: `${pct}%`, width: size, height: size }}
    >
      <span className="kr-time-ring__inner">{children}</span>
    </span>
  )
}

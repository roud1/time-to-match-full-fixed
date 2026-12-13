"use client"

import { motion, useReducedMotion } from "motion/react"
import { Heart, Sparkles, Zap } from "lucide-react"
import { cn } from "@/client/lib/utils"
import { useI18n } from "@/client/lib/i18n"

type DatingOnboardingVisualProps = {
  variant: "timer" | "rules" | "start"
  className?: string
}

export function DatingOnboardingVisual({ variant, className }: DatingOnboardingVisualProps) {
  const { t } = useI18n()
  const reduce = useReducedMotion()

  return (
    <div className={cn("ttm-dating-onboarding__visual mb-8", className)} aria-hidden>
      {!reduce && (
        <>
          <span className="ttm-dating-onboarding__ring" />
          <span className="ttm-dating-onboarding__ring ttm-dating-onboarding__ring--inner" />
        </>
      )}

      {variant === "timer" && (
        <motion.div
          className="ttm-dating-onboarding__clock"
          initial={reduce ? false : { scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="ttm-dating-onboarding__clock-value">24:00:00</span>
          <span className="ttm-dating-onboarding__clock-label">{t("datingOnboardTimerLabel")}</span>
        </motion.div>
      )}

      {variant === "rules" && (
        // Like at the centre, boost and Premium on the outer orbit — nothing crosses the rings.
        <motion.div
          className="ttm-ob-rules"
          initial={reduce ? false : { opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="ttm-ob-rules__core">
            <Heart size={24} />
          </span>
          <span className="ttm-ob-rules__moon ttm-ob-rules__moon--a">
            <Zap size={18} />
          </span>
          <span className="ttm-ob-rules__moon ttm-ob-rules__moon--b">
            <Sparkles size={18} />
          </span>
        </motion.div>
      )}

      {variant === "start" && (
        <motion.div
          className="ttm-dating-onboarding__clock"
          initial={reduce ? false : { scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 280, damping: 22 }}
        >
          <Sparkles className="text-[#ff2e63]" size={28} />
          <span className="ttm-dating-onboarding__clock-label mt-1">{t("datingOnboardStartLabel")}</span>
        </motion.div>
      )}
    </div>
  )
}

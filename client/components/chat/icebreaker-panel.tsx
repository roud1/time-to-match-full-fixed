"use client"

import { useCallback, useEffect, useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { useI18n } from "@/client/lib/i18n"
import type { Icebreaker } from "@/client/lib/icebreakers/types"
import { fetchRandomIcebreakers } from "@/client/lib/icebreakers/api"
import { localizeIcebreakers } from "@/client/lib/icebreakers/translations"
import { cn } from "@/client/lib/utils"

type IcebreakerPanelProps = {
  onPick: (text: string) => void
  onDismiss: () => void
  className?: string
  variant?: "default" | "compact"
  /** Shared interests between both users — shown as context pill */
  sharedInterestHint?: string[]
}

export function IcebreakerPanel({
  onPick,
  onDismiss,
  className,
  variant = "default",
  sharedInterestHint = [],
}: IcebreakerPanelProps) {
  const { t, locale } = useI18n()
  const [items, setItems] = useState<Icebreaker[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const next = await fetchRandomIcebreakers(3)
    setItems(next)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const suggestions = loading && items.length === 0 ? null : localizeIcebreakers(items, locale)

  // Shared interest pill — shown when there are common interests
  const SharedHint = sharedInterestHint.length > 0 ? (
    <p className="text-xs text-[var(--ql-lilac)] font-normal mb-2 leading-relaxed">
      {t("icebreakerSharedHint")} {sharedInterestHint.join(", ")}
    </p>
  ) : null

  if (variant === "compact") {
    return (
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          className={cn("ttm-chat-icebreaker--compact w-full", className)}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              {SharedHint}
              <p className="text-xs font-light text-[var(--text-secondary)]">{t("icebreakerTitle")}</p>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[2.75rem] px-1 text-xs text-[var(--lv-pink,var(--text-secondary))] hover:text-[var(--text-primary)]"
            >
              {t("icebreakerWriteOwn")}
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-0.5 ttm-chat-scroll">
            {suggestions?.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onPick(item.text)}
                className="shrink-0 max-w-[16rem] rounded-2xl border border-[var(--border)] bg-[var(--lv-surface,#133331)] px-3.5 py-2 text-left text-[13px] font-light leading-snug text-[var(--text-primary)] whitespace-normal hover:border-[var(--accent-soft-border)] active:scale-[0.99]"
              >
                {item.text}
              </button>
            ))}
          </div>
        </motion.div>
      </AnimatePresence>
    )
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 6 }}
        className={cn("w-full", className)}
      >
        <div
          className={cn(
            "rounded-2xl border p-3.5 space-y-3",
            "border-[var(--border)] bg-[var(--bg-secondary)]/80 backdrop-blur-xl",
            "shadow-[0_12px_40px_-20px_rgba(0,0,0,0.35)]"
          )}
        >
          {SharedHint}
          <p className="text-sm font-light text-[var(--text-primary)]">{t("icebreakerTitle")}</p>

          <div className="space-y-2">
            {!suggestions ? (
              <p className="text-xs text-[var(--text-secondary)] font-light py-2 text-center">…</p>
            ) : (
              suggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onPick(item.text)}
                  className={cn(
                    "w-full text-left rounded-xl px-3.5 py-3 transition-all touch-manipulation",
                    "bg-[var(--lv-surface,#133331)] border border-[var(--border)]",
                    "shadow-[0_4px_20px_-8px_rgba(0,0,0,0.2)]",
                    "hover:border-[var(--accent-soft-border)] active:scale-[0.99]"
                  )}
                >
                  <span className="text-[11px] mr-1.5 opacity-70" aria-hidden>
                    💬
                  </span>
                  <span className="text-sm font-light italic text-[var(--text-primary)] leading-snug">
                    &laquo;{item.text}&raquo;
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className="flex-1 min-w-[8rem] rounded-full border border-[var(--border)] py-2 text-xs font-light text-[var(--text-secondary)] hover:bg-[var(--accent-soft-bg)]/50 transition-colors disabled:opacity-50"
            >
              {t("icebreakerMore")}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="flex-1 min-w-[8rem] rounded-full py-2 text-xs font-light text-[var(--text-primary)] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-bg)]/40 hover:bg-[var(--accent-soft-bg)] transition-colors"
            >
              {t("icebreakerWriteOwn")}
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  )
}

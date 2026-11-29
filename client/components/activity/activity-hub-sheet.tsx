"use client"

import Image from "@/client/components/ui/smart-image"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import { useI18n } from "@/client/lib/i18n"
import { getProfileById } from "@/client/lib/social-store"
import { isThreadUnread } from "@/client/lib/chat-thread-seen"
import type { ChatThread } from "@/client/lib/social-store"
import { cn } from "@/client/lib/utils"
export function ActivityHubSheet({
  open,
  onClose,
  counts,
  threads,
  reconnectThreads,
}: {
  open: boolean
  onClose: () => void
  counts: { likesUnread: number; chatsUnread: number; matchCount: number; chatThreadCount: number }
  threads: ChatThread[]
  reconnectThreads: ChatThread[]
}) {
  const { t, locale, location } = useI18n()
  const router = useRouter()
  const reduce = useReducedMotion()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) return
    const prev = document.documentElement.style.overflow
    document.documentElement.style.overflow = "hidden"
    return () => {
      document.documentElement.style.overflow = prev
    }
  }, [open])

  const go = (href: string) => {
    onClose()
    router.push(href)
  }

  if (!mounted) return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            aria-label="Close"
            className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal
            initial={reduce ? { opacity: 0 } : { x: "100%" }}
            animate={reduce ? { opacity: 1, x: 0 } : { x: 0 }}
            exit={reduce ? { opacity: 0 } : { x: "100%" }}
            transition={reduce ? { duration: 0.2 } : { type: "spring", stiffness: 400, damping: 36 }}
            className="activity-hub fixed z-[111] flex flex-col bg-[#08080c]/97 backdrop-blur-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="activity-hub__head">
              <div className="activity-hub__head-text">
                <h2 className="activity-hub__title">{t("activityHubTitle")}</h2>
                <p className="activity-hub__subtitle">{t("activityHubSubtitle")}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="activity-hub__dismiss"
                aria-label={t("activityClose")}
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </header>

            <div className="activity-hub__body ttm-chat-scroll">
              {reconnectThreads.length > 0 && (
                <section>
                  <h3 className="activity-hub__section-title">{t("activitySectionUrgent")}</h3>
                  <ul className="activity-hub__list">
                    {reconnectThreads.map((th) => {
                      const p = getProfileById(th.profileId, locale, location.position)
                      if (!p) return null
                      return (
                        <li key={th.profileId}>
                          <button
                            type="button"
                            onClick={() => go("/app?tab=chat")}
                            className="activity-hub__row activity-hub__row--urgent"
                          >
                            <div className={cn("activity-hub__avatar", "activity-hub__avatar--ring")}>
                              <Image src={p.image} alt="" fill className="object-cover" sizes="32px" />
                            </div>
                            <div className="activity-hub__row-main">
                              <p className="activity-hub__row-name">{p.name}</p>
                              <p className="activity-hub__row-preview">{t("activityReconnectChat")}</p>
                            </div>
                            <span className="activity-hub__row-meta">{p.timeLeft}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              <section>
                <button type="button" onClick={() => go("/app?tab=likes")} className="activity-hub__likes-row">
                  <span>{t("tabLikes")}</span>
                  {counts.likesUnread > 0 ? (
                    <span className="activity-hub__badge">
                      {counts.likesUnread > 9 ? "9+" : counts.likesUnread}
                    </span>
                  ) : (
                    <span className="activity-hub__row-meta">—</span>
                  )}
                </button>
              </section>

              <section>
                {/* Always a way into the chats with the unread count (the rows below need cached profiles). */}
                <button type="button" onClick={() => go("/app?tab=chat")} className="activity-hub__likes-row">
                  <span>{t("appNavChats")}</span>
                  {counts.chatsUnread > 0 ? (
                    <span className="activity-hub__badge">
                      {counts.chatsUnread > 9 ? "9+" : counts.chatsUnread}
                    </span>
                  ) : (
                    <span className="activity-hub__row-meta">—</span>
                  )}
                </button>
                {threads.every((th) => !getProfileById(th.profileId, locale, location.position)) ? null : (
                  <div className="activity-hub__list">
                    {threads.slice(0, 6).map((th) => {
                      const p = getProfileById(th.profileId, locale, location.position)
                      if (!p) return null
                      const last = th.messages[th.messages.length - 1]
                      const unread = isThreadUnread(th)
                      return (
                        <button
                          key={th.profileId}
                          type="button"
                          onClick={() => go("/app?tab=chat")}
                          className={cn("activity-hub__row", unread && "activity-hub__row--unread")}
                        >
                          <div className="activity-hub__avatar">
                            <Image src={p.image} alt="" fill className="object-cover" sizes="32px" />
                          </div>
                          <div className="activity-hub__row-main">
                            <p className="activity-hub__row-name">{p.name}</p>
                            <p className="activity-hub__row-preview">
                              {(th.lastText && (!last || last.at < th.updatedAt) ? th.lastText : last?.text) ?? ""}
                            </p>
                          </div>
                          {unread && <span className="activity-hub__dot" aria-hidden />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>

            </div>

          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  )
}

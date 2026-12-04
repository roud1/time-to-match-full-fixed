"use client"

import { useRef, useState } from "react"
import { MESSAGE_REACTIONS } from "@/shared/types/reactions"
import { motion, AnimatePresence, animate, useMotionValue, useReducedMotion } from "motion/react"
import type { ChatMessage } from "@/client/lib/social-store"
import type { SyncTier } from "@/client/lib/sync-system"
import { cn } from "@/client/lib/utils"

const REPLY_DRAG_THRESHOLD = 52

type Labels = {
  chatDelivered: string
  chatRead: string
  chatReply: string
  chatReact: string
}

function ReadReceipt({ state, labels }: { state: "delivered" | "read"; labels: Labels }) {
  const read = state === "read"
  return (
    <span
      className={read ? "text-sky-600" : "text-muted-foreground"}
      title={read ? labels.chatRead : labels.chatDelivered}
      aria-label={read ? labels.chatRead : labels.chatDelivered}
    >
      <span className="text-xs tracking-tighter">{read ? "✓✓" : "✓"}</span>
    </span>
  )
}

export function ChatMessageBubble({
  msg,
  isMe,
  index = 0,
  syncTier,
  arriveSurge,
  showOwnReceipt,
  receiptState,
  time,
  reactions,
  pickerOpen = false,
  onTogglePicker,
  onPickReaction,
  onReply,
  labels,
}: {
  msg: ChatMessage
  isMe: boolean
  index?: number
  syncTier?: SyncTier
  arriveSurge?: boolean
  showOwnReceipt: boolean
  receiptState: "delivered" | "read"
  time: string
  /** Reactions on this message (mine and the other person's). */
  reactions?: { mine: string | null; theirs: string | null }
  /** The reaction bar under this message is open. */
  pickerOpen?: boolean
  /** Tap on the message: open / close its reaction bar (absent = no reactions here). */
  onTogglePicker?: () => void
  /** Pick a reaction; null removes mine. */
  onPickReaction?: (emoji: string | null) => void
  onReply: () => void
  labels: Labels
}) {
  const reduce = useReducedMotion()
  const [replyArmed, setReplyArmed] = useState(false)
  const replyLock = useRef(false)
  const x = useMotionValue(0)

  const canReact = !isMe && Boolean(onTogglePicker && onPickReaction)
  const showReactions = canReact && pickerOpen
  const shown = [reactions?.theirs, reactions?.mine].filter((r): r is string => Boolean(r))

  const handleDragEnd = (_: unknown, info: { offset: { x: number }; velocity: { x: number } }) => {
    const offset = isMe ? -info.offset.x : info.offset.x
    const velocity = isMe ? -info.velocity.x : info.velocity.x
    const shouldReply = offset >= REPLY_DRAG_THRESHOLD || velocity > 420

    if (shouldReply && !replyLock.current) {
      replyLock.current = true
      onReply()
      window.setTimeout(() => {
        replyLock.current = false
      }, 400)
    }

    setReplyArmed(false)
    void animate(x, 0, { type: "spring", stiffness: 520, damping: 34 })
  }

  const highSync = syncTier === "vibrant" || syncTier === "synced" || syncTier === "active"

  return (
    <motion.div
      layout={!reduce}
      initial={{ opacity: 0, y: 16, scale: 0.96, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
      transition={{
        type: "spring",
        stiffness: 380,
        damping: 30,
        delay: reduce ? 0 : Math.min(index * 0.04, 0.2),
      }}
      className={cn(
        "flex flex-col gap-1.5 max-w-[min(88%,20rem)] group",
        isMe ? "ml-auto items-end" : "mr-auto items-start"
      )}
      data-react-zone={canReact ? "" : undefined}
    >
      <div className={cn("relative flex items-center gap-2", isMe ? "flex-row-reverse" : "flex-row")}>
        {!isMe && (
          <motion.span
            aria-hidden
            className="shrink-0 text-muted-foreground"
            animate={{ opacity: replyArmed ? 1 : 0, scale: replyArmed ? 1 : 0.85 }}
            transition={{ duration: 0.12 }}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
              />
            </svg>
          </motion.span>
        )}

        <motion.div
          drag={reduce ? false : "x"}
          dragDirectionLock
          dragConstraints={isMe ? { left: -80, right: 0 } : { left: 0, right: 80 }}
          dragElastic={0.14}
          dragMomentum={false}
          style={{ x }}
          onDrag={(_, info) => {
            const offset = isMe ? -info.offset.x : info.offset.x
            setReplyArmed(offset >= REPLY_DRAG_THRESHOLD * 0.65)
          }}
          onDragEnd={handleDragEnd}
          // A tap (not a swipe to reply) opens the reactions — works with a finger, not only a mouse.
          onTap={canReact ? () => onTogglePicker?.() : undefined}
          aria-haspopup={canReact ? "true" : undefined}
          aria-expanded={canReact ? showReactions : undefined}
          className={cn(
            shown.length > 0 && "ttm-chat-bubble--reacted",
            "ttm-chat-bubble relative rounded-[1.4rem] text-[15px] leading-relaxed touch-pan-y cursor-grab active:cursor-grabbing",
            isMe ? "ttm-chat-bubble--me rounded-br-md text-white" : "ttm-chat-bubble--them rounded-bl-md",
            arriveSurge && "ttm-chat-bubble--surge",
            highSync && !isMe && "shadow-[0_16px_48px_-28px_rgba(180,195,255,0.25)]"
          )}
        >
          <p className="whitespace-pre-wrap break-words select-none">{msg.text}</p>
          <span className="ttm-chat-bubble__time tabular-nums">{time}</span>
          {shown.length > 0 && (
            <span className={cn("ttm-chat-reactions", isMe ? "ttm-chat-reactions--me" : "ttm-chat-reactions--them")} data-testid="message-reactions">
              {shown.map((r, i) => (
                <span key={i}>{r}</span>
              ))}
            </span>
          )}
        </motion.div>

        {isMe && (
          <motion.span
            aria-hidden
            className="shrink-0 text-muted-foreground"
            animate={{ opacity: replyArmed ? 1 : 0, scale: replyArmed ? 1 : 0.85 }}
            transition={{ duration: 0.12 }}
          >
            <svg className="w-4 h-4 scale-x-[-1]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
              />
            </svg>
          </motion.span>
        )}
      </div>

      {/* Read receipts are not shown: the server does not track read state (the old ticks flipped to "read" on a timer). */}

      <AnimatePresence>
        {showReactions && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 2 }}
            className="ttm-chat-react-bar"
            role="group"
            aria-label={labels.chatReact}
            data-testid="reaction-bar"
          >
            {MESSAGE_REACTIONS.map((emoji) => {
              const picked = reactions?.mine === emoji
              return (
                <button
                  key={emoji}
                  type="button"
                  // The same reaction again removes it.
                  onClick={() => onPickReaction?.(picked ? null : emoji)}
                  className={cn("ttm-chat-react-bar__btn", picked && "is-picked")}
                  aria-pressed={picked}
                  aria-label={`${labels.chatReact} ${emoji}`}
                >
                  {emoji}
                </button>
              )
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

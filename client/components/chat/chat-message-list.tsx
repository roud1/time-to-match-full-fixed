"use client"

import { useEffect, useMemo, useState } from "react"
import type { ChatMessage } from "@/client/lib/social-store"
import type { Locale } from "@/client/lib/i18n"
import type { SyncTier } from "@/client/lib/sync-system"
import { formatChatMessageTime } from "@/client/lib/format-chat-time"
import { ChatMessageBubble } from "@/client/components/chat/chat-message-bubble"

type Labels = {
  chatDelivered: string
  chatRead: string
  chatReply: string
  chatReact: string
}

export function ChatMessageList({
  messages,
  locale,
  labels,
  syncTier,
  highlightLatest,
  onReplyTo,
  onReact,
}: {
  messages: ChatMessage[]
  locale: Locale
  labels: Labels
  syncTier?: SyncTier
  highlightLatest?: boolean
  onReplyTo: (snippet: string) => void
  /** Put (null = remove) my reaction on the other person's message; absent = no reactions. */
  onReact?: (messageId: string, emoji: string | null) => void
}) {
  // One reaction bar at a time; a tap anywhere outside the message closes it.
  const [pickerFor, setPickerFor] = useState<string | null>(null)
  useEffect(() => {
    if (!pickerFor) return
    const close = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.("[data-react-zone]")) setPickerFor(null)
    }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [pickerFor])
  const lastOwnId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].from === "me") return messages[i].id
    }
    return null as string | null
  }, [messages])

  // No read state on the server → no fake "read" ticks.
  const receipt = "delivered" as const

  const lastId = messages[messages.length - 1]?.id

  return (
    <div className="ttm-chat-messages">
      {messages.map((msg, index) => {
        if (msg.from === "system") {
          return (
            <p
              key={msg.id}
              className="ttm-chat-system-message rounded-xl border border-amber-500/20 bg-amber-500/[0.08] px-3 py-2 text-center text-[10px] sm:text-[11px] font-light text-amber-100/90 leading-snug"
              role="status"
            >
              {msg.text}
            </p>
          )
        }
        const isMe = msg.from === "me"
        const time = formatChatMessageTime(msg.at, locale)
        const isLatest = msg.id === lastId
        return (
          <ChatMessageBubble
            key={msg.id}
            msg={msg}
            isMe={isMe}
            index={index}
            syncTier={syncTier}
            arriveSurge={highlightLatest && isLatest}
            showOwnReceipt={isMe && msg.id === lastOwnId}
            receiptState={receipt}
            time={time}
            reactions={msg.reactions}
            pickerOpen={pickerFor === msg.id}
            onTogglePicker={onReact ? () => setPickerFor((cur) => (cur === msg.id ? null : msg.id)) : undefined}
            onPickReaction={
              onReact
                ? (emoji) => {
                    setPickerFor(null)
                    onReact(msg.id, emoji)
                  }
                : undefined
            }
            onReply={() => onReplyTo(msg.text.slice(0, 120))}
            labels={labels}
          />
        )
      })}
    </div>
  )
}

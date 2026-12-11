"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useI18n } from "@/client/lib/i18n"
import {
  appendSystemMessage,
  appendServerMessage,
  deleteChatThread,
  threadActivityAt,
  getChatsWithServerSync,
  loadServerMessagesForProfile,
  pollServerMessagesForProfile,
  sendChatMessage,
  getProfileById,
  type ChatThread,
} from "@/client/lib/social-store"
import { reportMessageSent, bondFromPayload, patchMatchInCache } from "@/client/lib/match-bond-client"
import { MATCHES_QUERY_KEY, useInvalidateMatches, useMatches } from "@/client/hooks/use-matches"
import { matchQueryKey, patchMatchQueryCache } from "@/client/hooks/use-match"
import { applyGamificationSnapshot } from "@/client/lib/gamification/apply-snapshot"
import { useChatMatchExpiry } from "@/client/hooks/use-chat-match-expiry"
import { useQueryClient } from "@tanstack/react-query"
import type { MatchDto, MessageSentResponse } from "@/server/matches/types"
import { markThreadSeen } from "@/client/lib/chat-thread-seen"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { discoverIdToNumeric } from "@/client/lib/discover/map-profile"
import { profileFromServerMatch } from "@/client/lib/matches/map-chat"
import { ChatInboxScreen } from "@/client/components/chat/chat-inbox-screen"
import { ChatRoomScreen } from "@/client/components/chat/chat-room-screen"
import { PulseChatRoom } from "@/client/components/chat/pulse-chat-room"
import { ChatDesktopShell } from "@/client/components/chat/chat-desktop-shell"
import { ChatThreadTransition } from "@/client/components/mobile/app-tab-transition"
import { useTrustSafetyVersion } from "@/client/hooks/use-trust-safety-version"
import { isProfileBlocked, isProfileMuted } from "@/client/lib/trust-safety-store"
import { trackEvent } from "@/client/lib/analytics-client"
import { trackFunnelOnce } from "@/client/lib/analytics-funnel"
import { getConnectionMemories } from "@/client/lib/connection-store"
import { useProfileLife } from "@/client/hooks/use-profile-life"
import { useDesktopAppNav } from "@/client/hooks/use-desktop-app-nav"
import { isPulseProfileId } from "@/client/lib/pulse/constants"
import { getPulseThread, subscribePulseChat } from "@/client/lib/pulse/chat-store"
import { useMatchPresence } from "@/client/hooks/use-match-presence"
import { isSocketRealtimeConfigured } from "@/client/lib/realtime/client"
import { useSocketChat } from "@/client/lib/realtime/socket/use-socket-chat"
import type { ChatRealtimeProps } from "@/client/hooks/use-chat-realtime"
import type { GamificationSnapshot } from "@/server/gamification/types"
import { cn } from "@/client/lib/utils"

/** How often an open chat checks for new messages when no socket is configured. */
const CHAT_POLL_MS = 3000

function parseWithParam(withParam: string | null): number | null {
  if (!withParam) return null
  const id = Number.parseInt(withParam, 10)
  return Number.isFinite(id) && id > 0 ? id : null
}

function ChatDesktopPlaceholder({ title, body }: { title: string; body: string }) {
  return (
    <div className="ttm-chat-desktop-placeholder" role="status">
      <p className="ttm-chat-desktop-placeholder__title">{title}</p>
      <p className="ttm-chat-desktop-placeholder__body">{body}</p>
    </div>
  )
}

export function ChatPanel() {
  const { t, locale, location } = useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const withParam = searchParams.get("with")
  const trustV = useTrustSafetyVersion()
  const isDesktop = useDesktopAppNav()
  const [threads, setThreads] = useState<ChatThread[]>([])
  const [pulseThread, setPulseThread] = useState<ChatThread | null>(null)
  const [listReady, setListReady] = useState(false)
  const [draft, setDraft] = useState("")
  const [sendError, setSendError] = useState<string | null>(null)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const { data: serverMatches } = useMatches()

  const presenceEntries = useMemo(
    () =>
      (serverMatches ?? []).map((m) => ({
        peerUserId: m.peerUserId,
        matchId: m.id,
      })),
    [serverMatches]
  )
  const onlineByUserId = useMatchPresence(presenceEntries)

  const activeId = useMemo(() => parseWithParam(withParam), [withParam])
  const isPulseActive = activeId != null && isPulseProfileId(activeId)

  // Opening a conversation adds a history entry, so the system Back button (Android app, browser)
  // returns to the chat list instead of leaving the app; the in-app back arrow goes back the same way.
  const openedWithPush = useRef(false)
  const setActiveChat = useCallback(
    (id: number | null) => {
      if (id == null) {
        if (openedWithPush.current) {
          openedWithPush.current = false
          router.back()
          return
        }
        router.replace("/app?tab=chat")
        return
      }
      if (activeId == null) {
        openedWithPush.current = true
        router.push(`/app?tab=chat&with=${id}`)
        return
      }
      router.replace(`/app?tab=chat&with=${id}`)
    },
    [router, activeId]
  )

  const refreshPulse = useCallback(() => {
    setPulseThread(getPulseThread(t("pulseWelcome")))
  }, [t])

  const refresh = useCallback(() => {
    void getChatsWithServerSync(locale, location.position).then((next) => {
      setThreads(next)
      setListReady(true)
    })
    refreshPulse()
  }, [locale, location.position, refreshPulse])

  useEffect(() => {
    setListReady(false)
    refresh()
  }, [refresh])

  useEffect(() => {
    const onSocial = () => refresh()
    window.addEventListener("ttm-social-updated", onSocial)
    return () => window.removeEventListener("ttm-social-updated", onSocial)
  }, [refresh])

  useEffect(() => subscribePulseChat(refreshPulse), [refreshPulse])

  const visibleThreads = useMemo(
    () => threads.filter((th) => !isProfileBlocked(th.profileId)),
    [threads, trustV]
  )

  useEffect(() => {
    if (activeId != null && !isPulseProfileId(activeId) && isProfileBlocked(activeId)) {
      setActiveChat(null)
    }
  }, [activeId, trustV, setActiveChat])

  const resolveProfile = useCallback(
    (profileId: number): SwipeProfile | undefined => {
      const demo = getProfileById(profileId, locale, location.position)
      if (demo) return demo
      const match = serverMatches?.find((m) => discoverIdToNumeric(m.peerUserId) === profileId)
      return match ? profileFromServerMatch(match) : undefined
    },
    [locale, location.position, serverMatches]
  )

  const profileMap = useMemo(() => {
    const m = new Map<number, SwipeProfile>()
    for (const th of visibleThreads) {
      const p = resolveProfile(th.profileId)
      if (p) m.set(th.profileId, p)
    }
    return m
  }, [visibleThreads, resolveProfile])

  const activeProfile = activeId != null ? resolveProfile(activeId) : undefined

  // A link to a chat that no longer exists (expired match, old notification): go back to the list
  // instead of showing it without the header and tab bar.
  useEffect(() => {
    if (activeId == null || isPulseActive || activeProfile || !listReady || serverMatches === undefined) return
    setActiveChat(null)
  }, [activeId, isPulseActive, activeProfile, listReady, serverMatches, setActiveChat])
  const activeThread = isPulseActive
    ? pulseThread
    : threads.find((th) => th.profileId === activeId)
  const matchExpiry = useChatMatchExpiry(isPulseActive ? null : activeId)
  const queryClient = useQueryClient()
  const invalidateMatches = useInvalidateMatches()

  const activePeerUserId = useMemo(() => {
    if (activeId == null) return null
    const match = serverMatches?.find((m) => discoverIdToNumeric(m.peerUserId) === activeId)
    return match?.peerUserId ?? null
  }, [activeId, serverMatches])

  const socketChat = useSocketChat(
    isSocketRealtimeConfigured() ? (matchExpiry?.matchId ?? null) : null,
    {
      peerUserId: activePeerUserId,
      onMessage: (msg) => {
        if (activeId == null || isPulseActive || msg.from !== "them") return
        if (
          appendServerMessage(
            activeId,
            { id: msg.id, from: "them", text: msg.text, at: msg.at },
            locale,
            location.position
          )
        ) {
          refresh()
        }
      },
    }
  )

  const socketRealtime: ChatRealtimeProps | undefined = isSocketRealtimeConfigured()
    ? {
        partnerTyping: socketChat.partnerTyping,
        partnerOnline: socketChat.isPartnerOnline,
        reportDraftChange: socketChat.reportDraftChange,
        reportStoppedTyping: socketChat.reportStoppedTyping,
      }
    : undefined

  useEffect(() => {
    if (activeId == null || isPulseProfileId(activeId)) return
    let cancelled = false
    setMessagesLoading(true)
    void loadServerMessagesForProfile(activeId, locale, location.position)
      .then((thread) => {
        if (cancelled) return
        if (thread) {
          setThreads((prev) => {
            const rest = prev.filter((t) => t.profileId !== activeId)
            return [...rest, thread].sort((a, b) => b.updatedAt - a.updatedAt)
          })
        }
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeId, locale, location.position])

  // Without a socket, nothing pushes new messages to an open chat: check every few seconds
  // while the page is visible (the thread only re-renders when something changed).
  useEffect(() => {
    if (activeId == null || isPulseProfileId(activeId) || isSocketRealtimeConfigured()) return
    let cancelled = false
    let busy = false
    const tick = async () => {
      if (busy || document.visibilityState !== "visible") return
      busy = true
      try {
        const thread = await pollServerMessagesForProfile(activeId, locale, location.position)
        if (!cancelled && thread) {
          setThreads((prev) => {
            const rest = prev.filter((t) => t.profileId !== activeId)
            return [...rest, thread].sort((a, b) => b.updatedAt - a.updatedAt)
          })
        }
      } finally {
        busy = false
      }
    }
    const id = window.setInterval(() => void tick(), CHAT_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      window.clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [activeId, locale, location.position])

  const inboxLabels = {
    title: t("tabChat"),
    subtitle: t("chatSubtitle"),
    empty: t("chatEmpty"),
    emptyTitle: t("chatEmptyNoMatchesTitle"),
    emptyBody: t("chatEmptyNoMatchesBody"),
    emptyCta: t("chatEmptyNoMatchesCta"),
    urgency: t("chatUrgencyLine"),
    reconnect: t("chatReconnectHint"),
    unread: t("chatUnread"),
    memoryTitle: t("connectionMemoryTitle"),
    memoryDays: (days: number) => t("connectionMemoryDays").replace("{days}", String(days)),
    memoryFaded: t("connectionMemoryFaded"),
    memoryExpired: t("connectionMemoryExpired"),
  }

  const roomLabels = {
    back: t("chatBack"),
    typing: t("chatTyping"),
    online: t("chatOnline"),
    lastSeen: t("chatLastSeen"),
    reconnect: t("chatReconnectHint"),
    safetyAria: t("trustSafetyOpenAria"),
    composerMutedHint: t("trustComposerMutedHint"),
    bubble: {
      chatDelivered: t("chatDelivered"),
      chatRead: t("chatRead"),
      chatReply: t("chatReply"),
      chatReact: t("chatReact"),
    },
    composer: {
      placeholder: t("chatPlaceholder"),
      send: t("chatSend"),
      voiceHint: t("chatVoiceHint"),
      voiceDemo: t("chatVoiceDemo"),
      attach: t("chatAttach"),
      mediaDemo: t("chatMediaDemo"),
      voiceDuration: t("chatVoiceDuration"),
      replyingTo: t("chatReplyingTo"),
      cancelReply: t("chatCancelReply"),
    },
  }

  const applyBondPayload = useCallback(
    (payload: MessageSentResponse, matchId: string) => {
      if (payload.prolonged && payload.newExpiresAt && matchExpiry) {
        matchExpiry.applyFreeze({
          expiresAt: payload.newExpiresAt,
          isFrozen: matchExpiry.isFrozen,
          matchId,
        })
      }

      // The extension notice is written in the reader's language; the server's text is a fallback.
      const systemText = payload.prolonged
        ? t("bondProlongToast").replace("{hours}", String(payload.addedHours ?? 6))
        : (payload.systemMessage ?? null)
      if (systemText && activeId != null) {
        appendSystemMessage(activeId, systemText, locale, location.position)
        refresh()
      }

      queryClient.setQueryData<MatchDto[]>(MATCHES_QUERY_KEY, (prev) => {
        if (!prev?.length) return prev
        const bond = bondFromPayload(payload)
        return patchMatchInCache(prev, matchId, {
          bond,
          ...(payload.newExpiresAt ? { expiresAt: payload.newExpiresAt } : {}),
        })
      })
      patchMatchQueryCache(queryClient, matchId, {
        bond: bondFromPayload(payload),
        ...(payload.newExpiresAt ? { expiresAt: payload.newExpiresAt } : {}),
      })
      void queryClient.invalidateQueries({ queryKey: matchQueryKey(matchId) })
      void invalidateMatches()
      applyGamificationSnapshot(queryClient, payload.gamification)
    },
    [activeId, invalidateMatches, locale, location.position, matchExpiry, queryClient, refresh, t]
  )

  const sendText = (text: string) => {
    // No "sending" lock: the message shows at once and the next one can follow straight away.
    if (activeId == null || isPulseProfileId(activeId) || !text.trim()) return
    const body = text.trim()
    setSendError(null)

    const finishSocketSend = async () => {
      const ack = await socketChat.sendMessage(body)
      if (!ack.ok) {
        setSendError(ack.message ?? ack.code)
        return
      }
      if (ack.message) {
        appendServerMessage(
          activeId,
          {
            id: ack.message.id,
            from: "me",
            text: ack.message.body,
            at: new Date(ack.message.createdAt).getTime(),
          },
          locale,
          location.position
        )
        refresh()
      }
      if (ack.bond && matchExpiry?.matchId) {
        applyBondPayload(
          {
            prolonged: ack.bond.prolonged,
            newExpiresAt: ack.bond.newExpiresAt,
            bondLevel: ack.bond.bondLevel,
            totalMessages: ack.bond.totalMessages,
            bondProgress: ack.bond.bondProgress,
            prolongCount: ack.bond.prolongCount,
            messagesUntilNext: ack.bond.messagesUntilNext,
            addedHours: ack.bond.addedHours,
            systemMessage: ack.bond.systemMessage,
            gamification: ack.gamification as GamificationSnapshot | undefined,
          },
          matchExpiry.matchId
        )
      } else if (ack.gamification) {
        applyGamificationSnapshot(queryClient, ack.gamification as GamificationSnapshot)
      }
      trackEvent("message_sent")
      trackFunnelOnce("first_message")
    }

    if (isSocketRealtimeConfigured() && matchExpiry?.matchId && socketChat.connected) {
      void finishSocketSend()
      return
    }

    void sendChatMessage(activeId, body, locale, location.position).then(async (result) => {
      refresh()

      if (result.mode === "error") {
        setSendError(result.reason)
        return
      }

      if (result.mode === "local") {
        const bondResult = await reportMessageSent(activeId)
        if (bondResult.ok) {
          applyBondPayload(bondResult.payload, bondResult.matchId)
        }
        trackEvent("message_sent")
        trackFunnelOnce("first_message")
        return
      }

      applyBondPayload(result.payload, result.matchId)
      trackEvent("message_sent")
      trackFunnelOnce("first_message")
    })
  }

  const handleSend = () => {
    if (!draft.trim() || isPulseActive) return
    const text = draft.trim()
    setDraft("")
    sendText(text)
  }

  const handleSendIcebreaker = (text: string) => {
    sendText(text)
  }

  const handleOpenThread = (id: number) => {
    if (isPulseProfileId(id)) {
      const th = pulseThread ?? getPulseThread(t("pulseWelcome"))
      markThreadSeen(id, th.updatedAt)
      setActiveChat(id)
      setDraft("")
      refreshPulse()
      return
    }
    const th = visibleThreads.find((x) => x.profileId === id)
    if (th) markThreadSeen(id, th.updatedAt)
    setActiveChat(id)
    setDraft("")
  }

  const handleDeleteThread = (profileId: number) => {
    const th = threads.find((x) => x.profileId === profileId)
    if (!deleteChatThread(profileId, th ? threadActivityAt(th) : 0)) return
    refresh()
    if (activeId === profileId) setActiveChat(null)
  }

  const profileLife = useProfileLife()
  const connectionsPaused =
    profileLife?.state === "sleeping" || profileLife?.state === "archived"

  const pausedBanner =
    connectionsPaused && profileLife ? (
      <div className="ttm-surface-tile mb-2 max-w-lg mx-auto w-full px-3 sm:px-4 rounded-2xl py-3 shrink-0">
        <p className="text-[10px] uppercase tracking-[0.2em] text-[var(--tile-text-muted)] mb-1 font-medium">
          {t("syncLabel")}
        </p>
        <p className="text-[11px] sm:text-xs text-[var(--tile-text)] font-normal leading-relaxed">
          {profileLife.state === "sleeping" ? t("lifeSleepingBody") : t("lifeArchivedBody")}
        </p>
      </div>
    ) : null

  const inbox = (
    <ChatInboxScreen
      threads={visibleThreads}
      connectionsPaused={connectionsPaused}
      locale={locale}
      profilesByThread={profileMap}
      loading={!listReady}
      memories={getConnectionMemories()}
      variant={isDesktop ? "sidebar" : "page"}
      activeProfileId={isDesktop ? activeId : null}
      pulseThread={pulseThread}
      onOpen={handleOpenThread}
      onDeleteThread={handleDeleteThread}
      labels={inboxLabels}
      onlineByUserId={onlineByUserId}
    />
  )

  const pulseRoom =
    isPulseActive && activeProfile && activeThread ? (
      <PulseChatRoom
        profile={activeProfile}
        thread={activeThread}
        onBack={() => setActiveChat(null)}
        showBack={!isDesktop}
        layout={isDesktop ? "embedded" : "fullscreen"}
        draft={draft}
        onDraftChange={setDraft}
        labels={roomLabels}
      />
    ) : null

  const room =
    !isPulseActive && activeId != null && activeProfile && activeThread ? (
      <ChatRoomScreen
        profile={activeProfile}
        thread={activeThread}
        onBack={() => setActiveChat(null)}
        showBack={!isDesktop}
        layout={isDesktop ? "embedded" : "fullscreen"}
        draft={draft}
        onDraftChange={setDraft}
        onSend={handleSend}
        onSendText={handleSendIcebreaker}
        composerMuted={isProfileMuted(activeId)}
        labels={roomLabels}
        realtime={socketRealtime}
      />
    ) : null

  const roomWithStatus =
    room && sendError ? (
      <div className="flex flex-col min-h-0 flex-1">
        <p className="text-xs text-destructive text-center py-2 px-4 shrink-0" role="alert">
          {sendError}
        </p>
        {room}
      </div>
    ) : (
      room
    )

  const activeRoom = pulseRoom ?? roomWithStatus

  if (isDesktop) {
    return (
      <div className={cn(connectionsPaused && "ttm-chat-life-sleeping", "ttm-chat-page")}>
        {pausedBanner}
        <ChatDesktopShell
          list={inbox}
          main={
            activeRoom ?? (
              <ChatDesktopPlaceholder
                title={t("chatDesktopPickTitle")}
                body={t("chatDesktopPickBody")}
              />
            )
          }
        />
      </div>
    )
  }

  if (activeId != null && activeProfile && !activeThread && !isPulseActive) {
    if (messagesLoading) {
      return (
        <div className="ttm-page ttm-page--app max-w-lg mx-auto px-6 py-16 text-center">
          <p className="text-sm text-muted-foreground font-normal">{t("chatTyping")}</p>
        </div>
      )
    }
    return (
      <div className="ttm-page ttm-page--app max-w-lg mx-auto px-6 py-16 text-center">
        <p className="text-sm text-muted-foreground font-normal">{t("chatEmpty")}</p>
        <button
          type="button"
          className="mt-4 text-sm text-primary font-medium"
          onClick={() => setActiveChat(null)}
        >
          {t("chatBack")}
        </button>
      </div>
    )
  }

  if (activeId != null && activeProfile && activeThread) {
    return (
      <ChatThreadTransition open>
        {isPulseActive ? (
          <PulseChatRoom
            profile={activeProfile}
            thread={activeThread}
            onBack={() => setActiveChat(null)}
            draft={draft}
            onDraftChange={setDraft}
            labels={roomLabels}
          />
        ) : (
          <ChatRoomScreen
            profile={activeProfile}
            thread={activeThread}
            onBack={() => setActiveChat(null)}
            draft={draft}
            onDraftChange={setDraft}
            onSend={handleSend}
            onSendText={handleSendIcebreaker}
            composerMuted={isProfileMuted(activeId)}
            labels={roomLabels}
            realtime={socketRealtime}
          />
        )}
      </ChatThreadTransition>
    )
  }

  return (
    <div className={cn(connectionsPaused && "ttm-chat-life-sleeping")}>
      {pausedBanner}
      {inbox}
    </div>
  )
}

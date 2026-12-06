"use client"

import { useState } from "react"
import { Menu as MenuIcon, Sparkles, X as CloseIcon } from "lucide-react"
import { AppAiConnection } from "@/client/components/chat/app-ai-connection"
import { useMatchForProfile } from "@/client/hooks/use-matches"
import { useI18n } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { ChatProfileAvatar } from "@/client/components/chat/chat-profile-avatar"
import { ChatHeaderSyncBlock } from "@/client/components/chat/chat-header-sync-block"
import type { RelationshipPersonality } from "@/client/lib/relationship-identity/types"
import type { SyncMetrics } from "@/client/lib/sync-system"
import { BondMeter } from "@/client/components/chat/bond-meter"
import { ChatSandTimer } from "@/client/components/chat/chat-sand-timer"
import { ChatMatchExpiryBar } from "@/client/components/chat/chat-match-expiry-bar"
import { RelationshipStateBadge } from "@/client/components/growth/relationship-state-badge"
import { EmotionalPresenceBadge } from "@/client/components/world/emotional-presence-badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/client/components/ui/tooltip"
import type { useConnectionLive } from "@/client/hooks/use-connection-live"
import type { useConnectionAnalysis } from "@/client/hooks/use-connection-analysis"
import type { useMatchBond } from "@/client/hooks/use-match-bond"
import type { useEmotionalPresenceSystem } from "@/client/hooks/use-emotional-presence-system"
import type { EmotionalPresence } from "@/client/lib/chat-presence"
import { cn } from "@/client/lib/utils"

type ConnectionView = NonNullable<ReturnType<typeof useConnectionLive>>
type Analysis = ReturnType<typeof useConnectionAnalysis>["analysis"]
type Bond = ReturnType<typeof useMatchBond>
type PresenceSystem = ReturnType<typeof useEmotionalPresenceSystem>

export type ChatRoomHeaderProps = {
  profile: SwipeProfile
  labels: { back: string; safetyAria: string }
  statusLine: string
  showTyping: boolean
  isReachable: boolean
  emotionalPresence: EmotionalPresence | null
  presenceSystem: PresenceSystem
  syncMetrics: SyncMetrics | null | undefined
  aiEnhanced: boolean
  syncSurge: boolean
  relationshipPersonality?: RelationshipPersonality
  evolutionProgress?: number
  connectionView: ConnectionView | null
  analysis: Analysis
  bond: Bond
  shareMoment: unknown
  onBack: () => void
  showBack?: boolean
  compact?: boolean
  partnerOnline?: boolean
  showAnalyzing?: boolean
  onOpenProfile: () => void
  onOpenSafety: () => void
  onOpenShare: () => void
  onOpenSyncStats?: () => void
  reduceMotion: boolean | null
}

export function ChatRoomHeader({
  profile,
  labels,
  statusLine,
  showTyping,
  isReachable,
  emotionalPresence,
  presenceSystem,
  syncMetrics,
  aiEnhanced,
  syncSurge,
  relationshipPersonality,
  evolutionProgress,
  connectionView,
  analysis,
  bond,
  shareMoment,
  onBack,
  showBack = true,
  compact = false,
  partnerOnline = false,
  showAnalyzing = false,
  onOpenProfile,
  onOpenSafety,
  onOpenShare,
  onOpenSyncStats,
  reduceMotion,
}: ChatRoomHeaderProps) {
  const { t } = useI18n()
  const showPresenceBadge = !showTyping && Boolean(emotionalPresence)
  const showStatusText = showTyping || !showPresenceBadge
  const [menuOpen, setMenuOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const serverMatch = useMatchForProfile(profile.id)

  return (
    <header
      className={cn("ttm-chat-room-header", compact && "ttm-chat-room-header--compact")}
      data-menu={menuOpen ? "open" : "closed"}
    >
      <div className="ttm-chat-room-header__row">
        <div className="ttm-chat-room-header__lead">
          {showBack ? (
            <button
              type="button"
              onClick={onBack}
              className="ttm-chat-room-header__icon-btn"
              aria-label={labels.back}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenProfile}
            className="ttm-chat-room-header__profile touch-manipulation"
            aria-label={t("swipeProfileOpenAria")}
          >
            <ChatProfileAvatar
              src={profile.image}
              name={profile.name}
              size="sm"
              showOnline={!presenceSystem}
              emotionalPresence={emotionalPresence}
              resonance={presenceSystem?.resonance ?? null}
              sharedPresence={presenceSystem?.shared.active}
              syncMetrics={syncMetrics}
              aiBoost={aiEnhanced}
              syncSurge={syncSurge}
              relationshipPersonality={relationshipPersonality}
              evolutionProgress={evolutionProgress}
            />
            <div className="ttm-chat-room-header__identity min-w-0">
              <p className="ttm-chat-room-header__name kr-sky-display">
                <span className="truncate">{profile.name}</span>
                {profile.age > 0 && (
                  <span className="ttm-chat-room-header__age">, {profile.age}</span>
                )}
              </p>
              {(() => {
                // Server matches carry "—" placeholders for unknown city / distance: show only real values.
                const city = profile.location && profile.location !== "—" ? profile.location : ""
                const dist = profile.distance && profile.distance !== "—" ? profile.distance : ""
                if (!city && !dist) return null
                return (
                  <p className="ttm-chat-room-header__city">
                    {city}
                    {city && dist ? <span className="ttm-chat-room-header__distance"> · {dist}</span> : dist}
                  </p>
                )
              })()}
            </div>
          </button>
        </div>

        {/* App only (html[data-lv]): AI + burger that opens the SYNC panel. */}
        <div className="ttm-chat-room-header__app-actions">
          <button
            type="button"
            className="ttm-chat-room-header__ai"
            aria-label="AI Connection"
            onClick={() => setAiOpen(true)}
          >
            <Sparkles className="h-5 w-5" aria-hidden />
          </button>
          <button
            type="button"
            className="ttm-chat-room-header__burger"
            aria-expanded={menuOpen}
            aria-label={t("chatHeaderMenuAria")}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <CloseIcon className="h-5 w-5" aria-hidden /> : <MenuIcon className="h-5 w-5" aria-hidden />}
          </button>
        </div>

        {/* App only: the match timer and "freeze" get their own row under the name (they used to
            float over the back button and the avatar). */}
        <div className="ttm-chat-room-header__expiry-row">
          <ChatMatchExpiryBar
            profileId={profile.id}
            compact
            variant="header"
            className="ttm-chat-room-header__expiry-inline"
          />
        </div>

        <div className="ttm-chat-room-header__rail">
          <div className="ttm-chat-room-header__toolbar">
            <ChatHeaderSyncBlock
              syncMetrics={syncMetrics}
              analysis={analysis}
              syncSurge={syncSurge}
              compact={compact}
              showMeta
              onOpen={onOpenSyncStats}
            />
            <ChatMatchExpiryBar
              profileId={profile.id}
              compact
              variant="header"
              className="ttm-chat-room-header__expiry"
            />
          </div>

          {connectionView && !compact && (
            <RelationshipStateBadge
              view={connectionView}
              analysis={analysis}
              className="hidden xl:inline-flex shrink-0 self-center"
            />
          )}

          {!compact && (
            <button
              type="button"
              disabled={!shareMoment}
              onClick={onOpenShare}
              className="ttm-chat-room-header__icon-btn hidden sm:inline-flex self-center"
              aria-label={t("shareMomentCta")}
            >
              <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                />
              </svg>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSafety}
            className="ttm-chat-room-header__icon-btn self-center"
            aria-label={labels.safetyAria}
          >
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
              />
            </svg>
          </button>
        </div>
      </div>

      <div
        className={cn(
          "ttm-chat-room-header__foot",
          showBack && "ttm-chat-room-header__foot--indented"
        )}
      >
        <BondMeter bond={bond} className="ttm-chat-room-header__bond" />
        <ChatSandTimer profileId={profile.id} bond={bond} />
        {showAnalyzing && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-0.5 text-[10px] font-extralight text-indigo-100/90 shrink-0">
            {!reduceMotion && (
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse" aria-hidden />
            )}
            {t("chatConnectionAnalyzing")}
          </span>
        )}
        {(showTyping || showPresenceBadge || showStatusText) && (
          <p
            className={cn(
              "ttm-chat-room-header__status",
              isReachable ? "ttm-chat-room-header__status--live" : "ttm-chat-room-header__status--muted"
            )}
          >
            {showPresenceBadge && emotionalPresence && (
              <EmotionalPresenceBadge presence={emotionalPresence} compact className="shrink-0" />
            )}
            {showTyping && (
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                {!reduceMotion && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-30" />
                )}
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-indigo-400/90" />
              </span>
            )}
            {showStatusText && partnerOnline && !showTyping ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="truncate cursor-default">{statusLine}</span>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-[#0a0a10] text-white/90 border border-white/10">
                  {t("chatOnlineTooltip")}
                </TooltipContent>
              </Tooltip>
            ) : (
              showStatusText && <span className="truncate">{statusLine}</span>
            )}
          </p>
        )}
      </div>
      {aiOpen && (
        <AppAiConnection
          matchId={serverMatch?.id ?? null}
          peerName={profile.name}
          totalMessages={serverMatch?.bond.totalMessages ?? 0}
          onClose={() => setAiOpen(false)}
        />
      )}
    </header>
  )
}

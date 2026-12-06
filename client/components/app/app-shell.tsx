"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useRouter, useSearchParams } from "next/navigation"
import { BottomNavBar } from "@/client/components/app/bottom-nav-bar"
import { useDockLink, type AppTab } from "@/client/components/app/bottom-nav"
import { DiscoverPanel } from "@/client/components/app/discover-panel"
import { Logo } from "@/client/components/logo"
import { ActivityFeedProvider, useActivityFeed } from "@/client/components/activity/activity-feed-context"
import { ActivityAppChrome } from "@/client/components/activity/activity-app-chrome"
import { LevelBadge } from "@/client/components/gamification/level-badge"
import { useUser } from "@/client/hooks/use-user"
import { ThemeToggle } from "@/client/components/theme/theme-toggle"
import { PremiumUpgradeProvider } from "@/client/components/premium/premium-upgrade-context"
import { ConnectionExtensionToastStack } from "@/client/components/connection/connection-extension-toast"
import { PremiumUpgradeSheet } from "@/client/components/premium/premium-upgrade-sheet"
import { PaywallModal } from "@/client/components/premium/paywall-modal"
import { PremiumBadgeLink } from "@/client/components/premium/premium-badge"
import { AppTabTransition } from "@/client/components/mobile/app-tab-transition"
import { useI18n } from "@/client/lib/i18n"
import { fetchMe, getRecentMe } from "@/client/lib/user/api"
import { getUserProfile, isLoggedIn, isPremiumActive } from "@/client/lib/user-profile"
import { cn } from "@/client/lib/utils"
import { recordProfileActivity } from "@/client/lib/profile-life-store"
import { useGrowthSession } from "@/client/hooks/use-growth-session"
import { useConnectionCloudSync } from "@/client/hooks/use-connection-cloud-sync"
import { EmotionalWorldRoot } from "@/client/components/world/emotional-world-root"
import { useEvolutionEventScanner } from "@/client/hooks/use-evolution-event-scanner"
import { useEmotionalRealityExpansion } from "@/client/hooks/use-emotional-reality-expansion"
import { useEnergyFeed } from "@/client/hooks/use-energy-feed"
import { pickPlatformInsight } from "@/client/lib/product-platform-insight"
import { GeolocationBootstrap } from "@/client/components/geolocation-bootstrap"
import { LocationBanner } from "@/client/components/location-control"
import { DesktopAppNav } from "@/client/components/layout/desktop-app-nav"
import { useDesktopAppNav } from "@/client/hooks/use-desktop-app-nav"
import { isEmotionalOsEnabled } from "@/client/lib/feature-flags"
import { useLuviaUi } from "@/client/hooks/use-ttm-app"
import { Heart } from "lucide-react"
import { SensitiveConsentGate } from "@/client/components/app/sensitive-consent-gate"
import { SkyGreeting } from "@/client/components/app/sky-greeting"
import { KairoMark } from "@/client/components/brand/kairo-mark"
import { fetchSubscriptionSummary } from "@/client/lib/monetization/api"
import { NotifyBadge } from "@/client/components/ui/notify-badge"

// The feed tab ships with the page; the other tabs load on demand (and are warmed up once the
// browser is idle, so switching stays instant). Components behind the emotional-OS flag (off in
// production) load only when it is on.
const loadLikesPanel = () => import("@/client/components/app/likes-panel")
const loadChatPanel = () => import("@/client/components/app/chat-panel")
const loadMapPanel = () => import("@/client/components/app/map-panel")
const LikesPanel = dynamic(() => loadLikesPanel().then((m) => m.LikesPanel))
const ChatPanel = dynamic(() => loadChatPanel().then((m) => m.ChatPanel))
const MapPanel = dynamic(() => loadMapPanel().then((m) => m.MapPanel))
const DailyReturnBanner = dynamic(() =>
  import("@/client/components/growth/daily-return-banner").then((m) => m.DailyReturnBanner)
)
const EmotionalRetentionStrip = dynamic(() =>
  import("@/client/components/network/emotional-retention-strip").then((m) => m.EmotionalRetentionStrip)
)
const EvolutionEventCelebration = dynamic(() =>
  import("@/client/components/network/evolution-event-celebration").then((m) => m.EvolutionEventCelebration)
)
const PresencePlatformAmbient = dynamic(() =>
  import("@/client/components/presence/presence-platform-ambient").then((m) => m.PresencePlatformAmbient)
)
const PlatformSoulField = dynamic(() =>
  import("@/client/components/reality-expansion/platform-soul-field").then((m) => m.PlatformSoulField)
)
const PlatformInsightWhisper = dynamic(() =>
  import("@/client/components/product/platform-insight-whisper").then((m) => m.PlatformInsightWhisper)
)

/** Fetch the other tabs' code in the background after the first screen is up. */
function usePreloadTabs() {
  useEffect(() => {
    const warm = () => {
      void loadChatPanel()
      void loadLikesPanel()
      void loadMapPanel()
    }
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(warm, { timeout: 4000 })
      return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(warm, 2500)
    return () => window.clearTimeout(id)
  }, [])
}
import "./kairo-app.css"
import "./kairo-redesign.css"

/** How long a confirmed session lets the feed render before /api/me answers again. */
const RECENT_ME_MAX_AGE_MS = 5 * 60_000

const PAGE_MAX_WIDE = "max-w-[min(1200px,100%)]"
const PAGE_MAX_NARROW = "max-w-lg"

export function AppShell() {
  const { t, locale, location } = useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get("tab")
  const tab: AppTab =
    tabParam === "likes" || tabParam === "chat" || tabParam === "map" ? tabParam : "discover"
  const [ready, setReady] = useState(false)
  const [needsSensitiveConsent, setNeedsSensitiveConsent] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const isDesktopNav = useDesktopAppNav()
  const inApp = useLuviaUi()
  usePreloadTabs()

  useEffect(() => {
    document.documentElement.classList.add("ttm-native-scroll-lock")
    return () => document.documentElement.classList.remove("ttm-native-scroll-lock")
  }, [])

  useEffect(() => {
    const el = document.querySelector(".ttm-native-app__main--scroll")
    if (!el) {
      setScrolled(window.scrollY > 8)
      const onScroll = () => setScrolled(window.scrollY > 8)
      window.addEventListener("scroll", onScroll, { passive: true })
      return () => window.removeEventListener("scroll", onScroll)
    }
    const onScroll = () => setScrolled(el.scrollTop > 8)
    el.addEventListener("scroll", onScroll, { passive: true })
    onScroll()
    return () => el.removeEventListener("scroll", onScroll)
  }, [tab, ready])

  useEffect(() => {
    let cancelled = false

    /** Fast path: back on the feed within a few minutes, the session was just confirmed. */
    function showFrom(me: { id: string; sensitiveDataConsentAt?: string | null }) {
      setReady(true)
      // Server accounts without the explicit Art. 9 consent (created before it existed) are asked once.
      if (me.id !== "local" && !me.sensitiveDataConsentAt) setNeedsSensitiveConsent(true)
    }

    async function init() {
      const recent = getUserProfile() ? getRecentMe(RECENT_ME_MAX_AGE_MS) : null
      if (recent) showFrom(recent)

      const me = await fetchMe()
      if (cancelled) return

      if (!me) {
        router.replace("/login")
        return
      }

      if (!getUserProfile()) {
        router.replace("/register")
        return
      }

      if (me.id === "local" && !isLoggedIn()) {
        router.replace("/login")
        return
      }

      showFrom(me)
      if (me.sensitiveDataConsentAt) setNeedsSensitiveConsent(false)
      recordProfileActivity()
      // Mirror the server subscription into the local cache that paywalls read.
      void fetchSubscriptionSummary()
    }

    void init()
    return () => {
      cancelled = true
    }
  }, [router])

  const [premiumTick, setPremiumTick] = useState(0)
  const { user: meUser } = useUser()
  const { insights, showReturn, acknowledgeReturn } = useGrowthSession()
  useConnectionCloudSync(ready)
  useEvolutionEventScanner(ready)

  useEffect(() => {
    const bump = () => setPremiumTick((x) => x + 1)
    window.addEventListener("ttm-user-profile-changed", bump)
    return () => window.removeEventListener("ttm-user-profile-changed", bump)
  }, [])

  const reality = useEmotionalRealityExpansion({ locale, position: location.position })
  const emotionalOs = isEmotionalOsEnabled()
  const energyWhisper = useEnergyFeed()
  const platformInsight = useMemo(
    () =>
      pickPlatformInsight({
        reflection: reality.consciousness.reflection,
        narrative: reality.narrative,
        orchestration: reality.os.orchestration,
        energy: energyWhisper,
      }),
    [
      reality.consciousness.reflection,
      reality.narrative,
      reality.os.orchestration,
      energyWhisper,
    ]
  )
  void premiumTick

  if (!ready) {
    return (
      <div className="ttm-app-loading ttm-native-app" aria-busy aria-label={t("chatListLoading")}>
        <div className="ttm-app-loading__skeleton" aria-hidden>
          <div className="ttm-app-loading__bar ttm-app-loading__bar--wide" />
          <div className="ttm-app-loading__bar ttm-app-loading__bar--mid" />
          <div className="ttm-app-loading__bar ttm-app-loading__bar--short" />
        </div>
        <p className="font-extralight text-sm">{t("chatListLoading")}</p>
      </div>
    )
  }

  const headerProfile = getUserProfile()
  const showPremiumBadge = Boolean(headerProfile && isPremiumActive(headerProfile))

  const chatWith = searchParams.get("with")
  const chatThreadOpen = tab === "chat" && Boolean(chatWith)
  const immersiveTab = tab === "discover"
  const likesTab = tab === "likes"
  const chatTab = tab === "chat"
  const mapTab = tab === "map"
  const wideTab = immersiveTab || likesTab || chatTab || mapTab
  const pageMax = wideTab ? PAGE_MAX_WIDE : PAGE_MAX_NARROW
  const mobileChatRoom = chatTab && chatThreadOpen && !isDesktopNav
  const desktopChatThread = chatTab && chatThreadOpen && isDesktopNav
  const showHeader = !mobileChatRoom
  const showDock = !mobileChatRoom && !isDesktopNav

  return (
    <ActivityFeedProvider>
      <PremiumUpgradeProvider>
        <EmotionalWorldRoot
          ambient
          className={cn(
            "ttm-native-app ttm-dating-ui ttm-with-desktop-nav",
            immersiveTab && "ttm-native-app--discover",
            likesTab && "ttm-native-app--likes",
            chatTab && "ttm-native-app--chat",
            mapTab && "ttm-native-app--map"
          )}
          locale={locale}
          position={location.position}
        >
          {ready && (
            <>
              <Suspense fallback={null}>
                <DesktopAppNav />
              </Suspense>
              <GeolocationBootstrap autoRequest />
              <LocationBanner />
            </>
          )}
          {showHeader && (
            <header
              className={cn(
                "ttm-floating-header py-2.5",
                scrolled && "ttm-floating-header--scrolled"
              )}
            >
              <div
                className={cn(
                  "mx-auto flex items-center justify-between gap-2 w-full ttm-page ttm-page--app",
                  pageMax
                )}
              >
                {inApp ? (
                  /* One top bar for every tab: the flat Kairo mark on the left (the feed adds the
                     line «Успей влюбиться»), the actions on the right. */
                  <div className="ql-topbar__brand">
                    <Link href="/app" className="ql-topbar__mark" aria-label="Kairo">
                      <KairoMark size={24} />
                    </Link>
                    {immersiveTab && <SkyGreeting />}
                  </div>
                ) : (
                  <Link href="/" className="flex items-center gap-2 group min-w-0 ttm-tactile" aria-label="Kairo">
                    <Logo variant="full" size="sm" className="hidden sm:inline-flex" />
                    <Logo variant="icon" size="sm" className="sm:hidden" />
                  </Link>
                )}
                <div className="flex items-center gap-2 shrink-0 min-w-0">
                  {inApp ? (
                    <AppLikesLink />
                  ) : (
                    meUser?.level != null && meUser.id !== "local" && <LevelBadge level={meUser.level} />
                  )}
                  <ActivityAppChrome />
                  <ThemeToggle compact className="shrink-0" />
                  {showPremiumBadge && (
                    <PremiumBadgeLink label={t("premiumTierPlus")} href="/profile?tab=premium" />
                  )}
                </div>
              </div>
            </header>
          )}

          {showHeader && !immersiveTab && !desktopChatThread && emotionalOs && (
            <>
              <PlatformInsightWhisper
                insight={platformInsight}
                className={cn("mx-auto w-full px-4 pt-1 mb-1", wideTab ? pageMax : PAGE_MAX_NARROW)}
              />
              {!platformInsight && (
                <PresencePlatformAmbient
                  className={cn("mx-auto w-full px-4 -mt-0.5 mb-1", wideTab ? pageMax : PAGE_MAX_NARROW)}
                />
              )}
              <PlatformSoulField
                soul={reality.soul}
                className={cn(
                  "mx-auto w-full px-4 mb-1 hidden sm:block",
                  wideTab ? pageMax : PAGE_MAX_NARROW
                )}
              />
              <EmotionalRetentionStrip
                className={cn("mx-auto w-full px-3 mb-2", wideTab ? pageMax : PAGE_MAX_NARROW)}
              />
              <DailyReturnBanner
                insights={insights}
                open={showReturn}
                onDismiss={acknowledgeReturn}
              />
            </>
          )}

          <main
            className={cn(
              "ttm-native-app__main mx-auto w-full ttm-page ttm-page--app",
              immersiveTab
                ? "flex flex-col overflow-hidden max-w-[min(1200px,100%)] w-full"
                : mobileChatRoom
                  ? "relative flex flex-col flex-1 min-h-0 overflow-hidden w-full max-w-lg md:max-w-none"
                  : (chatTab || mapTab) && isDesktopNav
                    ? cn("flex flex-col flex-1 min-h-0 overflow-hidden w-full", PAGE_MAX_WIDE)
                    : wideTab
                      ? cn("ttm-native-app__main--scroll w-full", PAGE_MAX_WIDE)
                      : cn("ttm-native-app__main--scroll", PAGE_MAX_NARROW),
              showDock && "pb-[var(--ttm-dock-height)]"
            )}
          >
            <AppTabTransition tab={tab}>
              {tab === "discover" && <DiscoverPanel />}
              {tab === "likes" && <LikesPanel />}
              {tab === "chat" && <ChatPanel />}
              {tab === "map" && <MapPanel />}
            </AppTabTransition>
          </main>

          {showDock && <BottomNavBar />}
          {needsSensitiveConsent && <SensitiveConsentGate onDone={() => setNeedsSensitiveConsent(false)} />}
        </EmotionalWorldRoot>
        {emotionalOs ? <EvolutionEventCelebration /> : null}
        <ConnectionExtensionToastStack />
        <PremiumUpgradeSheet />
        <PaywallModal />
      </PremiumUpgradeProvider>
    </ActivityFeedProvider>
  )
}

/** App only: the likes screen is not a tab in the app — it opens from this heart (with the unread count). */
function AppLikesLink() {
  const { t } = useI18n()
  const count = useActivityFeed().counts.likesUnread
  const dock = useDockLink("/app")
  return (
    <Link
      href="/app?tab=likes"
      prefetch={false}
      onClick={(e) => dock.onClick(e, "/app?tab=likes")}
      className="ttm-app-likes-link"
      aria-label={t("tabLikes")}
    >
      <Heart aria-hidden strokeWidth={1.8} />
      <NotifyBadge count={count} />
    </Link>
  )
}

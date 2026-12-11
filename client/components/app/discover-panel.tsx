"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useI18n } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { getDiscoverDeckProfiles, isDiscoverFilteredEmpty } from "@/client/lib/discover-deck"
import { getAppMode } from "@/client/lib/auth/client"
import { fetchDiscoverProfiles } from "@/client/lib/discover/api"
import {
  hasDiscoverViewerPosition,
  resolveDiscoverViewerPosition,
} from "@/client/lib/discover/viewer-position"
import { discoverProfileToSwipe } from "@/client/lib/discover/map-profile"
import type { DiscoverFilters } from "@/client/lib/discover/types"
import { loadDiscoverFilters, saveDiscoverFilters } from "@/client/lib/discover/filters-storage"
import { SwipeDeck } from "@/client/components/app/swipe-deck"
import { DailyPicks } from "@/client/components/app/daily-picks"
import { DiscoverAmbient } from "@/client/components/discover/discover-ambient"
import { DiscoverToolbar } from "@/client/components/discover/discover-toolbar"
import { DiscoverFiltersModal } from "@/client/components/discover/discover-filters-modal"
import { DiscoverAside } from "@/client/components/discover/discover-aside"
import { DiscoverPitch } from "@/client/components/discover/discover-pitch"
import { WelcomeTips } from "@/client/components/welcome/welcome-tips"
import { WelcomeMatchTimer } from "@/client/components/welcome/welcome-match-timer"
import { useTrustSafetyVersion } from "@/client/hooks/use-trust-safety-version"
import { useHydrated } from "@/client/hooks/use-hydrated"
import { getUserProfile, isPremiumActive } from "@/client/lib/user-profile"
import { usePremiumUpgrade } from "@/client/components/premium/premium-upgrade-context"
import { ProfileLifeDiscoverGate } from "@/client/components/profile/profile-life-presence"
import { DiscoverProfileGate } from "@/client/components/discover/discover-profile-gate"
import { assessDiscoverProfileReadiness } from "@/client/lib/discover/profile-gate"
import { useProfileLife } from "@/client/hooks/use-profile-life"
import { fetchSubscriptionSummary, activateProfileBoost } from "@/client/lib/monetization/api"
import type { SubscriptionApiResponse } from "@/client/lib/monetization/types"
import { reviveProfilePresence } from "@/client/lib/profile-life-store"
import { useLuviaUi } from "@/client/hooks/use-ttm-app"
import { ChevronDown, ChevronLeft, MapPin, SlidersHorizontal } from "lucide-react"
import { cn } from "@/client/lib/utils"
import "@/client/components/app/app-feed.css"
import "@/client/components/app/daily-picks.css"

/** "daily": today's picks (default); "all": every profile, one card at a time. Kept per session. */
type FeedMode = "daily" | "all"
const FEED_MODE_KEY = "kairo-feed-mode"

function readFeedMode(): FeedMode {
  try {
    return sessionStorage.getItem(FEED_MODE_KEY) === "all" ? "all" : "daily"
  } catch {
    return "daily"
  }
}

export function DiscoverPanel() {
  const { t, locale, location } = useI18n()
  const { openUpgrade } = usePremiumUpgrade()
  const trustV = useTrustSafetyVersion()
  const hydrated = useHydrated()
  const inApp = useLuviaUi()
  const [profiles, setProfiles] = useState<SwipeProfile[]>([])
  const [deckBooted, setDeckBooted] = useState(false)
  const [profileTick, setProfileTick] = useState(0)
  const [filters, setFilters] = useState<DiscoverFilters>(() => loadDiscoverFilters())
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [deckEmptyReason, setDeckEmptyReason] = useState<"swiped" | "filters" | null>(null)
  const [deckRefreshing, setDeckRefreshing] = useState(false)
  const [subscription, setSubscription] = useState<SubscriptionApiResponse | null>(null)
  // Unknown until the saved choice is read (no request for the wrong mode in between).
  const [feedMode, setFeedModeState] = useState<FeedMode | null>(null)
  const setFeedMode = useCallback((mode: FeedMode) => {
    setFeedModeState(mode)
    try {
      sessionStorage.setItem(FEED_MODE_KEY, mode)
    } catch {
      /* private mode: the choice lasts until reload */
    }
  }, [])
  const showDaily = inApp && feedMode === "daily"
  const modeKnown = !inApp || feedMode !== null
  const justLoadedEmpty = useRef(false)
  // Profile-life updates fire on every recorded tap; they only re-check the profile gate and must
  // not reload the deck and subscription from the server each time.
  const [lifeTick, setLifeTick] = useState(0)

  const loadSubscription = useCallback(async () => {
    const summary = await fetchSubscriptionSummary()
    setSubscription(summary)
    return summary
  }, [])

  const loadDeck = useCallback(
    async (activeFilters: DiscoverFilters = filters) => {
      const viewerPosition = resolveDiscoverViewerPosition(location.position)
      const filteredEmpty = isDiscoverFilteredEmpty(locale, viewerPosition, activeFilters)
      const mode = await getAppMode()

      let deck: SwipeProfile[] = []
      if (mode === "production") {
        const { profiles: fromApi } = await fetchDiscoverProfiles(activeFilters, viewerPosition)
        deck = fromApi.map((c) => discoverProfileToSwipe(c, locale))
      } else {
        deck = getDiscoverDeckProfiles(locale, viewerPosition, activeFilters)
        try {
          const { profiles: fromApi } = await fetchDiscoverProfiles(activeFilters, viewerPosition)
          if (fromApi.length > 0) {
            const apiCards = fromApi.map((c) => discoverProfileToSwipe(c, locale))
            const apiIds = new Set(apiCards.map((c) => c.id))
            deck = [...apiCards, ...deck.filter((p) => !apiIds.has(p.id))]
          }
        } catch {
          /* demo deck only */
        }
      }

      setDeckEmptyReason(deck.length === 0 ? (filteredEmpty ? "filters" : "swiped") : null)
      return deck
    },
    [locale, location.position, trustV, profileTick, filters]
  )

  const reloadDeck = useCallback(
    async (activeFilters: DiscoverFilters = filters) => {
      setDeckRefreshing(true)
      try {
        const deck = await loadDeck(activeFilters)
        // The server just said "nobody": the refill effect below must not ask again at once.
        justLoadedEmpty.current = deck.length === 0
        setProfiles(deck)
        setDeckBooted(true)
      } finally {
        setDeckRefreshing(false)
      }
    },
    [filters, loadDeck]
  )

  useEffect(() => {
    const bump = () => setProfileTick((x) => x + 1)
    window.addEventListener("ttm-user-profile-changed", bump)
    window.addEventListener("ttm-location-settled", bump)
    return () => {
      window.removeEventListener("ttm-user-profile-changed", bump)
      window.removeEventListener("ttm-location-settled", bump)
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    void loadSubscription()
  }, [hydrated, loadSubscription, profileTick])

  const user = getUserProfile()
  const premium = Boolean(subscription?.subscription.isPremium || (user && isPremiumActive(user)))
  const boostActive = Boolean(subscription?.boost.active)
  const likesRemaining = subscription?.limits.unlimited
    ? null
    : (subscription?.limits.remaining ?? null)
  const profileLife = useProfileLife()
  const profileGate = useMemo(() => assessDiscoverProfileReadiness(user), [user, profileTick, lifeTick])
  const displayName = useMemo(() => {
    const name = user?.name?.trim()
    if (!name) return null
    return name.split(/\s+/)[0] || name
  }, [user?.name])

  useEffect(() => {
    const bump = () => setLifeTick((x) => x + 1)
    window.addEventListener("ttm-profile-life-updated", bump)
    return () => window.removeEventListener("ttm-profile-life-updated", bump)
  }, [])

  useEffect(() => {
    if (hydrated) setFeedModeState(readFeedMode())
  }, [hydrated])

  useEffect(() => {
    if (!hydrated || showDaily || !modeKnown) return
    let cancelled = false
    void reloadDeck().then(() => {
      if (cancelled) return
    })
    return () => {
      cancelled = true
    }
  }, [hydrated, reloadDeck, showDaily, modeKnown])

  const handleProfilesChange = useCallback(
    (update: SwipeProfile[] | ((prev: SwipeProfile[]) => SwipeProfile[])) => {
      setProfiles((prev) => {
        const next = typeof update === "function" ? update(prev) : update
        return next
      })
    },
    []
  )

  useEffect(() => {
    if (!hydrated || !deckBooted || profiles.length > 0 || showDaily) return
    if (justLoadedEmpty.current) {
      justLoadedEmpty.current = false
      return
    }
    void loadDeck().then((deck) => {
      setDeckEmptyReason(
        deck.length === 0
          ? isDiscoverFilteredEmpty(
              locale,
              resolveDiscoverViewerPosition(location.position),
              filters
            )
            ? "filters"
            : "swiped"
          : null
      )
      setProfiles(deck)
    })
  }, [hydrated, deckBooted, profiles.length, loadDeck, locale, location.position, filters, showDaily])

  const handleRevive = () => {
    reviveProfilePresence()
    setProfileTick((x) => x + 1)
  }

  const handleBoost = async () => {
    const result = await activateProfileBoost()
    if (result.activated) {
      await loadSubscription()
      return
    }
    if ("url" in result && result.url) {
      window.location.href = result.url
      return
    }
    openUpgrade("boost")
  }

  const toolbar = (
    <DiscoverToolbar
      compactRow
      premium={premium}
      boostActive={boostActive}
      likesRemaining={likesRemaining}
      onBoost={() => void handleBoost()}
      onOpenFilters={() => setFiltersOpen(true)}
    />
  )

  const deck = (
    <SwipeDeck
      cardOnly
      booted={deckBooted && !deckRefreshing}
      profiles={profiles}
      emptyReason={deckEmptyReason}
      onProfilesChange={handleProfilesChange}
      onOpenFilters={() => setFiltersOpen(true)}
      onResetFilters={() => {
        setFilters({})
        saveDiscoverFilters({})
        void reloadDeck({})
      }}
    >
      {({ card, actions, dialogs }) =>
        inApp ? (
          <div className="ttm-app-feed">
            {dialogs}
            <button type="button" className="kr-feed-back" onClick={() => setFeedMode("daily")}>
              <ChevronLeft aria-hidden strokeWidth={1.8} />
              {t("dailyBackToPicks")}
            </button>
            <AppFeedFilterChips filters={filters} onOpen={() => setFiltersOpen(true)} />
            <div className="ttm-app-feed__deck">{card}</div>
            {actions}
          </div>
        ) : (
          <div className="ttm-welcome-page">
            {dialogs}
            <DiscoverPitch name={displayName} className="ttm-welcome-page__pitch--mobile" />

            <div className="ttm-welcome-page__grid">
              <aside className="ttm-welcome-page__aside" aria-label={t("discoverAsideAria")}>
                <DiscoverPitch name={displayName} className="ttm-welcome-page__pitch--desktop" />
                <DiscoverAside />
              </aside>

              <div className="ttm-welcome-page__card-col">
                <div className="ttm-welcome-page__card">{card}</div>
                <div
                  className="ttm-welcome-page__actions-bar"
                  aria-label={t("discoverSwipeActionsAria")}
                >
                  {actions ? (
                    <div className="ttm-welcome-page__actions-bar-swipe">{actions}</div>
                  ) : null}
                  <div className="ttm-welcome-page__actions-bar-tools">{toolbar}</div>
                </div>
              </div>
            </div>

            <div className="ttm-welcome-page__footer--mobile">
              <WelcomeMatchTimer />
              <WelcomeTips />
              <DiscoverAside compact />
            </div>
          </div>
        )
      }
    </SwipeDeck>
  )

  const feed = !modeKnown ? null : showDaily ? (
    <DailyPicks filters={filters} onOpenFilters={() => setFiltersOpen(true)} onShowAll={() => setFeedMode("all")} />
  ) : (
    deck
  )

  return (
    <div className="discover-panel-root flex flex-col h-full min-h-0 overflow-hidden">
      <DiscoverAmbient />
      <DiscoverFiltersModal
        open={filtersOpen}
        filters={filters}
        hasLocation={hasDiscoverViewerPosition(location.position)}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setFilters(next)
          saveDiscoverFilters(next)
          if (!showDaily) void reloadDeck(next)
        }}
      />
      {profileLife ? (
        <ProfileLifeDiscoverGate life={profileLife} onRevive={handleRevive}>
          <DiscoverProfileGate status={profileGate}>{feed}</DiscoverProfileGate>
        </ProfileLifeDiscoverGate>
      ) : (
        <DiscoverProfileGate status={profileGate}>{feed}</DiscoverProfileGate>
      )}
    </div>
  )
}

/** App only: the active discover filters as chips (real values from the saved filters); each opens the filter sheet. */
function AppFeedFilterChips({ filters, onOpen }: { filters: DiscoverFilters; onOpen: () => void }) {
  const { t } = useI18n()
  const ageMin = filters.ageMin ?? filters.minAge
  const ageMax = filters.ageMax ?? filters.maxAge
  const hasAge = ageMin != null || ageMax != null
  const ageLabel = hasAge ? `${ageMin ?? 18}–${ageMax ?? 99}` : t("appFeedAge")
  const hasDistance = filters.maxDistance != null
  const distanceLabel = hasDistance
    ? `${filters.maxDistance} ${t("discoverFiltersKm")}`
    : t("appFeedDistance")
  const hasPurpose = Boolean(filters.purpose)
  const purposeLabel = hasPurpose
    ? t(`datingPurpose_${filters.purpose}` as "datingPurpose_serious")
    : t("appFeedPurpose")

  return (
    <div className="ttm-app-feed__chips" role="toolbar" aria-label={t("discoverFiltersTitle")}>
      <div className="ttm-app-feed__chips-scroll">
        <button
          type="button"
          onClick={onOpen}
          className={cn("ttm-app-feed__chip", hasAge && "is-active")}
        >
          <span className="tabular-nums">{ageLabel}</span>
          <ChevronDown aria-hidden strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={onOpen}
          className={cn("ttm-app-feed__chip", hasDistance && "is-active")}
        >
          <MapPin aria-hidden strokeWidth={1.9} />
          <span className="tabular-nums">{distanceLabel}</span>
        </button>
        <button
          type="button"
          onClick={onOpen}
          className={cn("ttm-app-feed__chip", hasPurpose && "is-active")}
        >
          <span className="truncate">{purposeLabel}</span>
          <ChevronDown aria-hidden strokeWidth={2} />
        </button>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="ttm-app-feed__chip ttm-app-feed__chip--icon"
        aria-label={t("discoverFiltersOpen")}
      >
        <SlidersHorizontal aria-hidden strokeWidth={1.9} />
      </button>
    </div>
  )
}

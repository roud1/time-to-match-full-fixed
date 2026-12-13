"use client"

import "./app-map.css"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "@/client/components/ui/smart-image"
import { ChevronRight, LocateFixed, SlidersHorizontal } from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import { fetchDiscoverProfiles } from "@/client/lib/discover/api"
import { resolveDiscoverViewerPosition, hasDiscoverViewerPosition } from "@/client/lib/discover/viewer-position"
import { discoverProfileToSwipe } from "@/client/lib/discover/map-profile"
import { loadDiscoverFilters, saveDiscoverFilters } from "@/client/lib/discover/filters-storage"
import type { DiscoverFilters, DiscoverProfile } from "@/client/lib/discover/types"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { DiscoverFiltersModal } from "@/client/components/discover/discover-filters-modal"
import { SwipeProfileDetailScreen } from "@/client/components/app/swipe-profile-detail-screen"
import { getPeerTrustSignals } from "@/client/lib/demo-trust-signals"
import { VerifiedBadge } from "@/client/components/ui/verified-badge"
import { MatchCelebrationScreen } from "@/client/components/app/match-celebration-screen"
import { usePremiumUpgrade } from "@/client/components/premium/premium-upgrade-context"
import { recordSwipe } from "@/client/lib/social-store"
import { isFirstMatchPending } from "@/client/lib/product-experience"
import { trackEvent } from "@/client/lib/analytics-client"
import { cityDisplayName } from "@/client/lib/cities"
import { cn } from "@/client/lib/utils"

type Pin = { profile: DiscoverProfile; x: number; y: number }

const EARTH_KM = 6371

/** East/north offset in km from the viewer (equirectangular — fine for city distances). */
function offsetKm(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const rad = Math.PI / 180
  const dx = (to.lng - from.lng) * rad * EARTH_KM * Math.cos(((from.lat + to.lat) / 2) * rad)
  const dy = (to.lat - from.lat) * rad * EARTH_KM
  return { dx, dy }
}

/** A "nice" ring radius for the scale label: 0.5, 1, 1.5, 2, 3, 5, 10 … km. */
function niceKm(km: number) {
  const steps = [0.5, 1, 1.5, 2, 3, 5, 10, 15, 20, 30, 50, 100, 200, 500]
  return steps.find((s) => s >= km) ?? Math.ceil(km / 100) * 100
}

/** Scale of the inner ring: one decimal below 10 km ("0,5 км", "1,5 км"). */
function formatRing(km: number, unit: string) {
  return `${km < 10 ? String(Math.round(km * 10) / 10).replace(".", ",") : Math.round(km)} ${unit}`
}

/** Pin diameter and the "you" marker radius in CSS px (see the Map block in kairo-ql-tokens.css). */
const PIN_PX = 40
const ME_PX = 24

/**
 * Spreads pins that would cover each other. Positions are % of a square plane, so the rings and the
 * pins share one scale. A few rounds of pairwise pushing keep every face tappable while the
 * direction from you stays roughly the same; pins also keep clear of your own marker.
 */
function spreadPins(pins: Pin[], planePx: number): Pin[] {
  if (planePx <= 0 || pins.length === 0) return pins
  // The chosen pin is drawn 1.15× larger: leave room for it next to any neighbour.
  const minGap = ((PIN_PX * 1.08 + 4) / planePx) * 100
  const meGap = ((PIN_PX * 0.58 + ME_PX + 2) / planePx) * 100
  const edge = ((PIN_PX / 2 + 2) / planePx) * 100
  const pts = pins.map((p) => ({ ...p }))
  for (let round = 0; round < 120; round++) {
    let moved = false
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[i].x
        const dy = pts[j].y - pts[i].y
        const d = Math.hypot(dx, dy)
        if (d >= minGap) continue
        const push = (minGap - d) / 2
        const ux = d > 0.01 ? dx / d : Math.cos(i + j)
        const uy = d > 0.01 ? dy / d : Math.sin(i + j)
        pts[i].x -= ux * push
        pts[i].y -= uy * push
        pts[j].x += ux * push
        pts[j].y += uy * push
        moved = true
      }
    }
    for (const p of pts) {
      const dx = p.x - 50
      const dy = p.y - 50
      const d = Math.hypot(dx, dy)
      if (d < meGap) {
        const a = d > 0.01 ? Math.atan2(dy, dx) : 0.8
        p.x = 50 + Math.cos(a) * meGap
        p.y = 50 + Math.sin(a) * meGap
        moved = true
      }
      p.x = Math.max(edge, Math.min(100 - edge, p.x))
      p.y = Math.max(edge, Math.min(100 - edge, p.y))
    }
    if (!moved) break
  }
  return pts
}

function formatKm(km: number, unit: string) {
  if (km < 1) return `< 1 ${unit}`
  return `${km < 10 ? String(Math.round(km * 10) / 10).replace(".", ",") : Math.round(km)} ${unit}`
}

/**
 * Map ("Карта") of the native app / installed PWA — rendered only when html[data-ttm-app] is set.
 * Real people only: the same server feed as discover, placed by their real direction and distance.
 */
export function AppMapView() {
  const { t, locale, location } = useI18n()
  const [filters, setFilters] = useState<DiscoverFilters>(() => loadDiscoverFilters())
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [people, setPeople] = useState<DiscoverProfile[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<SwipeProfile | null>(null)
  const [failed, setFailed] = useState(false)
  const [actionError, setActionError] = useState(false)
  const [matched, setMatched] = useState<{ profile: SwipeProfile; first: boolean } | null>(null)
  const [planePx, setPlanePx] = useState(0)
  const planeRef = useRef<HTMLDivElement>(null)
  const { openUpgrade } = usePremiumUpgrade()

  const viewer = resolveDiscoverViewerPosition(location.position)

  const load = useCallback(
    async (active: DiscoverFilters) => {
      if (!viewer) {
        setPeople([])
        return
      }
      try {
        const { profiles, failed: didFail } = await fetchDiscoverProfiles(active, viewer, { limit: 50 })
        setFailed(Boolean(didFail))
        setPeople(profiles.filter((p) => p.lat != null && p.lng != null))
      } catch {
        // Offline or the request was cut: say so instead of an empty radar that never fills.
        setFailed(true)
        setPeople([])
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewer?.lat, viewer?.lng]
  )

  useEffect(() => {
    void load(filters)
  }, [load, filters])

  useEffect(() => {
    const el = planeRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => setPlanePx(el.clientWidth))
    ro.observe(el)
    setPlanePx(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const { pins, ringKm } = useMemo(() => {
    if (!viewer || !people?.length) return { pins: [] as Pin[], ringKm: 1 }
    const offsets = people.map((p) => ({ p, ...offsetKm(viewer, { lat: p.lat!, lng: p.lng! }) }))
    const far = Math.max(...offsets.map((o) => Math.hypot(o.dx, o.dy)), 0.3)
    const outer = niceKm(far)
    // Outer ring = 42% of the square plane (radius); pins share that scale with the rings.
    const k = 42 / outer
    const raw = offsets.map(({ p, dx, dy }) => ({ profile: p, x: 50 + dx * k, y: 50 - dy * k }))
    return { pins: spreadPins(raw, planePx), ringKm: outer / 2 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer?.lat, viewer?.lng, people, planePx])

  useEffect(() => {
    if (!pins.length) setSelectedId(null)
    else if (!pins.some((p) => p.profile.id === selectedId)) {
      const nearest = [...pins].sort((a, b) => (a.profile.distanceKm ?? 1e9) - (b.profile.distanceKm ?? 1e9))[0]
      setSelectedId(nearest.profile.id)
    }
  }, [pins, selectedId])

  const selected = pins.find((p) => p.profile.id === selectedId)?.profile ?? null
  const kmUnit = t("discoverFiltersKm")

  const act = async (profile: SwipeProfile, direction: "left" | "right") => {
    setDetail(null)
    setActionError(false)
    try {
      const res = await recordSwipe(profile, direction, locale, location.position)
      if (res.likeLimitReached) {
        openUpgrade("likes")
        return
      }
      if (res.serverError) {
        setActionError(true)
        return
      }
      trackEvent(direction === "right" ? "swipe_like" : "swipe_pass")
      if (direction === "right" && res.matched) setMatched({ profile, first: isFirstMatchPending() })
      await load(filters)
    } catch {
      setActionError(true)
    }
  }

  return (
    <div className="ttm-app-map">
      <div className="ttm-app-map__top">
        <h1 className="ttm-app-map__title">{t("tabMap")}</h1>
        <button
          type="button"
          className="ttm-app-map__icon-btn"
          aria-label={t("discoverFiltersOpen")}
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal aria-hidden strokeWidth={1.8} />
        </button>
      </div>

      <div className="ttm-app-map__stage" role="group" aria-label={t("mapListAria")}>
        <div className="ttm-app-map__grid" aria-hidden />
        <div className="ttm-app-map__plane" ref={planeRef}>
          <span className="ttm-app-map__ring ttm-app-map__ring--outer" aria-hidden />
          <span className="ttm-app-map__ring ttm-app-map__ring--inner" aria-hidden />
          {pins.length > 0 && (
            <span className="ttm-app-map__scale" aria-hidden>
              {formatRing(ringKm, kmUnit)}
            </span>
          )}
          <span className="ttm-app-map__me" role="img" aria-label={t("mapYou")}>
            <span />
          </span>

          {pins.map(({ profile, x, y }) => (
            <button
              key={profile.id}
              type="button"
              className={cn("ttm-app-map__pin", profile.id === selectedId && "is-selected")}
              style={{ left: `${x}%`, top: `${y}%` }}
              onClick={() => setSelectedId(profile.id)}
              aria-pressed={profile.id === selectedId}
              aria-label={`${profile.name}, ${profile.age}`}
            >
              <Image src={profile.image} alt="" fill sizes="52px" className="object-cover" />
            </button>
          ))}
        </div>

        {people != null && pins.length === 0 && (
          <div className="ttm-app-map__empty" role="status">
            {failed ? (
              <>
                <p className="ttm-app-map__empty-body">{t("appMapLoadError")}</p>
                <button type="button" className="ttm-app-map__retry" onClick={() => void load(filters)}>
                  {t("dailyRetry")}
                </button>
              </>
            ) : (
              <>
                <p className="ttm-app-map__empty-title">
                  {viewer ? t("appMapEmptyTitle") : t("appMapNoLocationTitle")}
                </p>
                <p className="ttm-app-map__empty-body">
                  {viewer ? t("appMapEmptyBody") : t("appMapNoLocationBody")}
                </p>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          className="ttm-app-map__locate"
          aria-label={t("appMapLocate")}
          onClick={() => location.requestLocation()}
        >
          <LocateFixed aria-hidden strokeWidth={1.8} />
        </button>
      </div>

      {actionError && (
        <p className="ttm-app-map__error" role="alert">
          {t("dailyActionFailed")}
        </p>
      )}

      {selected && (
        <div className="ttm-app-map__person kr-map-person">
          <Image src={selected.image} alt="" fill sizes="100vw" className="object-cover kr-map-person__photo" />
          <span className="kr-map-person__veil" aria-hidden />
          {selected.distanceKm != null && (
            <span className="kr-map-person__km">≈ {formatKm(selected.distanceKm, kmUnit)}</span>
          )}
          <span className="kr-map-person__row">
            <span className="ttm-app-map__person-text">
              <span className="ttm-app-map__person-name">
                <span className="truncate">{selected.name}</span>
                {selected.photoVerified && <VerifiedBadge size={18} title={t("photoVerifiedLabel")} />}
              </span>
              <span className="ttm-app-map__person-meta">
                {[String(selected.age), cityDisplayName(selected.location, locale)].filter(Boolean).join(", ")}
              </span>
            </span>
            <button
              type="button"
              className="ttm-app-map__open"
              onClick={() => setDetail(discoverProfileToSwipe(selected, locale))}
            >
              {t("appMapOpen")}
              <ChevronRight aria-hidden strokeWidth={2} />
            </button>
          </span>
        </div>
      )}

      <DiscoverFiltersModal
        open={filtersOpen}
        filters={filters}
        hasLocation={hasDiscoverViewerPosition(location.position)}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setFilters(next)
          saveDiscoverFilters(next)
        }}
      />

      <SwipeProfileDetailScreen
        profile={detail}
        initialPhotoIndex={0}
        trust={detail ? getPeerTrustSignals(detail.id) : undefined}
        onClose={() => setDetail(null)}
        onLike={() => {
          if (detail) void act(detail, "right")
        }}
        onNope={() => {
          if (detail) void act(detail, "left")
        }}
        onOpenSafety={() => setDetail(null)}
      />

      <MatchCelebrationScreen
        profile={matched?.profile ?? null}
        isFirstMatch={matched?.first ?? false}
        onClose={() => setMatched(null)}
      />
    </div>
  )
}

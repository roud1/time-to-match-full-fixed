"use client"

import "./daily-orbit.css"
import { useMemo } from "react"
import { ArrowRight, Check, Heart, Minus } from "lucide-react"
import { ProfilePhotoImage } from "@/client/components/ui/profile-photo-image"
import { useI18n } from "@/client/lib/i18n"
import type { DailyPick } from "@/client/lib/discover/daily-api"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { cn } from "@/client/lib/utils"

/** Radii of the three orbits as a share of the system's width (centre to orbit). */
export const ORBIT_RADII = [0.2, 0.32, 0.435] as const
/** How many people fit on each orbit before the rest move outwards. */
const ORBIT_CAPACITY = [3, 4, 5] as const
/** Where the first person of the inner orbit sits (degrees, 0 = right, −90 = top). */
const FIRST_ANGLE = -90
const SIZE_MIN = 44
const SIZE_MAX = 68

export type OrbitPlace = { id: string; ring: 0 | 1 | 2; angle: number; size: number }

/** Layout is worked out for a system this wide (px); the result is in angles, so it scales. */
const LAYOUT_WIDTH = 380
const YOU_RADIUS = 44
type Circle = { x: number; y: number; r: number }

/** A person on the map as circles: the photo and, under it, their name. */
function planetShape(ring: number, angle: number, size: number): Circle[] {
  const rad = (angle * Math.PI) / 180
  const radius = ORBIT_RADII[ring as 0 | 1 | 2] * LAYOUT_WIDTH
  const x = LAYOUT_WIDTH / 2 + Math.cos(rad) * radius
  const y = LAYOUT_WIDTH / 2 + Math.sin(rad) * radius
  const nameY = y + size / 2 + 11
  return [
    { x, y, r: size / 2 + 3 },
    { x: x - 24, y: nameY, r: 9 },
    { x, y: nameY, r: 9 },
    { x: x + 24, y: nameY, r: 9 },
  ]
}

function shapeRoom(a: Circle[], b: Circle[]): number {
  let room = Infinity
  for (const p of a) for (const q of b) room = Math.min(room, Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r)
  return room
}

/** Room to the square's edges and to "You" in the middle. */
function edgeRoom(shape: Circle[]): number {
  const c = LAYOUT_WIDTH / 2
  let room = Infinity
  for (const p of shape) {
    room = Math.min(room, p.x - p.r, LAYOUT_WIDTH - p.x - p.r, p.y - p.r, LAYOUT_WIDTH + 6 - p.y - p.r)
    room = Math.min(room, Math.hypot(p.x - c, p.y - c) - p.r - YOU_RADIUS)
  }
  return room
}

/**
 * Where each of the day's people sits: the orbit says how near they live (≤ 5 km, ≤ 30 km,
 * further; by rank when the distance is unknown), the size how much you have in common.
 */
export function orbitLayout(
  picks: { id: string; distanceKm: number | null | undefined; score: number | null | undefined }[]
): OrbitPlace[] {
  const scores = picks.map((p) => (typeof p.score === "number" && Number.isFinite(p.score) ? p.score : null))
  const known = scores.filter((s): s is number => s != null)
  const lo = known.length ? Math.min(...known) : 0
  const hi = known.length ? Math.max(...known) : 0

  const wanted = picks.map((p, rank) => {
    const d = p.distanceKm
    if (typeof d === "number" && Number.isFinite(d)) return d <= 5 ? 0 : d <= 30 ? 1 : 2
    return rank < 3 ? 0 : rank < 7 ? 1 : 2
  })
  const rings: number[][] = [[], [], []]
  wanted.forEach((ring, i) => {
    // Full orbit: the next one outwards, then inwards.
    const order = [ring, ring + 1, ring + 2, ring - 1, ring - 2].filter((r) => r >= 0 && r <= 2)
    const target = order.find((r) => rings[r]!.length < ORBIT_CAPACITY[r]!) ?? 2
    rings[target]!.push(i)
  })

  // Each person is put on their orbit at the angle with the most room around them: away from
  // the people already placed (photo and name), inside the square and clear of "You".
  const places: OrbitPlace[] = new Array(picks.length)
  const placed: Circle[][] = []
  rings.forEach((members, ring) => {
    members.forEach((index) => {
      const score = scores[index]
      const share = score == null || hi === lo ? 0.5 : (score - lo) / (hi - lo)
      const size = Math.round(SIZE_MIN + share * (SIZE_MAX - SIZE_MIN))
      let bestAngle = FIRST_ANGLE
      let bestRoom = -Infinity
      for (let step = 0; step < 180; step++) {
        const angle = FIRST_ANGLE + step * 2
        const shape = planetShape(ring, angle, size)
        let room = edgeRoom(shape)
        for (const other of placed) room = Math.min(room, shapeRoom(shape, other))
        if (room > bestRoom + 0.01) {
          bestRoom = room
          bestAngle = angle
        }
      }
      placed.push(planetShape(ring, bestAngle, size))
      places[index] = { id: picks[index]!.id, ring: ring as 0 | 1 | 2, angle: bestAngle, size }
    })
  })
  return places
}

type OrbitCard = { pick: DailyPick; swipe: SwipeProfile }

type DailyOrbitProps = {
  cards: OrbitCard[]
  selectedId: string | null
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  /** The short line under the selected person's name (Kairo AI sentence or the facts). */
  lineFor: (pick: DailyPick) => string
}

/** Today's people around you: tap one to see who it is, the arrow opens the profile. */
export function DailyOrbit({ cards, selectedId, onSelect, onOpen, lineFor }: DailyOrbitProps) {
  const { t } = useI18n()
  const places = useMemo(
    () =>
      orbitLayout(
        cards.map(({ pick }) => ({
          id: pick.profile.id,
          distanceKm: pick.profile.distanceKm,
          score: pick.profile.compatibilityScore ?? pick.profile.compatibility,
        }))
      ),
    [cards]
  )
  const selected = cards.find((c) => c.pick.profile.id === selectedId) ?? null

  return (
    <div className="kr-orbit">
      <div className="kr-orbit__system" role="group" aria-label={t("dailyOrbitAria")}>
        {ORBIT_RADII.map((r) => (
          <span key={r} className="kr-orbit__ring" style={{ ["--r" as string]: String(r) }} aria-hidden />
        ))}
        <span className="kr-orbit__you" aria-hidden>
          {t("dailyOrbitYou")}
        </span>
        {cards.map(({ pick, swipe }, i) => {
          const place = places[i]!
          const rad = (place.angle * Math.PI) / 180
          const radius = ORBIT_RADII[place.ring]
          const isSelected = pick.profile.id === selectedId
          return (
            <button
              key={pick.profile.id}
              type="button"
              className={cn(
                "kr-orbit__planet",
                isSelected && "is-selected",
                pick.status !== "new" && "is-decided",
                `is-${pick.status}`
              )}
              style={{
                left: `${50 + Math.cos(rad) * radius * 100}%`,
                top: `${50 + Math.sin(rad) * radius * 100}%`,
                ["--s" as string]: `${place.size}px`,
                ["--i" as string]: String(i),
              }}
              aria-pressed={isSelected}
              aria-label={t("dailyOrbitSelectAria").replace("{name}", swipe.name)}
              onClick={() => onSelect(pick.profile.id)}
            >
              <span className="kr-orbit__face">
                <ProfilePhotoImage src={swipe.image} className="object-cover object-[center_20%]" sizes="72px" />
                {pick.status !== "new" && (
                  <span className="kr-orbit__badge" aria-hidden>
                    {pick.status === "matched" ? (
                      <Check strokeWidth={2.4} />
                    ) : pick.status === "liked" ? (
                      <Heart fill="currentColor" strokeWidth={0} />
                    ) : (
                      <Minus strokeWidth={2.4} />
                    )}
                  </span>
                )}
              </span>
              <span className="kr-orbit__label">{swipe.name}</span>
            </button>
          )
        })}
      </div>
      <p className="kr-orbit__legend">
        <span>{t("dailyOrbitLegendNear")}</span>
        <span>{t("dailyOrbitLegendCommon")}</span>
      </p>
      {selected && (
        <div className="kr-orbit__peek" aria-live="polite">
          <span className="kr-orbit__peek-photo">
            <ProfilePhotoImage src={selected.swipe.image} className="object-cover object-[center_20%]" sizes="64px" />
          </span>
          <span className="kr-orbit__peek-body">
            <span className="kr-orbit__peek-name">
              {selected.swipe.name}, {selected.swipe.age}
            </span>
            <span className="kr-orbit__peek-line">{lineFor(selected.pick)}</span>
          </span>
          <button
            type="button"
            className="kr-orbit__go"
            aria-label={t("dailyOpenAria").replace("{name}", selected.swipe.name)}
            onClick={() => onOpen(selected.pick.profile.id)}
          >
            <ArrowRight aria-hidden strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  )
}

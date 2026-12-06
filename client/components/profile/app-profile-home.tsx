"use client"

import "./app-profile-home.css"
import "@/client/components/app/kairo-redesign.css"
import Link from "next/link"
import { useRef, useState } from "react"
import Image from "@/client/components/ui/smart-image"
import { ChevronRight, Crown, PencilLine, Settings, UserRound } from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import { VerifiedBadge } from "@/client/components/ui/verified-badge"
import { TimeRing } from "@/client/components/time/time-ring"
import { useMatches } from "@/client/hooks/use-matches"
import { useNow } from "@/client/hooks/use-now"
import { shortLeft, timeLeft } from "@/client/lib/match-time-left"
import { strengthHintKey } from "@/client/components/profile/profile-strength-utils"

type AppProfileHomeProps = {
  name: string
  age: number | null
  /** All of the user's photos, main one first. */
  photos: string[]
  verified: boolean
  premium: boolean
  /** ISO time the profile leaves the feed (null = no expiry known). */
  expiresAt: string | null | undefined
  /** City other people see (null when not set). */
  city?: string | null
  /** Profile completeness 0–100. */
  strength?: number
  /** "About me" text (empty when not written). */
  bio?: string
  /** Interest names, already translated. */
  interests?: string[]
  onEdit: () => void
}

/**
 * Profile & settings ("Профиль") of the native app / installed PWA — rendered only when html[data-ttm-app] is set.
 * Every row opens an existing, working screen; nothing here is decorative.
 */
export function AppProfileHome({ name, age, photos, verified, premium, expiresAt, city, strength, bio, interests, onEdit }: AppProfileHomeProps) {
  const { t } = useI18n()
  // Photo hero: swipe (scroll-snap) or tap the left/right side to move between photos.
  const trackRef = useRef<HTMLDivElement>(null)
  const [photoIndex, setPhotoIndex] = useState(0)
  const showPhoto = (i: number) => {
    const el = trackRef.current
    if (!el || photos.length === 0) return
    const next = Math.max(0, Math.min(photos.length - 1, i))
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" })
    setPhotoIndex(next)
  }
  const { data: matches } = useMatches()
  const now = useNow(60_000)
  // Live matches, the one with the least time first (the same sand rings as in Chats).
  const live = (matches ?? [])
    .filter((m) => !m.isExpired)
    .map((m) => ({ m, left: timeLeft(m.expiresAt, now) }))
    .filter((x) => x.left && !x.left.expired)
    .sort((a, b) => a.left!.ms - b.left!.ms)
  const hidden = Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now())

  return (
    <div className="ttm-app-me kr-me">
      {/* "Сутки": the photo across the top with the screen title over it, then the name, the
          story and the interests centred under it, and the button to edit. */}
      <div className="kr-me__hero">
        {photos.length > 0 ? (
          <div
            ref={trackRef}
            className="kr-me__track"
            onScroll={(e) => {
              const el = e.currentTarget
              if (el.clientWidth > 0) setPhotoIndex(Math.round(el.scrollLeft / el.clientWidth))
            }}
            onClick={(e) => {
              if (photos.length < 2) return
              const box = e.currentTarget.getBoundingClientRect()
              showPhoto(e.clientX - box.left < box.width / 2 ? photoIndex - 1 : photoIndex + 1)
            }}
          >
            {photos.map((src, i) => (
              <div key={`${src}-${i}`} className="kr-me__slide">
                <Image src={src} alt="" fill sizes="100vw" className="object-cover" priority={i === 0} />
              </div>
            ))}
          </div>
        ) : (
          <span className="kr-me__nophoto" aria-hidden>
            <UserRound strokeWidth={1.2} />
          </span>
        )}
        <span className="kr-me__veil" aria-hidden />
        {photos.length > 1 && (
          <div className="kr-me__dots">
            {photos.map((src, i) => (
              <button
                key={`${src}-${i}`}
                type="button"
                className={i === photoIndex ? "kr-me__dot is-on" : "kr-me__dot"}
                aria-label={`${i + 1} / ${photos.length}`}
                aria-current={i === photoIndex ? "true" : undefined}
                onClick={() => showPhoto(i)}
              />
            ))}
          </div>
        )}
        <Link href="/settings" className="kr-me__settings" aria-label={t("settingsTitle")}>
          <Settings aria-hidden strokeWidth={1.8} />
        </Link>
      </div>

      {/* Name, age, city and status in one compact block, with the edit button beside it. */}
      <div className="kr-me__who">
        <div className="kr-me__head">
          <div className="kr-me__id">
            <h1 className="kr-me__name">
              <span className="kr-me__first">{name}</span>
              {age ? <span className="kr-me__age">{age}</span> : null}
              {verified && <VerifiedBadge size={20} title={t("photoVerifiedLabel")} />}
            </h1>
            <p className="kr-me__meta">
              {city && <span className="kr-me__sub">{city}</span>}
              <span className={hidden ? "kr-me__status is-hidden" : "kr-me__status"}>
                {hidden ? t("appMeHidden") : t("appMeActive")}
              </span>
            </p>
          </div>
          <button type="button" className="kr-me__edit" onClick={onEdit} aria-label={t("appMeEdit")}>
            <PencilLine aria-hidden strokeWidth={1.6} />
            <span>{t("appMeEditShort")}</span>
          </button>
        </div>

        {bio?.trim() && (
          <section className="kr-me__section" aria-labelledby="me-about">
            <h2 id="me-about" className="kr-me__label">{t("profileBio")}</h2>
            <p className="kr-me__bio">{bio.trim()}</p>
          </section>
        )}
        {interests && interests.length > 0 && (
          <section className="kr-me__section" aria-labelledby="me-interests">
            <h2 id="me-interests" className="kr-me__label">{t("profileInterests")}</h2>
            <ul className="kr-me__tags">
              {interests.map((label) => (
                <li key={label} className="kr-me__tag">
                  {label}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {typeof strength === "number" && strength < 100 && (
        <button type="button" className="kr-me__strength" onClick={onEdit}>
          <span className="kr-me__strength-title">
            {t("krMeStrength").replace("{n}", String(Math.round(strength)))}
          </span>
          <span className="kr-me__bar" aria-hidden>
            <i style={{ width: `${Math.max(4, Math.min(100, strength))}%` }} />
          </span>
          <span className="kr-me__strength-text">{t(strengthHintKey(strength))}</span>
        </button>
      )}

      {live.length > 0 && (
        <Link href="/app?tab=chat" className="kr-me__live">
          <span className="kr-me__live-rings" aria-hidden>
            {live.slice(0, 3).map(({ m, left }) => (
              <TimeRing key={m.id} left={left} frozen={m.isFrozen} size={36}>
                {m.peerPhoto ? (
                  <Image src={m.peerPhoto} alt="" fill sizes="32px" className="object-cover" />
                ) : (
                  <span className="kr-me__ring-empty" />
                )}
              </TimeRing>
            ))}
          </span>
          <span className="kr-me__live-text">
            <span className="kr-me__live-title">{t("krMeLive").replace("{n}", String(live.length))}</span>
            <span className="kr-me__live-sub">
              {live[0].left!.unlimited ? (
                t("krMeLiveUnlimited")
              ) : (
                <>
                  {t("krMeLiveNext")}{" "}
                  <b className={live[0].left!.low ? "kr-time-left is-low" : "kr-time-left"}>
                    {shortLeft(live[0].left!, { h: t("timeLeftHours"), min: t("timeLeftMinutes") })}
                  </b>
                </>
              )}
            </span>
          </span>
          <ChevronRight aria-hidden className="ttm-app-me__row-chevron" strokeWidth={1.8} />
        </Link>
      )}

      <Link href="/profile?tab=premium" className="ttm-app-me__premium">
        <span className="ttm-app-me__crown" aria-hidden>
          <Crown strokeWidth={1.8} />
        </span>
        <span className="ttm-app-me__premium-text">
          <span className="ttm-app-me__premium-title">Premium</span>
          <span className="ttm-app-me__premium-body">{premium ? t("appMePremiumActive") : t("appMePremiumBody")}</span>
        </span>
        <ChevronRight aria-hidden className="ttm-app-me__row-chevron" strokeWidth={1.8} />
      </Link>

      {/* Settings, language, support, about and sign-out live in Settings (the gear above). */}
      <ul className="ttm-app-me__list">
        <li>
          <Link className="ttm-app-me__row" href="/settings">
            <Settings aria-hidden className="ttm-app-me__row-icon" strokeWidth={1.6} />
            <span className="ttm-app-me__row-label">{t("settingsTitle")}</span>
            <ChevronRight aria-hidden className="ttm-app-me__row-chevron" strokeWidth={1.6} />
          </Link>
        </li>
      </ul>
    </div>
  )
}

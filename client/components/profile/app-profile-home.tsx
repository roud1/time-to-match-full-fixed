"use client"

import "./app-profile-home.css"
import "@/client/components/app/kairo-redesign.css"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import Image from "@/client/components/ui/smart-image"
import {
  Bell,
  ChevronRight,
  Crown,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import { LanguageSwitcher } from "@/client/components/language-switcher"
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
  onLogout: () => void
}

/**
 * Profile & settings ("Профиль") of the native app / installed PWA — rendered only when html[data-ttm-app] is set.
 * Every row opens an existing, working screen; nothing here is decorative.
 */
export function AppProfileHome({ name, age, photos, verified, premium, expiresAt, city, strength, bio, interests, onEdit, onLogout }: AppProfileHomeProps) {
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

  const rows: Array<{ key: string; icon: typeof Bell; label: string; href?: string; onClick?: () => void; external?: boolean }> = [
    { key: "privacy", icon: Lock, label: t("appMePrivacy"), href: "/settings?section=privacy" },
    { key: "notifications", icon: Bell, label: t("settingsNotifications"), href: "/settings?section=notifications" },
  ]
  // Admins (users.role / ADMIN_EMAILS) get a row to the admin panel; nobody else sees it.
  const [isAdmin, setIsAdmin] = useState(false)
  useEffect(() => {
    let alive = true
    fetch("/api/admin/session", { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { admin?: boolean } | null) => {
        if (alive) setIsAdmin(d?.admin === true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const rows2: typeof rows = [
    ...(isAdmin ? [{ key: "admin", icon: ShieldCheck, label: t("appMeAdmin"), href: "/admin" }] : []),
    { key: "support", icon: HelpCircle, label: t("appMeSupport"), href: "mailto:support@timetomatch.app", external: true },
    { key: "about", icon: Info, label: t("appMeAbout"), href: "/about" },
  ]

  const renderRow = (r: (typeof rows)[number]) => {
    const inner = (
      <>
        <r.icon aria-hidden className="ttm-app-me__row-icon" strokeWidth={1.7} />
        <span className="ttm-app-me__row-label">{r.label}</span>
        <ChevronRight aria-hidden className="ttm-app-me__row-chevron" strokeWidth={1.8} />
      </>
    )
    if (r.onClick)
      return (
        <li key={r.key}>
          <button type="button" className="ttm-app-me__row" onClick={r.onClick}>
            {inner}
          </button>
        </li>
      )
    return (
      <li key={r.key}>
        {r.external ? (
          <a className="ttm-app-me__row" href={r.href}>
            {inner}
          </a>
        ) : (
          <Link className="ttm-app-me__row" href={r.href!}>
            {inner}
          </Link>
        )}
      </li>
    )
  }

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
        <p className="kr-me__screen kr-sky-display">{t("tabProfile")}</p>
        <Link href="/settings" className="kr-me__settings" aria-label={t("settingsTitle")}>
          <Settings aria-hidden strokeWidth={1.8} />
        </Link>
      </div>

      <div className="kr-me__who">
        <h1 className="kr-me__name kr-sky-display">
          <span>{[name, age ? String(age) : null].filter(Boolean).join(", ")}</span>
          {verified && <VerifiedBadge size={22} title={t("photoVerifiedLabel")} />}
        </h1>
        {city && <p className="kr-me__sub">{city}</p>}
        <span className={hidden ? "kr-me__status is-hidden" : "kr-me__status"}>
          {hidden ? t("appMeHidden") : t("appMeActive")}
        </span>
        {bio?.trim() && <p className="kr-me__bio">{bio.trim()}</p>}
        {interests && interests.length > 0 && (
          <ul className="kr-me__tags">
            {interests.map((label) => (
              <li key={label} className="kr-me__tag">
                {label}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="kr-me__edit" onClick={onEdit}>
          {t("appMeEdit")}
        </button>
      </div>

      {typeof strength === "number" && strength < 100 && (
        <button type="button" className="kr-me__strength" onClick={onEdit}>
          <span className="kr-me__strength-text">
            {t("krMeStrength").replace("{n}", String(Math.round(strength)))} {t(strengthHintKey(strength))}
          </span>
          <span className="kr-me__bar" aria-hidden>
            <i style={{ width: `${Math.max(4, Math.min(100, strength))}%` }} />
          </span>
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
              {t("krMeLiveNext")}{" "}
              <b className={live[0].left!.low ? "kr-time-left is-low" : "kr-time-left"}>
                {shortLeft(live[0].left!, { h: t("timeLeftHours"), min: t("timeLeftMinutes"), none: t("timeNoLimit") })}
              </b>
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

      <ul className="ttm-app-me__list">
        {rows.map(renderRow)}
        <li>
          <div className="ttm-app-me__row ttm-app-me__row--lang">
            <Globe aria-hidden className="ttm-app-me__row-icon" strokeWidth={1.7} />
            <span className="ttm-app-me__row-label">{t("appMeLanguage")}</span>
            <LanguageSwitcher embedded />
          </div>
        </li>
        {rows2.map(renderRow)}
        <li>
          <button type="button" className="ttm-app-me__row ttm-app-me__row--logout" onClick={onLogout}>
            <LogOut aria-hidden className="ttm-app-me__row-icon" strokeWidth={1.7} />
            <span className="ttm-app-me__row-label">{t("profileLogout")}</span>
            <ChevronRight aria-hidden className="ttm-app-me__row-chevron" strokeWidth={1.8} />
          </button>
        </li>
      </ul>
    </div>
  )
}

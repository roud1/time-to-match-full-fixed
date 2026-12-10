"use client"

import "./app-likes.css"
import "./like-reason.css"
import { likeReasonText } from "@/client/lib/likes/like-reason-labels"
import { KairoMark } from "@/client/components/brand/kairo-mark"
import Image from "@/client/components/ui/smart-image"
import Link from "next/link"
import { Check, ChevronRight, Crown, Heart } from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import type { MatchDto } from "@/server/matches/types"
import { discoverIdToNumeric } from "@/client/lib/discover/map-profile"
import { cn } from "@/client/lib/utils"

type AppLikesViewProps = {
  likes: SwipeProfile[]
  count: number
  premium: boolean
  /** Newest active match without messages yet — the "mutual like" hero. */
  freshMatch: MatchDto | null
  onLikeBack: (profile: SwipeProfile) => void
  onOpenPremium: () => void
}

/** Fanned stack of up to three real photos (blurred when the viewer may not see who it is). */
function PhotoStack({ photos, blurred }: { photos: string[]; blurred: boolean }) {
  const shown = photos.slice(0, 3)
  return (
    <div className="ttm-app-likes__stack" aria-hidden>
      {shown.length === 0 ? (
        <div className="ttm-app-likes__stack-photo ttm-app-likes__stack-photo--empty">
          <KairoMark size={44} />
        </div>
      ) : (
        shown.map((src, i) => (
          <div
            key={`${src}-${i}`}
            className={cn(
              "ttm-app-likes__stack-photo",
              `ttm-app-likes__stack-photo--${shown.length}-${i}`
            )}
          >
            <Image
              src={src}
              alt=""
              fill
              sizes="180px"
              className={cn("object-cover", blurred && "ttm-app-likes__blur")}
            />
          </div>
        ))
      )}
      <span className="ttm-app-likes__badge ttm-app-likes__badge--top">
        <Heart aria-hidden fill="currentColor" strokeWidth={0} />
      </span>
      <span className="ttm-app-likes__badge ttm-app-likes__badge--bottom">
        <Heart aria-hidden fill="currentColor" strokeWidth={0} />
      </span>
    </div>
  )
}

/**
 * Likes screen of the native app / installed PWA (rendered only when html[data-ttm-app] is set).
 * Real data only: incoming likes, the newest match, premium state.
 */
export function AppLikesView({
  likes,
  count,
  premium,
  freshMatch,
  onLikeBack,
  onOpenPremium,
}: AppLikesViewProps) {
  const { t, locale } = useI18n()
  const teasers = likes.filter((p) => Boolean(p.image))
  const hasLikes = count > 0 || likes.length > 0
  // "Сутки": the people who liked you as a grid of tall photo cards (blurred without Premium).
  const showGrid = !freshMatch && hasLikes
  const total = Math.max(count, likes.length)

  return (
    <div className="ttm-app-likes">
      <header className="ttm-app-likes__head">
        <h1 className="ttm-app-likes__title">
          {showGrid ? t("krLikesTitle") : t("tabLikes")}
        </h1>
        <p className="ttm-app-likes__subtitle">
          {showGrid ? t("krLikesSubtitle") : t("likesSubtitle")}
        </p>
      </header>

      {freshMatch ? (
        <section className="ttm-app-likes__hero">
          {/* The person you matched with — not the people who liked you. */}
          <PhotoStack photos={freshMatch.peerPhoto ? [freshMatch.peerPhoto] : []} blurred={false} />
          <h2 className="ttm-app-likes__hero-title">{t("appLikesMutualTitle")}</h2>
          <p className="ttm-app-likes__hero-body">
            {freshMatch.peerName
              ? t("appLikesMutualWith").replace("{name}", freshMatch.peerName)
              : t("appLikesMutualBody")}
          </p>
          <Link
            href={`/app?tab=chat&with=${discoverIdToNumeric(freshMatch.peerUserId)}`}
            className="ttm-app-likes__btn ttm-app-likes__btn--primary"
          >
            {t("appLikesWrite")}
          </Link>
          <Link href="/app?tab=chat" className="ttm-app-likes__btn ttm-app-likes__btn--ghost">
            {t("appLikesAllChats")}
          </Link>
        </section>
      ) : hasLikes ? (
        <section className="kr-likes" aria-label={t("likesSubtitle")}>
          {premium && likes.length > 0 ? (
            <ul className="kr-likes__grid">
              {likes.map((p) => (
                <li key={p.userId ?? p.id} className="kr-likes__tile">
                  <Image
                    src={p.image}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 50vw, 15rem"
                    className="object-cover"
                  />
                  <span className="kr-likes__name">
                    {p.name}
                    {p.age ? `, ${p.age}` : ""}
                    {p.likeReason && (
                      <span className="kr-likes__reason">
                        <span className="kr-reason-tag">{likeReasonText(p.likeReason, t, locale)}</span>
                        {p.likeReason.note && <span className="kr-likes__note">«{p.likeReason.note}»</span>}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="kr-likes__like-back"
                    onClick={() => onLikeBack(p)}
                    aria-label={`${t("likesLikeBack")}: ${p.name}`}
                  >
                    <Heart aria-hidden fill="currentColor" strokeWidth={0} />
                  </button>
                </li>
              ))}
            </ul>
          ) : teasers.length > 0 ? (
            <ul className="kr-likes__grid">
              {teasers.slice(0, 4).map((p, i) => (
                <li key={`${p.image}-${i}`} className="kr-likes__tile is-hidden">
                  <Image
                    src={p.image}
                    alt=""
                    fill
                    sizes="50vw"
                    className="object-cover ttm-app-likes__blur"
                  />
                  <span className="kr-likes__heart" aria-hidden>
                    <Heart fill="currentColor" strokeWidth={0} />
                  </span>
                  {/* Without Premium: what caught their eye, but not who it is. */}
                  {p.likeReason && (
                    <span className="kr-likes__name">
                      <span className="kr-reason-tag">{likeReasonText(p.likeReason, t, locale)}</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <PhotoStack photos={[]} blurred={false} />
          )}
          <p className="kr-likes__count">
            {premium
              ? t("appLikesCount").replace("{count}", String(total))
              : t("likesPaywallBody").replace("{count}", String(total))}
          </p>
          {!premium && (
            <button
              type="button"
              onClick={onOpenPremium}
              className="ttm-app-likes__btn ttm-app-likes__btn--primary kr-likes__cta"
            >
              {t("likesPaywallCta")}
            </button>
          )}
        </section>
      ) : (
        <section className="ttm-app-likes__hero">
          <PhotoStack photos={[]} blurred={false} />
          <h2 className="ttm-app-likes__hero-title">{t("likesEmptyTitle")}</h2>
          <p className="ttm-app-likes__hero-body">{t("likesEmptyBody")}</p>
          <Link href="/app" className="ttm-app-likes__btn ttm-app-likes__btn--primary">
            {t("likesDiscoverCta")}
          </Link>
        </section>
      )}

      {!premium && (
        <button type="button" className="ttm-app-likes__premium" onClick={onOpenPremium}>
          <span className="ttm-app-likes__crown" aria-hidden>
            <Crown strokeWidth={1.8} />
          </span>
          <span className="ttm-app-likes__premium-text">
            <span className="ttm-app-likes__premium-title">{t("appLikesPremiumTitle")}</span>
            {(
              ["appLikesPremiumPerk1", "appLikesPremiumPerk2", "appLikesPremiumPerk3"] as const
            ).map((k) => (
              <span key={k} className="ttm-app-likes__perk">
                <Check aria-hidden strokeWidth={2.4} />
                {t(k)}
              </span>
            ))}
          </span>
          <ChevronRight aria-hidden className="ttm-app-likes__chevron" strokeWidth={1.8} />
        </button>
      )}
    </div>
  )
}

"use client"

import "./app-feed-story.css"
import { useEffect, useMemo, useState } from "react"
import { localizeInterestName } from "@/client/lib/interest-labels"
import { motion, type MotionValue } from "motion/react"
import { Info, ShieldCheck } from "lucide-react"
import { ProfilePhotoImage } from "@/client/components/ui/profile-photo-image"
import { VerifiedBadge } from "@/client/components/ui/verified-badge"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { getProfileDisplayAbout } from "@/client/lib/swipe-profile-display"
import { getSwipeProfilePhotos } from "@/client/lib/swipe-profile-photos"
import { DATING_PURPOSES, type DatingPurpose } from "@/client/lib/interests/types"
import { useI18n } from "@/client/lib/i18n"
import { cn } from "@/client/lib/utils"

/** Where the story card is (reported to the deck: the hint below the card, "Photo N" for likes). */
export type StoryPosition = { index: number; total: number; photo: number }

type AppFeedCardProps = {
  profile: SwipeProfile
  likeLabel: string
  nopeLabel: string
  safetyAria: string
  likeOpacity?: MotionValue<number>
  nopeOpacity?: MotionValue<number>
  onOpenSafety?: () => void
  onOpenProfile?: (photoIndex: number) => void
  onStoryChange?: (position: StoryPosition) => void
}

type Chapter =
  | { kind: "photo"; photo: number }
  | { kind: "about" }
  | { kind: "interests"; photo: number | null }
  | { kind: "prompt"; photo: number | null }

const MAX_CHAPTERS = 6

/**
 * The person as a short story: cover photo → about → interests (what you share first) → the
 * "little touch" answer → the remaining photos. Tap right/left to move; chapters without data are
 * skipped, so a profile with photos only behaves like a plain photo card.
 */
function buildChapters(profile: SwipeProfile, photoCount: number, about: string): Chapter[] {
  const chapters: Chapter[] = [{ kind: "photo", photo: 0 }]
  let nextPhoto = 1
  const takePhoto = () => (nextPhoto < photoCount ? nextPhoto++ : null)
  const purpose = readPurpose(profile.purpose)
  if (about || purpose) chapters.push({ kind: "about" })
  if (profile.interests.length > 0) chapters.push({ kind: "interests", photo: takePhoto() })
  if (profile.promptFavorite?.trim()) chapters.push({ kind: "prompt", photo: takePhoto() })
  while (nextPhoto < photoCount && chapters.length < MAX_CHAPTERS) {
    chapters.push({ kind: "photo", photo: nextPhoto++ })
  }
  return chapters
}

function readPurpose(p: string | null | undefined): DatingPurpose | null {
  return p && p !== "unknown" && (DATING_PURPOSES as readonly string[]).includes(p) ? (p as DatingPurpose) : null
}

function chapterPhoto(chapter: Chapter): number | null {
  return chapter.kind === "photo" ? chapter.photo : chapter.kind === "about" ? null : chapter.photo
}

/**
 * Swipe card of the native app / installed PWA (rendered only when html[data-ttm-app] is set).
 * Shows only real profile data: photos, name, age, verification, city, distance, bio, interests,
 * the "little touch" answer.
 */
export function AppFeedCard({
  profile,
  likeLabel,
  nopeLabel,
  safetyAria,
  likeOpacity,
  nopeOpacity,
  onOpenSafety,
  onOpenProfile,
  onStoryChange,
}: AppFeedCardProps) {
  const { t, locale } = useI18n()
  const photos = getSwipeProfilePhotos(profile)
  const about = getProfileDisplayAbout(profile)
  const chapters = useMemo(
    () => buildChapters(profile, photos.length, about ?? ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile.id, photos.length, about, profile.interests.length, profile.promptFavorite, profile.purpose]
  )
  const [index, setIndex] = useState(0)
  const hasDistance = Boolean(profile.distance && profile.distance !== "—")
  const commonNames = (profile.commonInterests ?? []).map((c) => c.name)
  // What the two people share (from the server), as plain words: "горы, джаз".
  const common = commonNames.slice(0, 3).map((name) => localizeInterestName(name, locale).toLowerCase())

  useEffect(() => {
    setIndex(0)
  }, [profile.id])

  const safeIndex = Math.min(index, chapters.length - 1)
  const chapter = chapters[safeIndex] ?? chapters[0]
  const photoIdx = chapterPhoto(chapter)
  // The photo a like refers to: the one on screen, else the cover.
  const reportedPhoto = photoIdx ?? 0

  useEffect(() => {
    onStoryChange?.({ index: safeIndex, total: chapters.length, photo: reportedPhoto })
  }, [safeIndex, chapters.length, reportedPhoto, onStoryChange])

  const many = chapters.length > 1
  const go = (delta: number) => setIndex((i) => Math.min(Math.max(i + delta, 0), chapters.length - 1))
  const purpose = readPurpose(profile.purpose)

  const miniHead = (
    <div className="kr-story__mini">
      {photos[0] ? (
        <span className="kr-story__mini-photo">
          <ProfilePhotoImage src={photos[0]} className="object-cover" sizes="40px" />
        </span>
      ) : null}
      <span className="truncate">
        {profile.name}
        {profile.age ? `, ${profile.age}` : ""}
      </span>
    </div>
  )

  const inlinePhoto = (i: number | null) =>
    i != null && photos[i] ? (
      <span className="kr-story__inline-photo">
        <ProfilePhotoImage src={photos[i]} className="object-cover object-[center_25%]" sizes="(max-width: 640px) 90vw, 380px" />
      </span>
    ) : null

  let body: React.ReactNode
  if (chapter.kind === "photo") {
    const cover = photos[chapter.photo] ?? profile.image
    const isCover = chapter.photo === 0
    body = (
      <>
        <ProfilePhotoImage
          key={cover}
          src={cover}
          className="ttm-app-swipe__photo object-cover object-[center_20%] select-none pointer-events-none"
          sizes="(max-width: 640px) 100vw, 420px"
          priority={isCover}
        />
        <div className="ttm-app-swipe__scrim" aria-hidden />
        <div className="ttm-app-swipe__info">
          <div className="ttm-app-swipe__text">
            <h2 className="ttm-app-swipe__name">
              <span className="truncate">{profile.name}</span>
              {profile.photoVerified === true && (
                <VerifiedBadge size={22} title={t("photoVerifiedLabel")} className="shrink-0" />
              )}
            </h2>
            <p className="ttm-app-swipe__place">
              <span className="truncate">
                {[String(profile.age), profile.location || null, hasDistance ? profile.distance : null]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </p>
            {/* Without the story chapters, the cover keeps the short bio and what you share. */}
            {isCover && !many && about && <p className="ttm-app-swipe__bio">«{about}»</p>}
            {isCover && common.length > 0 && (
              <p className="ttm-app-swipe__common">
                {t("appFeedCommon")} <b>{common.join(", ")}</b>
              </p>
            )}
          </div>
          {onOpenProfile && (
            <button
              type="button"
              className={cn("ttm-app-swipe__open")}
              aria-label={t("lvProfileInfo")}
              onClick={(e) => {
                e.stopPropagation()
                onOpenProfile(chapter.photo)
              }}
            >
              <Info aria-hidden strokeWidth={1.8} />
            </button>
          )}
        </div>
      </>
    )
  } else if (chapter.kind === "about") {
    body = (
      <div className="kr-story__page">
        {miniHead}
        {about && (
          <>
            <p className="kr-story__label">{t("storyAbout")}</p>
            <p className="kr-story__big">{about}</p>
          </>
        )}
        {purpose && (
          <>
            <p className="kr-story__label">{t("datingPurposeLabel")}</p>
            <p className="kr-story__text">{t(`datingPurpose_${purpose}` as "datingPurpose_serious")}</p>
          </>
        )}
      </div>
    )
  } else if (chapter.kind === "interests") {
    const others = profile.interests.filter((n) => !commonNames.includes(n)).slice(0, 8)
    body = (
      <div className="kr-story__page">
        {miniHead}
        {commonNames.length > 0 && (
          <>
            <p className="kr-story__label">{t("storyCommon")}</p>
            <ul className="kr-story__chips">
              {commonNames.slice(0, 5).map((n) => (
                <li key={n} className="is-common">
                  {localizeInterestName(n, locale)}
                </li>
              ))}
            </ul>
          </>
        )}
        {others.length > 0 && (
          <>
            <p className="kr-story__label">{commonNames.length > 0 ? t("storyMoreInterests") : t("profileInterests")}</p>
            <ul className="kr-story__chips">
              {others.map((n) => (
                <li key={n}>{localizeInterestName(n, locale)}</li>
              ))}
            </ul>
          </>
        )}
        {inlinePhoto(chapter.photo)}
      </div>
    )
  } else {
    body = (
      <div className="kr-story__page">
        {miniHead}
        <p className="kr-story__label">{t("regPromptFavorite")}</p>
        <p className="kr-story__big">«{profile.promptFavorite?.trim()}»</p>
        {inlinePhoto(chapter.photo)}
      </div>
    )
  }

  return (
    <article
      className={cn("ttm-app-swipe", chapter.kind !== "photo" && "kr-story--text")}
      aria-label={`${profile.name}, ${profile.age}`}
      aria-roledescription={many ? t("storyRole") : undefined}
    >
      {body}

      {many && (
        <>
          <div
            className="kr-story__bars"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={chapters.length}
            aria-valuenow={safeIndex + 1}
            aria-label={t("storyProgress")
              .replace("{n}", String(safeIndex + 1))
              .replace("{total}", String(chapters.length))}
          >
            {chapters.map((_, i) => (
              <i key={i} className={i < safeIndex ? "is-done" : i === safeIndex ? "is-now" : undefined} />
            ))}
          </div>
          <button
            type="button"
            className="ttm-app-swipe__tap ttm-app-swipe__tap--prev"
            aria-label={t("storyPrev")}
            disabled={safeIndex === 0}
            onClick={(e) => {
              e.stopPropagation()
              go(-1)
            }}
          />
          <button
            type="button"
            className="ttm-app-swipe__tap ttm-app-swipe__tap--next"
            aria-label={t("storyNext")}
            disabled={safeIndex === chapters.length - 1}
            onClick={(e) => {
              e.stopPropagation()
              go(1)
            }}
          />
        </>
      )}

      {onOpenSafety && (
        <button
          type="button"
          className="ttm-app-swipe__safety"
          aria-label={safetyAria}
          onClick={(e) => {
            e.stopPropagation()
            onOpenSafety()
          }}
        >
          <ShieldCheck aria-hidden strokeWidth={1.7} />
        </button>
      )}

      {profile.isDemo && <span className="ttm-app-swipe__demo">{t("appFeedDemoProfile")}</span>}

      {likeOpacity && nopeOpacity && (
        <>
          <motion.span style={{ opacity: likeOpacity }} className="ttm-app-swipe__stamp ttm-app-swipe__stamp--like">
            {likeLabel}
          </motion.span>
          <motion.span style={{ opacity: nopeOpacity }} className="ttm-app-swipe__stamp ttm-app-swipe__stamp--nope">
            {nopeLabel}
          </motion.span>
        </>
      )}
    </article>
  )
}

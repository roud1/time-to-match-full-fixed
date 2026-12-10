import type { Locale } from "@/client/lib/i18n"
import type { TranslationKey } from "@/client/lib/i18n/messages"
import { localizeInterestName } from "@/client/lib/interest-labels"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import type { LikeReason } from "@/client/lib/likes/like-reason"

type T = (key: TranslationKey) => string

/** Text of a like reason in the viewer's language ("Теж люблю: гори", "Фото 2"…). */
export function likeReasonText(reason: LikeReason, t: T, locale: Locale): string {
  switch (reason.kind) {
    case "interest":
      return t("likeReasonInterest").replace(
        "{interest}",
        localizeInterestName(reason.interest ?? "", locale).toLowerCase()
      )
    case "photo":
      return t("likeReasonPhoto").replace("{n}", String((reason.photo ?? 0) + 1))
    case "about":
      return t("likeReasonAbout")
    case "prompt":
      return t("regPromptFavorite")
  }
}

/** The choices offered for one profile: shared interests, the photo on screen, about, the prompt. */
export function likeReasonOptions(profile: SwipeProfile, photoIndex: number): LikeReason[] {
  const out: LikeReason[] = []
  const common = (profile.commonInterests ?? []).slice(0, 3)
  for (const c of common) out.push({ kind: "interest", interest: c.name })
  const photos = profile.images?.length ? profile.images.length : 1
  out.push({ kind: "photo", photo: Math.min(Math.max(photoIndex, 0), photos - 1) })
  if ((profile.about ?? profile.bio ?? "").trim()) out.push({ kind: "about" })
  if (profile.promptFavorite?.trim()) out.push({ kind: "prompt" })
  return out
}

export function sameLikeReason(a: LikeReason | null, b: LikeReason | null): boolean {
  if (!a || !b) return false
  return a.kind === b.kind && (a.interest ?? "") === (b.interest ?? "") && (a.photo ?? 0) === (b.photo ?? 0)
}

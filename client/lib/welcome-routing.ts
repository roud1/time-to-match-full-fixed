import { PROFILE_READY_STRENGTH } from "@/client/lib/profile-completion-hints"
import { computeProfileStrength } from "@/client/lib/profile-completion"
import { getProfilePhotos } from "@/client/lib/profile-photos"
import type { StoredUserProfile } from "@/client/lib/user-profile"
import { isWelcomeSeen } from "@/client/lib/welcome-seen"

/**
 * Ready for the feed: strong enough AND at least one photo. Without a photo nobody sees the profile in
 * the feed, so a text-only profile (which can score 80 on strength alone) still goes through welcome,
 * whose first step asks for a photo.
 */
export function isProfileReady(profile: StoredUserProfile): boolean {
  return getProfilePhotos(profile).length > 0 && computeProfileStrength(profile) >= PROFILE_READY_STRENGTH
}

/** Post-auth destination: skip welcome when already seen or the profile is ready. */
export function postAuthPath(profile: StoredUserProfile | null): "/app" | "/welcome" {
  if (isWelcomeSeen()) return "/app"
  if (profile && isProfileReady(profile)) return "/app"
  return "/welcome"
}

export function shouldSkipWelcome(profile: StoredUserProfile | null): boolean {
  if (!profile) return false
  if (isWelcomeSeen()) return true
  return isProfileReady(profile)
}

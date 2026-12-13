import type { BuyFreezesResponse, MeResponse } from "@/client/lib/user/types"
import { cityFieldsFromServer, isKnownCityId } from "@/client/lib/cities"
import type { DatingPurpose } from "@/client/lib/interests/types"
import type { FreezePackageId } from "@/client/lib/freeze-packages"
import {
  applyServerUserToLocalProfile,
  getUserProfile,
  isLoggedIn,
  setSession,
} from "@/client/lib/user-profile"
import {
  addLocalFreezeBalance,
  getLocalFreezeBalance,
  getLocalLastFreezeAt,
} from "@/client/lib/user/local-freeze-wallet"
import { getFreezePackage } from "@/client/lib/freeze-packages"
import { getAppMode } from "@/client/lib/auth/client"
import { shareInflight } from "@/client/lib/inflight"
import { syncDemoSessionCookie } from "@/client/lib/user-profile"

function syncLocalFromServerUser(user: MeResponse["user"]): void {
  // Photos that only ever stayed on this phone (an older version did not send photos added after
  // sign-up to the server): keep them instead of wiping them with the server's empty list, and send
  // them now so other people and other devices see them.
  const serverPhotos = user.photos?.map((p) => p.url) ?? []
  const local = getUserProfile()
  const pendingLocal =
    serverPhotos.length === 0 &&
    local &&
    local.email.toLowerCase() === user.email.toLowerCase() &&
    (local.photoUrls?.length ?? 0) > 0
      ? local.photoUrls!
      : null
  if (pendingLocal) {
    void import("@/client/lib/profile/api").then(({ saveProfilePhotosToServer }) =>
      saveProfilePhotosToServer(pendingLocal)
    )
  }
  // Same for the city chosen from the list: it used to stay on the phone (only typed cities were sent),
  // so other people saw "—" instead of the city.
  const localCityId = local && local.email.toLowerCase() === user.email.toLowerCase() ? local.cityId : undefined
  if ((!user.location?.city || isKnownCityId(user.location.city)) && !(local?.customCity?.trim() && !isKnownCityId(local.customCity.trim())) && localCityId) {
    void Promise.all([import("@/client/lib/profile/api"), import("@/client/lib/cities")])
      .then(([{ patchProfileLocation }, { getCityLabel }]) => {
        const lang = (typeof document !== "undefined" ? document.documentElement.lang : "ru") || "ru"
        return patchProfileLocation({
          city: getCityLabel(localCityId, lang as Parameters<typeof getCityLabel>[1]),
        })
      })
      .catch(() => null)
  }
  applyServerUserToLocalProfile({
    name: user.name,
    email: user.email,
    purpose: (user.purpose ?? undefined) as DatingPurpose | undefined,
    gender: user.gender ?? undefined,
    lookingFor: user.lookingFor ?? undefined,
    aiInsightsConsent: user.aiInsightsConsent ?? false,
    ageMin: user.ageMin,
    ageMax: user.ageMax,
    maxDistance: user.maxDistance,
    dbInterestIds: user.interestIds,
    bio: user.bio ?? undefined,
    birthdate: user.birthDate ?? undefined,
    latitude: user.latitude ?? user.location?.latitude ?? undefined,
    longitude: user.longitude ?? user.location?.longitude ?? undefined,
    ...cityFieldsFromServer(user.location?.city),
    photoUrls: pendingLocal ?? serverPhotos,
  })
  if (!isLoggedIn()) setSession(user.email, true)
}

let lastMe: { user: MeResponse["user"]; at: number } | null = null

/**
 * The signed-in user from the last successful `/api/me` in this tab, if it is at most `maxAgeMs` old.
 * Lets screens that remount (e.g. back from the profile to the feed) render at once while
 * `fetchMe()` re-checks the session in the background.
 */
export function getRecentMe(maxAgeMs: number): MeResponse["user"] | null {
  if (!lastMe || Date.now() - lastMe.at > maxAgeMs) return null
  // Signed out (or another account) since then: never reuse it.
  const profile = getUserProfile()
  if (!isLoggedIn() || !profile || profile.email.toLowerCase() !== lastMe.user.email.toLowerCase()) {
    return null
  }
  return lastMe.user
}

export function fetchMe(): Promise<MeResponse["user"] | null> {
  return shareInflight("me", async () => {
    const user = await fetchMeOnce()
    lastMe = user && user.id !== "local" ? { user, at: Date.now() } : null
    return user
  })
}

async function fetchMeOnce(): Promise<MeResponse["user"] | null> {
  // Started in parallel with /api/me: the mode is only needed for the demo fallback below.
  const modePromise = getAppMode().catch(() => "production" as const)

  try {
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 8_000)
    const res = await fetch("/api/me", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
    window.clearTimeout(timeoutId)

    if (res.ok) {
      const data = (await res.json()) as MeResponse
      syncLocalFromServerUser(data.user)
      return data.user
    }

    if (res.status === 401) return null

    if ((await modePromise) === "production") return null
  } catch {
    if ((await modePromise) === "production") return null
  }

  if ((await modePromise) !== "demo") return null
  if (!isLoggedIn()) return null
  const profile = getUserProfile()
  if (!profile) return null

  syncDemoSessionCookie()

  return {
    id: "local",
    email: profile.email,
    name: profile.name,
    freeze_balance: getLocalFreezeBalance(),
    last_freeze_at: getLocalLastFreezeAt(),
    email_verified: true,
    has_push_subscription: false,
  }
}

export async function buyFreezes(
  packageId: FreezePackageId
): Promise<{ ok: true; newBalance: number } | { ok: false; message?: string }> {
  const pack = getFreezePackage(packageId)
  if (!pack) return { ok: false, message: "Unknown package" }

  const mode = await getAppMode().catch(() => "production" as const)

  try {
    const res = await fetch("/api/purchases/buy-freezes", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageId }),
    })
    const body = (await res.json()) as BuyFreezesResponse & { message?: string; error?: string }
    if (res.ok && body.success) {
      return { ok: true, newBalance: body.newBalance }
    }
    if (res.status === 401 || res.status === 503) {
      if (mode === "demo") {
        const newBalance = addLocalFreezeBalance(pack.count)
        return { ok: true, newBalance }
      }
      return { ok: false, message: body.message ?? "Purchase failed" }
    }
    return { ok: false, message: body.message ?? "Purchase failed" }
  } catch {
    if (mode === "demo") {
      const newBalance = addLocalFreezeBalance(pack.count)
      return { ok: true, newBalance }
    }
    return { ok: false, message: "Purchase failed" }
  }
}

import type { DiscoverFilters } from "@/client/lib/discover/types"
import type { findUserById } from "@/server/repositories/users"

type ViewerRow = NonNullable<Awaited<ReturnType<typeof findUserById>>>

export function parseIntParam(v: string | null): number | undefined {
  if (!v) return undefined
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : undefined
}

/**
 * Who the viewer wants to see when the request has no explicit gender filter:
 * profile.lookingFor ("men" / "women" / "all"), else the opposite of the viewer's gender.
 */
export function defaultShowGender(user: { gender: "male" | "female" | null; profile: Record<string, unknown> }) {
  const lookingFor = user.profile?.lookingFor
  if (lookingFor === "men") return "male" as const
  if (lookingFor === "women") return "female" as const
  if (lookingFor === "all") return undefined
  const own = user.gender ?? (user.profile?.gender === "male" || user.profile?.gender === "female" ? user.profile.gender : null)
  if (own === "male") return "female" as const
  if (own === "female") return "male" as const
  return undefined
}

function readPurposeFilter(value: string | null): string | undefined {
  return value && value !== "unknown" ? value : undefined
}


/** Search filters of a feed request (query string), with the viewer's saved settings as defaults. */
export function discoverFiltersFromQuery(user: ViewerRow, searchParams: URLSearchParams): DiscoverFilters {
  const genderParam = searchParams.get("gender")
  return {
    // Only a goal chosen in the search filters narrows the feed. The viewer's own goal (profile)
    // used to apply here too and hid everyone with another goal or none set — often the whole feed.
    purpose: readPurposeFilter(searchParams.get("purpose")),
    gender:
      genderParam === "male" || genderParam === "female"
        ? genderParam
        : genderParam === "all"
          ? undefined
          : defaultShowGender(user),
    ageMin:
      parseIntParam(searchParams.get("ageMin")) ??
      parseIntParam(searchParams.get("minAge")) ??
      user.age_min ??
      undefined,
    ageMax:
      parseIntParam(searchParams.get("ageMax")) ??
      parseIntParam(searchParams.get("maxAge")) ??
      user.age_max ??
      undefined,
    maxDistance: parseIntParam(searchParams.get("maxDistance")) ?? user.max_distance,
  }
}

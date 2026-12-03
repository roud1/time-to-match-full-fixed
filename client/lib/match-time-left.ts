/** How long a match has left, for the "sand" UI (chat list rings, chat timer bar). */

/** A match starts with 24 hours. */
export const MATCH_WINDOW_MS = 24 * 60 * 60 * 1000
/** Under this the sand turns warm ("late"): the conversation is about to disappear. */
export const MATCH_LOW_MS = 4 * 60 * 60 * 1000
/** Beyond this the match has no real deadline (e.g. admin test matches): shown as "no limit". */
export const MATCH_UNLIMITED_MS = 30 * 24 * 60 * 60 * 1000

export type TimeLeft = {
  ms: number
  /** 0–1 of the 24-hour window (capped at 1 after extensions). */
  fraction: number
  low: boolean
  expired: boolean
  /** No real deadline (far in the future). */
  unlimited: boolean
  hours: number
  minutes: number
  seconds: number
}

export function timeLeft(expiresAt: string | number | Date | null | undefined, now: number): TimeLeft | null {
  if (expiresAt == null) return null
  const end = typeof expiresAt === "number" ? expiresAt : new Date(expiresAt).getTime()
  if (!Number.isFinite(end)) return null
  const ms = Math.max(0, end - now)
  const total = Math.floor(ms / 1000)
  return {
    ms,
    fraction: Math.min(1, ms / MATCH_WINDOW_MS),
    low: ms > 0 && ms < MATCH_LOW_MS,
    expired: ms === 0,
    unlimited: ms > MATCH_UNLIMITED_MS,
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

/** "17 ч" / "45 мин" from the app's short unit labels. */
export function shortLeft(left: TimeLeft, units: { h: string; min: string; none?: string }): string {
  if (left.unlimited) return units.none ?? "∞"
  if (left.hours >= 1) return units.h.replace("{n}", String(left.hours))
  return units.min.replace("{n}", String(Math.max(1, left.minutes)))
}

/** "16:40:12" */
export function clockLeft(left: TimeLeft): string {
  if (left.unlimited) return "∞"
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(left.hours)}:${p(left.minutes)}:${p(left.seconds)}`
}

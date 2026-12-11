/**
 * The daily picks change at 19:00 in the viewer's own time zone. A "pick day" is the date on
 * which the current set started: before 19:00 local time that is yesterday.
 */

export const DAILY_PICKS_HOUR = 19
export const DEFAULT_TIME_ZONE = "Europe/Kyiv"

/** A valid IANA zone from the client, else the default. */
export function readTimeZone(value: string | null | undefined): string {
  if (!value || value.length > 64) return DEFAULT_TIME_ZONE
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value })
    return value
  } catch {
    return DEFAULT_TIME_ZONE
  }
}

type Wall = { y: number; m: number; d: number; h: number; min: number; s: number }

function wallClock(now: Date, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, min: get("minute"), s: get("second") }
}

function isoDate(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
}

/** The pick day (YYYY-MM-DD) and the moment the next set appears. */
export function pickWindow(now: Date, timeZone: string): { day: string; nextAt: Date } {
  const w = wallClock(now, timeZone)
  // Offset of the zone right now: the wall clock read as UTC minus the real instant.
  const offsetMs = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(now.getTime() / 1000) * 1000
  const started = w.h >= DAILY_PICKS_HOUR
  const dayDate = new Date(Date.UTC(w.y, w.m - 1, w.d + (started ? 0 : -1)))
  const next = new Date(Date.UTC(w.y, w.m - 1, w.d + (started ? 1 : 0), DAILY_PICKS_HOUR, 0, 0))
  return {
    day: isoDate(dayDate.getUTCFullYear(), dayDate.getUTCMonth() + 1, dayDate.getUTCDate()),
    nextAt: new Date(next.getTime() - offsetMs),
  }
}

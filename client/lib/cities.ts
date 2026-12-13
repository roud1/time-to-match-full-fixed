import type { Locale } from "@/client/lib/i18n/config"
import { localeToBcp47 } from "@/client/lib/i18n/config"
import { pickLocalized } from "@/client/lib/i18n/pick-localized"
import type { GeoPosition } from "@/client/lib/geo"
import { UA_CITIES } from "@/client/lib/ua-cities-data"

export const CITIES = UA_CITIES

export type CityId = (typeof CITIES)[number]["id"]
export const CUSTOM_CITY_ID = "other" as const
export type CitySelectValue = CityId | typeof CUSTOM_CITY_ID | ""

export function getProfileCityName(
  profile: { cityId?: CityId; customCity?: string },
  locale: Locale
): string {
  // A list id stored as a typed city ("bar") still shows as the city's name.
  if (profile.customCity?.trim()) return cityDisplayName(profile.customCity, locale)
  if (profile.cityId) return getCityLabel(profile.cityId, locale)
  return ""
}

export function getCityLabel(id: CityId, locale: Locale): string {
  const city = CITIES.find((c) => c.id === id)
  if (!city) return id
  return pickLocalized(locale, city)
}

export function getCityCoords(id: CityId): GeoPosition | null {
  const city = CITIES.find((c) => c.id === id)
  if (!city) return null
  return { lat: city.lat, lng: city.lng }
}

function cityNameVariants(city: (typeof CITIES)[number]): string[] {
  return [city.ru, city.uk, city.en, city.id].map((v) => v.toLowerCase())
}

export function findCityIdFromName(name: string | null | undefined): CityId | null {
  if (!name) return null
  const normalized = name.trim().toLowerCase()
  if (!normalized) return null

  for (const city of CITIES) {
    const variants = cityNameVariants(city)
    if (variants.includes(normalized)) return city.id
  }

  for (const city of CITIES) {
    const variants = cityNameVariants(city)
    if (variants.some((v) => v.startsWith(normalized) || normalized.startsWith(v))) {
      return city.id
    }
  }

  return null
}

export function filterCities(query: string, locale: Locale, limit = 12) {
  const cities = getCitiesForLocale(locale)
  const q = query.trim().toLowerCase()
  if (!q) return cities.slice(0, limit)

  const scored = cities
    .map((city) => {
      const label = city.label.toLowerCase()
      let score = 0
      if (label === q) score = 100
      else if (label.startsWith(q)) score = 80
      else if (label.includes(q)) score = 50
      return { city, score }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.city.label.localeCompare(b.city.label, localeToBcp47(locale)))

  return scored.slice(0, limit).map((row) => row.city)
}

export function getCitiesForLocale(locale: Locale) {
  return CITIES.map((city) => ({
    id: city.id,
    label: getCityLabel(city.id, locale),
  })).sort((a, b) => a.label.localeCompare(b.label, localeToBcp47(locale)))
}

/**
 * The built-in city nearest to a position, if one lies within `maxKm` (the city list covers
 * Ukraine). Used instead of an online reverse-geocoding service: coordinates never leave the phone.
 */
export function nearestCityId(position: GeoPosition, maxKm = 40): CityId | null {
  const rad = Math.PI / 180
  let best: CityId | null = null
  let bestKm = maxKm
  for (const city of CITIES) {
    const dLat = (city.lat - position.lat) * rad
    const dLng = (city.lng - position.lng) * rad
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(position.lat * rad) * Math.cos(city.lat * rad) * Math.sin(dLng / 2) ** 2
    const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)))
    if (km <= bestKm) {
      bestKm = km
      best = city.id
    }
  }
  return best
}

/** True when `value` is the id of a city from the built-in list (e.g. "bar", "kyiv"). */
export function isKnownCityId(value: string | null | undefined): value is CityId {
  return Boolean(value) && CITIES.some((c) => c.id === value)
}

/**
 * A city as shown to people. The server stores a city picked from the list by its id and returns that id
 * as the city name, so "bar" must become "Бар" / "Bar"; typed cities and "—" pass through unchanged.
 */
export function cityDisplayName(raw: string | null | undefined, locale?: Locale): string {
  const value = raw?.trim() ?? ""
  // Some rows hold the id with a capital letter ("Kyiv"): match the list case-insensitively.
  const id = isKnownCityId(value) ? value : value.toLowerCase()
  if (!isKnownCityId(id)) return value
  const lang =
    locale ?? ((typeof document !== "undefined" && (document.documentElement.lang as Locale)) || "ru")
  return getCityLabel(id, lang)
}

/** Server city → local profile fields: a list id becomes `cityId`, anything else is a typed city. */
export function cityFieldsFromServer(raw: string | null | undefined): { cityId?: CityId; customCity?: string } {
  const value = raw?.trim()
  if (!value) return {}
  return isKnownCityId(value) ? { cityId: value, customCity: "" } : { customCity: value }
}

"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  type GeoPosition,
  localeFromCountryCode,
  parseStoredPosition,
  storePosition,
} from "@/client/lib/geo"
import { getCityCoords, getCityLabel, getProfileCityName, nearestCityId } from "@/client/lib/cities"
import type { Locale } from "@/client/lib/i18n/config"
import { isLocationSettled, markLocationSettled } from "@/client/lib/location-settled"
import { getUserProfile } from "@/client/lib/user-profile"

export type LocationStatus =
  | "idle"
  | "loading"
  | "ready"
  | "denied"
  | "unsupported"
  | "error"

const COUNTRY_KEY = "user-country-code"

function readStoredCountryCode(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(COUNTRY_KEY)
}

function storeCountryCode(code: string | null) {
  if (typeof window === "undefined") return
  if (code) localStorage.setItem(COUNTRY_KEY, code)
  else localStorage.removeItem(COUNTRY_KEY)
}

type UseUserLocationOptions = {
  locale: Locale
  onLocaleSuggestion?: (locale: Locale) => void
  /** If false, only restores cached coords — no GPS prompt on load. */
  autoRequest?: boolean
}

/**
 * City name (and country) for a position, worked out on the phone from the built-in city list.
 * It replaces an online lookup (nominatim.openstreetmap.org) that the site's security policy never
 * allowed — it only failed with console errors — and that would have sent the coordinates to a
 * third party. Outside the listed cities the name stays empty, as before.
 */
async function reverseGeocode(
  position: GeoPosition,
  locale: Locale
): Promise<{ city: string | null; countryCode: string | null }> {
  const id = nearestCityId(position)
  if (!id) return { city: null, countryCode: null }
  return { city: getCityLabel(id, locale), countryCode: "UA" }
}

export function useUserLocation({
  locale,
  onLocaleSuggestion,
  autoRequest = false,
}: UseUserLocationOptions) {
  const [status, setStatus] = useState<LocationStatus>("idle")
  const [position, setPosition] = useState<GeoPosition | null>(null)
  const [city, setCity] = useState<string | null>(null)
  const [countryCode, setCountryCode] = useState<string | null>(() => readStoredCountryCode())
  const localeSuggested = useRef(false)
  const initialized = useRef(false)
  const onLocaleSuggestionRef = useRef(onLocaleSuggestion)
  const localeRef = useRef(locale)
  /** The position being applied right now: set synchronously, before storePosition() fires
   *  "ttm-location-settled", so the handler below does not apply it again (that loop used to
   *  overflow the call stack right after registration). */
  const positionRef = useRef<GeoPosition | null>(null)

  useEffect(() => {
    onLocaleSuggestionRef.current = onLocaleSuggestion
    localeRef.current = locale
  })

  const applyPosition = useCallback(
    async (coords: GeoPosition, suggestLocale: boolean) => {
      positionRef.current = coords
      setPosition(coords)
      storePosition(coords)

      try {
        const { city: resolvedCity, countryCode } = await reverseGeocode(
          coords,
          localeRef.current
        )
        setCity(resolvedCity)
        if (countryCode) {
          setCountryCode(countryCode)
          storeCountryCode(countryCode)
        }
        setStatus("ready")

        if (
          suggestLocale &&
          !localeSuggested.current &&
          !localStorage.getItem("locale") &&
          onLocaleSuggestionRef.current
        ) {
          const suggested = localeFromCountryCode(countryCode ?? undefined)
          if (suggested) {
            localeSuggested.current = true
            onLocaleSuggestionRef.current(suggested)
          }
        }
      } catch {
        setStatus("ready")
      }
    },
    []
  )

  const requestLocation = useCallback((options?: { force?: boolean }) => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      setStatus("unsupported")
      return
    }

    if (!options?.force && isLocationSettled()) {
      return
    }

    setStatus("loading")

    navigator.geolocation.getCurrentPosition(
      (result) => {
        markLocationSettled()
        void applyPosition(
          { lat: result.coords.latitude, lng: result.coords.longitude },
          true
        )
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          setStatus("denied")
        } else {
          setStatus("error")
        }
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
    )
  }, [applyPosition])

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true

    const cached = parseStoredPosition(
      typeof window !== "undefined"
        ? localStorage.getItem("user-position")
        : null
    )

    if (cached) {
      void applyPosition(cached, false)
      return
    }

    if (isLocationSettled()) {
      const profile = getUserProfile()
      if (profile?.cityId) {
        const coords = getCityCoords(profile.cityId)
        if (coords) {
          void applyPosition(coords, false)
          return
        }
      }
      const name = profile ? getProfileCityName(profile, localeRef.current) : ""
      if (name) setCity(name)
      setStatus("ready")
      return
    }

    if (autoRequest) {
      requestLocation()
    } else {
      setStatus("idle")
    }
  }, [applyPosition, requestLocation, autoRequest])

  useEffect(() => {
    if (!position) return
    void reverseGeocode(position, locale)
      .then(({ city: resolvedCity, countryCode: code }) => {
        if (resolvedCity) setCity(resolvedCity)
        if (code) {
          setCountryCode(code)
          storeCountryCode(code)
        }
      })
      .catch(() => {})
  }, [locale, position])

  const syncFromProfile = useCallback(() => {
    if (!isLocationSettled()) return
    if (position || positionRef.current) return

    const profile = getUserProfile()
    if (profile?.cityId) {
      const coords = getCityCoords(profile.cityId)
      if (coords) {
        void applyPosition(coords, false)
        return
      }
    }

    const name = profile ? getProfileCityName(profile, localeRef.current) : ""
    if (name) {
      setCity(name)
      setStatus("ready")
    }
  }, [applyPosition, position])

  useEffect(() => {
    syncFromProfile()
    window.addEventListener("ttm-location-settled", syncFromProfile)
    window.addEventListener("ttm-user-profile-changed", syncFromProfile)
    return () => {
      window.removeEventListener("ttm-location-settled", syncFromProfile)
      window.removeEventListener("ttm-user-profile-changed", syncFromProfile)
    }
  }, [syncFromProfile])

  return {
    status,
    position,
    city,
    countryCode,
    requestLocation,
  }
}

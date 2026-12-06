"use client"

import { useEffect } from "react"
import { applyLvTheme, applySkyPhase, readLvThemePref, resolveLvTheme } from "@/client/lib/lv-theme"

/** Keeps "follow the system" in sync when the phone switches between light and dark, and the sky
 *  phase (data-kr-sky) in step with the clock. */
export function LvThemeSync() {
  useEffect(() => {
    // Re-apply once mounted: the meta tags may not have existed yet when the head script ran.
    applyLvTheme(resolveLvTheme(readLvThemePref()))
    // The sky follows the clock: check it every few minutes.
    applySkyPhase()
    const sky = window.setInterval(() => applySkyPhase(), 5 * 60 * 1000)
    const mq = window.matchMedia?.("(prefers-color-scheme: light)")
    if (!mq) return () => window.clearInterval(sky)
    const onChange = () => {
      if (readLvThemePref() === "system") applyLvTheme(resolveLvTheme("system"))
    }
    mq.addEventListener?.("change", onChange)
    return () => {
      window.clearInterval(sky)
      mq.removeEventListener?.("change", onChange)
    }
  }, [])
  return null
}

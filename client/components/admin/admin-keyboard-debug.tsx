"use client"

import { useEffect, useState } from "react"
import { useI18n } from "@/client/lib/i18n"

const KEY = "ttm-kb-debug"

/**
 * On this device only: while the keyboard is open in a chat, show the measured numbers (visible
 * area, its offset, the room's position) in a small box at the top of the screen. Used to check
 * the iPhone keyboard layout (client/hooks/use-keyboard-viewport.ts) on a real phone.
 */
export function AdminKeyboardDebug() {
  const { t } = useI18n()
  const [on, setOn] = useState(false)

  useEffect(() => {
    try {
      setOn(window.localStorage.getItem(KEY) === "1")
    } catch {
      setOn(false)
    }
  }, [])

  const toggle = (next: boolean) => {
    setOn(next)
    try {
      if (next) window.localStorage.setItem(KEY, "1")
      else window.localStorage.removeItem(KEY)
    } catch {
      // Storage blocked: nothing to remember.
    }
  }

  return (
    <section className="ttm-admin-card" aria-labelledby="admin-kb-debug-title">
      <h2 id="admin-kb-debug-title" className="ttm-admin-title" style={{ fontSize: "1.25rem" }}>
        {t("adminKbDebugTitle")}
      </h2>
      <p className="ttm-admin-subtitle">{t("adminKbDebugText")}</p>
      <label style={{ display: "inline-flex", alignItems: "center", gap: "0.6rem", minHeight: 44, marginTop: "0.5rem" }}>
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} style={{ width: 22, height: 22 }} />
        <span>{t("adminKbDebugToggle")}</span>
      </label>
    </section>
  )
}

"use client"

import { useEffect, useState } from "react"
import { useI18n } from "@/client/lib/i18n"

type Part = "morning" | "day" | "evening" | "night"

/** Part of the day by the phone's clock: 4–11 morning, 11–17 day, 17–22 evening, else night. */
export function partOfDay(hour: number): Part {
  if (hour >= 4 && hour < 11) return "morning"
  if (hour >= 11 && hour < 17) return "day"
  if (hour >= 17 && hour < 22) return "evening"
  return "night"
}

const KEY = {
  morning: "skyGreetMorning",
  day: "skyGreetDay",
  evening: "skyGreetEvening",
  night: "skyGreetNight",
} as const

/** "Сутки" feed header: a greeting for the time of day instead of the logo bar. */
export function SkyGreeting() {
  const { t } = useI18n()
  // Rendered on the client only (the server does not know the phone's clock).
  const [part, setPart] = useState<Part | null>(null)
  useEffect(() => {
    const update = () => setPart(partOfDay(new Date().getHours()))
    update()
    const id = window.setInterval(update, 5 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <h1 className="kr-sky-greeting kr-sky-display" aria-live="off">
      {part ? t(KEY[part]) : " "}
    </h1>
  )
}

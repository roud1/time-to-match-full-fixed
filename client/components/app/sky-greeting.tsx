"use client"

import { useI18n } from "@/client/lib/i18n"

/** "Сутки" feed header: a short line about the shared day (with the moon at night, the sun by day). */
export function SkyGreeting() {
  const { t } = useI18n()
  return <h1 className="kr-sky-greeting kr-sky-display">{t("feedTagline")}</h1>
}

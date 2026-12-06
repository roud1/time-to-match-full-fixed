"use client"

import { useEffect } from "react"
import Link from "next/link"
import { StatusPage } from "@/client/components/system/status-page"
import { useI18n } from "@/client/lib/i18n"

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  const { t } = useI18n()
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <StatusPage code="500" title={t("errorPageTitle")} body={t("errorPageBody")}>
      <button type="button" onClick={reset}>
        {t("errorPageRetry")}
      </button>
      <Link href="/">{t("statusGoHome")}</Link>
    </StatusPage>
  )
}

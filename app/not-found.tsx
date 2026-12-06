"use client"

import Link from "next/link"
import { StatusPage } from "@/client/components/system/status-page"
import { useI18n } from "@/client/lib/i18n"

export default function NotFound() {
  const { t } = useI18n()
  return (
    <StatusPage code="404" title={t("notFoundTitle")} body={t("notFoundBody")}>
      <Link href="/">{t("statusGoHome")}</Link>
    </StatusPage>
  )
}

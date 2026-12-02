"use client"

import { useI18n } from "@/client/lib/i18n"
import { KairoLegalPage, KairoLegalSection } from "@/client/components/legal/kairo-legal-page"

/**
 * Public child safety standards (CSAE / CSAM). Google Play requires dating apps to publish them;
 * this page's address goes into the Play Console "Child safety standards" declaration.
 */
export default function ChildSafetyPage() {
  const { t } = useI18n()
  return (
    <KairoLegalPage title={t("csTitle")} updated={t("legalUpdated")}>
      <p className="kr-legal__lead">{t("csIntro")}</p>
      <KairoLegalSection title={t("csRulesTitle")}>
        <ul className="kr-legal__list">
          <li>{t("csRule1")}</li>
          <li>{t("csRule2")}</li>
          <li>{t("csRule3")}</li>
          <li>{t("csRule4")}</li>
        </ul>
      </KairoLegalSection>
      <KairoLegalSection title={t("csReportTitle")}>
        <p>{t("csReport")}</p>
      </KairoLegalSection>
      <KairoLegalSection title={t("csDangerTitle")}>
        <p>{t("csDanger")}</p>
      </KairoLegalSection>
    </KairoLegalPage>
  )
}

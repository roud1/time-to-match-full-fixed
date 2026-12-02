"use client"

import Link from "next/link"
import { useI18n } from "@/client/lib/i18n"
import { KairoLegalPage, KairoLegalSection } from "@/client/components/legal/kairo-legal-page"

/**
 * Public page (no sign-in needed) explaining how to delete a Kairo account and what is deleted.
 * Its address is the "Delete account URL" in the Google Play Data safety form.
 */
export default function DeleteAccountPage() {
  const { t } = useI18n()
  return (
    <KairoLegalPage title={t("delAccTitle")} updated={t("legalUpdated")}>
      <p className="kr-legal__lead">{t("delAccIntro")}</p>
      <KairoLegalSection title={t("delAccHowTitle")}>
        <ol className="kr-legal__steps">
          <li>{t("delAccStep1")}</li>
          <li>{t("delAccStep2")}</li>
          <li>{t("delAccStep3")}</li>
        </ol>
        <Link href="/settings" className="kr-legal__cta" data-testid="delete-account-cta">
          {t("delAccCta")}
        </Link>
      </KairoLegalSection>
      <KairoLegalSection title={t("delAccWhatTitle")}>
        <p>{t("delAccWhat")}</p>
      </KairoLegalSection>
      <KairoLegalSection title={t("delAccKeptTitle")}>
        <p>{t("delAccKept")}</p>
      </KairoLegalSection>
      <KairoLegalSection title={t("delAccNoAccessTitle")}>
        <p>
          {t("delAccNoAccess")} <Link href="/forgot-password">{t("loginForgotPassword")}</Link>
        </p>
      </KairoLegalSection>
    </KairoLegalPage>
  )
}

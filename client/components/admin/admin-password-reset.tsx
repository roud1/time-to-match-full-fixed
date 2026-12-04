"use client"

import { useState } from "react"
import { useI18n } from "@/client/lib/i18n"
import { CinematicButton } from "@/client/components/ui/cinematic-button"

type Result = { url: string; name: string; email: string }

/**
 * A one-time "set a new password" link for a user who cannot get the reset email. The admin passes
 * it on by hand; the password itself is chosen by the user and never seen here.
 */
export function AdminPasswordReset() {
  const { t } = useI18n()
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !email.trim()) return
    setBusy(true)
    setError(null)
    setResult(null)
    setCopied(false)
    try {
      const res = await fetch("/api/admin/password-reset", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      })
      if (res.status === 404) {
        setError(t("adminResetNotFound"))
        return
      }
      if (!res.ok) {
        setError(t("adminResetFailed"))
        return
      }
      setResult((await res.json()) as Result)
    } catch {
      setError(t("adminResetFailed"))
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.url)
      setCopied(true)
    } catch {
      /* clipboard blocked: the link is selectable */
    }
  }

  return (
    <section className="ttm-admin-card" aria-labelledby="admin-reset-title" data-testid="admin-password-reset">
      <h2 id="admin-reset-title" className="ttm-admin-title" style={{ fontSize: "1.25rem" }}>
        {t("adminResetTitle")}
      </h2>
      <p className="ttm-admin-subtitle">{t("adminResetHint")}</p>
      <form className="ttm-admin-reset__form" onSubmit={(e) => void create(e)} noValidate>
        <label className="ttm-admin-field" htmlFor="admin-reset-email">
          <span className="ttm-admin-field__label">{t("adminResetEmail")}</span>
          <input
            id="admin-reset-email"
            className="ttm-admin-field__input"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setError(null)
            }}
          />
        </label>
        <CinematicButton type="submit" variant="primary" size="compact" disabled={busy || !email.trim()}>
          {t("adminResetCreate")}
        </CinematicButton>
      </form>
      {error ? (
        <p className="ttm-admin-error" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="ttm-admin-reset__result" role="status">
          <p className="ttm-admin-subtitle">
            {t("adminResetFor")} {result.name} ({result.email})
          </p>
          <input
            className="ttm-admin-field__input ttm-admin-reset__link"
            readOnly
            value={result.url}
            data-testid="admin-reset-link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <CinematicButton variant="ghost" size="compact" onClick={() => void copy()}>
            {copied ? t("adminResetCopied") : t("adminResetCopy")}
          </CinematicButton>
        </div>
      ) : null}
    </section>
  )
}

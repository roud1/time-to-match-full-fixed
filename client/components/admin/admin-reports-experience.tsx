"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { useI18n } from "@/client/lib/i18n"
import type { TranslationKey } from "@/client/lib/i18n"
import { type AdminReport, type AdminReportsResponse, type ReportReason } from "@/client/lib/admin/types"
import { AdminAi } from "@/client/components/admin/admin-ai"
import { AdminPasswordReset } from "@/client/components/admin/admin-password-reset"
import { AdminTestProfile } from "@/client/components/admin/admin-test-profile"
import { AdminKeyboardDebug } from "@/client/components/admin/admin-keyboard-debug"
import { AdminVerificationQueue } from "@/client/components/admin/admin-verification-queue"
import { cn } from "@/client/lib/utils"
import "@/app/admin/admin.css"

const REASON_KEYS: Record<ReportReason, TranslationKey> = {
  harassment: "adminReasonHarassment",
  spam: "adminReasonSpam",
  fake: "adminReasonFake",
  inappropriate: "adminReasonInappropriate",
  other: "adminReasonOther",
}

type FetchError = "invalid_key" | "not_configured" | "no_database" | "fetch_failed" | "unauthenticated"

async function createAdminSession(apiKey: string): Promise<void> {
  const res = await fetch("/api/admin/session", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
  })

  if (res.status === 403) throw new Error("invalid_key")
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (body?.error === "admin_not_configured") throw new Error("not_configured")
    throw new Error("fetch_failed")
  }
}

async function clearAdminSession(): Promise<void> {
  await fetch("/api/admin/session", { method: "DELETE", credentials: "include" })
}

type ReportView = "pending" | "closed"
type ReportAction = "resolve" | "dismiss" | "ban" | "unban"

async function sendReportAction(id: string, action: ReportAction, note: string): Promise<void> {
  const res = await fetch(`/api/admin/reports/${encodeURIComponent(id)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, note: note.trim() || null }),
  })
  if (!res.ok) throw new Error("fetch_failed")
}

async function loadReports(view: ReportView = "pending"): Promise<AdminReportsResponse> {
  const res = await fetch(`/api/admin/reports${view === "closed" ? "?view=closed" : ""}`, {
    credentials: "include",
    cache: "no-store",
  })

  if (res.status === 403) throw new Error("unauthenticated")

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (body?.error === "admin_not_configured") throw new Error("not_configured")
    if (body?.error === "service_unavailable") throw new Error("no_database")
    throw new Error("fetch_failed")
  }

  return res.json() as Promise<AdminReportsResponse>
}

function formatReportTime(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso))
}

function displayName(name: string | null, id: string) {
  return name?.trim() || id.slice(0, 8)
}

function AdminLoginForm({
  onSubmit,
  error,
  loading,
}: {
  onSubmit: (key: string) => void
  error: FetchError | null
  loading: boolean
}) {
  const { t } = useI18n()
  const [key, setKey] = useState("")

  const errorMessage =
    error === "invalid_key"
      ? t("adminErrorInvalidKey")
      : error === "not_configured"
        ? t("adminErrorNotConfigured")
        : error === "no_database"
          ? t("adminErrorNoDatabase")
          : error === "fetch_failed"
            ? t("adminErrorFetch")
            : null

  return (
    <section className="ttm-admin-card ttm-admin-login" aria-labelledby="admin-login-title">
      <p className="ttm-admin-eyebrow">{t("adminEyebrow")}</p>
      <h1 id="admin-login-title" className="ttm-admin-title">
        {t("adminTitle")}
      </h1>
      <p className="ttm-admin-subtitle">{t("adminSubtitle")}</p>

      <form
        className="ttm-admin-login__form"
        onSubmit={(e) => {
          e.preventDefault()
          const trimmed = key.trim()
          if (trimmed.length >= 8) onSubmit(trimmed)
        }}
      >
        <label className="ttm-admin-field" htmlFor="admin-key">
          <span className="ttm-admin-field__label">{t("adminKeyLabel")}</span>
          <input
            id="admin-key"
            type="password"
            autoComplete="off"
            className="ttm-admin-field__input"
            placeholder={t("adminKeyPlaceholder")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            minLength={8}
            required
          />
        </label>

        {errorMessage ? (
          <p className="ttm-admin-error" role="alert">
            {errorMessage}
          </p>
        ) : null}

        <button className="ttm-admin-action ttm-admin-action--primary" type="submit" disabled={loading || key.trim().length < 8}>
          {loading ? t("adminLoading") : t("adminLogin")}
        </button>
      </form>
    </section>
  )
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  pending: "adminStatusPending",
  reviewed: "adminStatusReviewed",
  resolved: "adminStatusResolved",
  dismissed: "adminStatusDismissed",
}

function ReportCard({
  report,
  locale,
  onDone,
}: {
  report: AdminReport
  locale: string
  onDone: () => void
}) {
  const { t } = useI18n()
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState<ReportAction | null>(null)
  const [failed, setFailed] = useState(false)
  const pending = report.status === "pending"

  const run = async (action: ReportAction) => {
    if (action === "ban" && !window.confirm(t("adminBanConfirm").replace("{name}", displayName(report.reportedName, report.reportedUserId)))) return
    setBusy(action)
    setFailed(false)
    try {
      await sendReportAction(report.id, action, note)
      onDone()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <article className="ttm-admin-rep" data-testid="admin-report" data-report-id={report.id}>
      <div className="ttm-admin-rep__row">
        <span className="ttm-admin-rep__label">{t("adminColReporter")}</span>
        <span>{displayName(report.reporterName, report.reporterId)}</span>
      </div>
      <div className="ttm-admin-rep__row">
        <span className="ttm-admin-rep__label">{t("adminColReported")}</span>
        <span>
          {displayName(report.reportedName, report.reportedUserId)}
          {report.reportedReportCount > 1 ? (
            <span className="ttm-admin-rep__count">
              {" "}
              · {t("adminReportsAgainst").replace("{count}", String(report.reportedReportCount))}
            </span>
          ) : null}
          {report.reportedBlocked ? (
            <span className="ttm-admin-status ttm-admin-status--banned">{t("adminBanned")}</span>
          ) : null}
        </span>
      </div>
      <div className="ttm-admin-rep__row">
        <span className="ttm-admin-rep__label">{t("adminColReason")}</span>
        <span>{t(REASON_KEYS[report.reason] ?? "adminReasonOther")}</span>
      </div>
      <div className="ttm-admin-rep__text" data-testid="admin-report-comment">
        <span className="ttm-admin-rep__label">{t("adminColComment")}</span>
        <p>{report.comment?.trim() || t("adminNoComment")}</p>
      </div>
      {report.adminNotes?.trim() ? (
        <div className="ttm-admin-rep__text">
          <span className="ttm-admin-rep__label">{t("adminNoteLabel")}</span>
          <p>{report.adminNotes}</p>
        </div>
      ) : null}

      {pending ? (
        <label className="ttm-admin-rep__note">
          <span className="ttm-admin-rep__label">{t("adminNoteLabel")}</span>
          <input
            type="text"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("adminNotePlaceholder")}
          />
        </label>
      ) : null}

      <div className="ttm-admin-rep__actions">
        {pending ? (
          <>
            <button
              type="button"
              className="ttm-admin-action ttm-admin-action--primary"
              disabled={busy !== null}
              onClick={() => void run("resolve")}
              data-testid="admin-report-resolve"
            >
              {t("adminActionResolve")}
            </button>
            {report.reportedBlocked ? null : (
              <button
                type="button"
                className="ttm-admin-action ttm-admin-action--danger"
                disabled={busy !== null}
                onClick={() => void run("ban")}
                data-testid="admin-report-ban"
              >
                {t("adminActionBan")}
              </button>
            )}
            <button
              type="button"
              className="ttm-admin-action"
              disabled={busy !== null}
              onClick={() => void run("dismiss")}
              data-testid="admin-report-dismiss"
            >
              {t("adminActionDismiss")}
            </button>
          </>
        ) : null}
        {report.reportedBlocked ? (
          <button
            type="button"
            className="ttm-admin-action"
            disabled={busy !== null}
            onClick={() => void run("unban")}
            data-testid="admin-report-unban"
          >
            {t("adminActionUnban")}
          </button>
        ) : null}
      </div>
      {failed ? (
        <p className="ttm-admin-error" role="alert">
          {t("adminErrorFetch")}
        </p>
      ) : null}

      <div className="ttm-admin-rep__footer">
        <time dateTime={report.createdAt}>{formatReportTime(report.createdAt, locale)}</time>
        <span className={cn("ttm-admin-status", !pending && "ttm-admin-status--closed")}>
          {t(STATUS_KEYS[report.status] ?? "adminStatusPending")}
        </span>
      </div>
    </article>
  )
}

export function AdminReportsExperience() {
  const { t, locale } = useI18n()
  const [authenticated, setAuthenticated] = useState(false)
  const [reports, setReports] = useState<AdminReport[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<FetchError | null>(null)
  const [view, setView] = useState<ReportView>("pending")

  const dateLocale = locale === "ru" ? "ru-RU" : locale === "uk" ? "uk-UA" : "en-GB"

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    else setRefreshing(true)
    setError(null)

    try {
      const data = await loadReports(view)
      setReports(data.reports)
      setCount(data.count)
      setAuthenticated(true)
    } catch (err) {
      const code = (err as Error).message as FetchError
      if (code === "unauthenticated") {
        setAuthenticated(false)
        setReports([])
        setCount(0)
        setError(null)
      } else if (code === "invalid_key") {
        setAuthenticated(false)
        setReports([])
        setCount(0)
        setError("invalid_key")
      } else {
        setError(code as FetchError)
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [view])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleLogin = async (key: string) => {
    setLoading(true)
    setError(null)
    try {
      await createAdminSession(key)
      await refresh()
    } catch (err) {
      const code = (err as Error).message as FetchError
      setError(code === "invalid_key" ? "invalid_key" : (code as FetchError))
      setAuthenticated(false)
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = async () => {
    await clearAdminSession()
    setAuthenticated(false)
    setReports([])
    setCount(0)
    setError(null)
  }

  if (!authenticated) {
    return (
      <div className="ttm-admin">
        <AdminLoginForm onSubmit={(key) => void handleLogin(key)} error={error} loading={loading} />
      </div>
    )
  }

  return (
    <div className="ttm-admin">
      <header className="ttm-admin-header">
        <Link href="/settings" className="ttm-admin-back" aria-label={t("bdBack")}>
          <ArrowLeft aria-hidden />
        </Link>
        <div>
          <p className="ttm-admin-eyebrow">{t("adminEyebrow")}</p>
          <h1 className="ttm-admin-title">{t("adminReportsTitle")}</h1>
          <p className="ttm-admin-subtitle">
            {view === "pending"
              ? t("adminReportsCount").replace("{count}", String(count))
              : t("adminViewClosed")}
          </p>
        </div>
        <div className="ttm-admin-header__actions">
          <button className="ttm-admin-action" type="button"
            disabled={refreshing}
            onClick={() => void refresh(true)}
          >
            {refreshing ? t("adminLoading") : t("adminRefresh")}
          </button>
          <button className="ttm-admin-action" type="button" onClick={() => void handleLogout()}>
            {t("adminLogout")}
          </button>
        </div>
      </header>

      {error ? (
        <p className="ttm-admin-error ttm-admin-error--banner" role="alert">
          {error === "not_configured"
            ? t("adminErrorNotConfigured")
            : error === "no_database"
              ? t("adminErrorNoDatabase")
              : t("adminErrorFetch")}
        </p>
      ) : null}

      <section className={cn("ttm-admin-card", loading && "ttm-admin-card--loading")}>
        <div className="ttm-admin-tabs" role="tablist" aria-label={t("adminReportsTitle")}>
          {(["pending", "closed"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={cn("ttm-admin-tab", view === v && "ttm-admin-tab--on")}
              onClick={() => setView(v)}
              data-testid={`admin-reports-${v}`}
            >
              {t(v === "pending" ? "adminViewPending" : "adminViewClosed")}
            </button>
          ))}
        </div>
        {loading ? (
          <p className="ttm-admin-empty">{t("adminLoading")}</p>
        ) : reports.length === 0 ? (
          <p className="ttm-admin-empty">{t(view === "pending" ? "adminReportsEmpty" : "adminClosedEmpty")}</p>
        ) : (
          <div className="ttm-admin-replist">
            {reports.map((report) => (
              <ReportCard key={report.id} report={report} locale={dateLocale} onDone={() => void refresh(true)} />
            ))}
          </div>
        )}
      </section>

      <AdminAi />

      <AdminPasswordReset />

      <AdminTestProfile />

      <AdminKeyboardDebug />

      <AdminVerificationQueue />
    </div>
  )
}

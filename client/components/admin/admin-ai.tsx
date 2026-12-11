"use client"

import { useCallback, useEffect, useState } from "react"
import { useI18n } from "@/client/lib/i18n"
import type { TranslationKey } from "@/client/lib/i18n/messages"

type AiStatus = {
  configured: boolean
  provider: string | null
  model: string | null
  configuredModel: string | null
  usage: { feature: string; calls: number; cached: number }[]
  consentUsers: number
  lastError: { at: string; status: number | null; message: string } | null
}

const FEATURE_LABEL: Record<string, TranslationKey> = {
  blind_date_report: "adminAiF_blind_date_report",
  match_game_questions: "adminAiF_match_game_questions",
  connection_analysis: "adminAiF_connection_analysis",
  pulse_chat: "adminAiF_pulse_chat",
  admin_check: "adminAiF_admin_check",
  daily_picks: "adminAiF_daily_picks",
}

type CheckResult =
  | { ok: true; latencyMs: number }
  | { ok: false; error: string; status?: number | null; message?: string | null }

/**
 * AI provider status for admins: connected or not, the model, requests per feature in the last
 * 24 h (counts only), and a one-click check that the key and the model answer.
 */
export function AdminAi() {
  const { t, locale } = useI18n()
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<CheckResult | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ai", { credentials: "include", cache: "no-store" })
      if (!res.ok) throw new Error(String(res.status))
      setStatus((await res.json()) as AiStatus)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const runCheck = async () => {
    setChecking(true)
    setCheck(null)
    try {
      const res = await fetch("/api/admin/ai", { method: "POST", credentials: "include" })
      setCheck(res.ok ? ((await res.json()) as CheckResult) : { ok: false, error: `http_${res.status}` })
    } catch {
      setCheck({ ok: false, error: "network" })
    } finally {
      setChecking(false)
      void load()
    }
  }

  const failText = (c: Extract<CheckResult, { ok: false }>) => {
    if (c.error === "not_configured") return t("adminAiOff")
    if (c.error === "empty_reply") return t("adminAiCheckFail").replace("{message}", t("adminAiCheckEmpty"))
    const detail = [c.status, c.message].filter(Boolean).join(" ") || c.error
    return t("adminAiCheckFail").replace("{message}", detail)
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

  return (
    <section className="ttm-admin-card" aria-labelledby="admin-ai-title" data-testid="admin-ai">
      <h2 id="admin-ai-title" className="ttm-admin-title">
        {t("adminAiTitle")}
      </h2>
      {failed ? (
        <p className="ttm-admin-error" role="alert">
          {t("adminErrorFetch")}
        </p>
      ) : null}
      {status ? (
        <>
          <p className="ttm-admin-subtitle" data-testid="admin-ai-state">
            {status.configured
              ? t("adminAiOn").replace("{model}", status.model ?? t("adminAiAuto"))
              : t("adminAiOff")}
          </p>
          <div className="ttm-admin-ai__usage">
            <span className="ttm-admin-rep__label">{t("adminAiUsage")}</span>
            {status.usage.map((u) => (
              <div key={u.feature} className="ttm-admin-rep__row" data-testid={`admin-ai-usage-${u.feature}`}>
                <span className="ttm-admin-rep__label">{FEATURE_LABEL[u.feature] ? t(FEATURE_LABEL[u.feature]) : u.feature}</span>
                <span>{u.calls}</span>
              </div>
            ))}
          </div>
          <p className="ttm-admin-subtitle">{t("adminAiConsent").replace("{n}", String(status.consentUsers))}</p>
          {status.lastError ? (
            <p className="ttm-admin-subtitle" data-testid="admin-ai-last-error">
              {t("adminAiLastError")
                .replace("{time}", time(status.lastError.at))
                .replace("{message}", [status.lastError.status, status.lastError.message].filter(Boolean).join(" "))}
            </p>
          ) : null}
          {status.configuredModel && status.model && status.configuredModel !== status.model ? (
            <p className="ttm-admin-subtitle" data-testid="admin-ai-fallback">
              {t("adminAiFallback").replace("{configured}", status.configuredModel).replace("{model}", status.model)}
            </p>
          ) : null}
          {status.configured ? (
            <button
              className="ttm-admin-action ttm-admin-action--primary"
              type="button"
              disabled={checking}
              onClick={() => void runCheck()}
              data-testid="admin-ai-check"
            >
              {t("adminAiCheck")}
            </button>
          ) : null}
          {check ? (
            <p
              className={check.ok ? "ttm-admin-subtitle" : "ttm-admin-error"}
              role={check.ok ? "status" : "alert"}
              data-testid="admin-ai-check-result"
            >
              {check.ok
                ? t("adminAiCheckOk").replace("{sec}", (check.latencyMs / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }))
                : failText(check)}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

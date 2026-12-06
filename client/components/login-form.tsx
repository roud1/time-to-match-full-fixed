"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { motion } from "motion/react"
import { useHydrated } from "@/client/hooks/use-hydrated"
import { useI18n } from "@/client/lib/i18n"
import {
  clearCredentials,
  getUserProfile,
  hasRegisteredAccount,
  saveUserProfile,
  setSession,
  verifyLogin,
} from "@/client/lib/user-profile"
import { fetchMe } from "@/client/lib/user/api"
import { loginOnServer, localProfileFromAuthUser, resendVerificationEmail } from "@/client/lib/auth/client"
import { recordProfileActivity } from "@/client/lib/profile-life-store"
import { trackEvent } from "@/client/lib/analytics-client"
import { trackFunnelOnce } from "@/client/lib/analytics-funnel"
import { postAuthPath } from "@/client/lib/welcome-routing"
import { CinematicButton } from "@/client/components/ui/cinematic-button"
import { CinematicCard } from "@/client/components/ui/cinematic-card"
import { CinematicField } from "@/client/components/ui/cinematic-field"
import { Input } from "@/client/components/ui/input"
import { Checkbox } from "@/client/components/ui/checkbox"
import { AppLoginView } from "@/client/components/auth/app-login-view"
import { useLuviaUi, useTtmApp } from "@/client/hooks/use-ttm-app"

type FormData = {
  email: string
  password: string
  remember: boolean
}

type FormErrors = Partial<Record<keyof FormData, string>> & { form?: string }

export function LoginForm() {
  const { t } = useI18n()
  const router = useRouter()
  const hydrated = useHydrated()
  // Native app: the session is always remembered (no checkbox there). Luvia view: website + app.
  const inApp = useTtmApp()
  const luvia = useLuviaUi()
  const [errors, setErrors] = useState<FormErrors>({})
  const [loading, setLoading] = useState(false)
  const [redirecting, setRedirecting] = useState(false)
  // Email verification panel: shown when login returns email_not_verified
  const [verifyPanel, setVerifyPanel] = useState<{ email: string; password: string } | null>(null)
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "cooldown">("idle")
  const [cooldownSec, setCooldownSec] = useState(0)

  const [form, setForm] = useState<FormData>({
    email: "",
    password: "",
    remember: false,
  })

  const resolvePostAuthPath = () => postAuthPath(getUserProfile())

  useEffect(() => {
    if (!hydrated) return
    let cancelled = false

    async function checkAuth() {
      const me = await fetchMe()
      if (cancelled || !me) return
      setRedirecting(true)
      const target = resolvePostAuthPath()
      router.replace(target)
      window.setTimeout(() => {
        if (window.location.pathname === "/login") window.location.assign(target)
      }, 3000)
    }

    void checkAuth()
    const profile = getUserProfile()
    if (profile?.email) {
      setForm((prev) => ({ ...prev, email: profile.email }))
    }

    return () => {
      cancelled = true
    }
  }, [hydrated, router])

  useEffect(() => {
    if (!loading) return
    const id = window.setTimeout(() => setLoading(false), 12_000)
    return () => window.clearTimeout(id)
  }, [loading])

  const update = <K extends keyof FormData>(key: K, value: FormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined, form: undefined }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!hydrated || loading) return

    const next: FormErrors = {}

    if (!form.email.trim()) next.email = t("regErrorRequired")
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = t("regErrorEmail")
    if (!form.password) next.password = t("regErrorRequired")

    if (Object.keys(next).length > 0) {
      setErrors(next)
      return
    }

    setLoading(true)
    try {
      const serverResult = await loginOnServer({
        email: form.email.trim(),
        password: form.password,
      })

      if (serverResult.ok) {
        clearCredentials()
        await fetchMe()
        if (!getUserProfile()) {
          saveUserProfile(localProfileFromAuthUser(serverResult.user))
        }
        // Inside the app the session is always remembered (no checkbox on the app screen).
        setSession(form.email.trim(), form.remember || inApp)
        recordProfileActivity()
        trackEvent("login")
        trackFunnelOnce("login_complete")
        router.replace(resolvePostAuthPath())
        return
      }

      if (serverResult.demoFallback) {
        if (!hasRegisteredAccount()) {
          setErrors({ form: t("loginErrorNoAccount") })
          return
        }

        if (!verifyLogin(form.email, form.password)) {
          setErrors({ form: t("loginErrorInvalid") })
          return
        }

        setSession(form.email, form.remember || inApp)
        recordProfileActivity()
        trackEvent("login")
        trackFunnelOnce("login_complete")
        router.replace(resolvePostAuthPath())
        return
      }

      // Email not verified: show dedicated panel with resend action
      if (serverResult.errorCode === "email_not_verified") {
        setVerifyPanel({ email: form.email.trim(), password: form.password })
        return
      }

      // The app always shows the localized text for wrong credentials (the server message is English).
      setErrors({
        form:
          luvia && (serverResult.status === 401 || serverResult.status === 400)
            ? t("loginErrorInvalid")
            : serverResult.message ?? t("loginErrorInvalid"),
      })
    } finally {
      setLoading(false)
    }
  }

  if (!hydrated || redirecting) {
    return (
      <div className="w-full max-w-md">
        <CinematicCard variant="glass" className="p-8 text-center">
          <p className="ttm-type-muted">{t("loginLoading")}</p>
        </CinematicCard>
      </div>
    )
  }

  if (luvia && !verifyPanel) {
    return (
      <AppLoginView
        email={form.email}
        password={form.password}
        remember={inApp ? null : form.remember}
        onRememberChange={(v) => update("remember", v)}
        errors={errors}
        loading={loading}
        onEmailChange={(v) => update("email", v)}
        onPasswordChange={(v) => update("password", v)}
        onSubmit={handleSubmit}
      />
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="w-full max-w-md"
    >
      <CinematicCard variant="glass" className="p-6 md:p-8">
        <div className="text-center mb-8">
          <span className="ttm-badge-brand block mx-auto w-fit mb-4">SYNC</span>
          <h1 className="ttm-brand-title text-foreground mb-2">{t("loginPageTitle")}</h1>
          <p className="ttm-brand-caption">{t("loginPageSubtitle")}</p>
        </div>

        {/* Email verification panel — replaces the form when login says email_not_verified */}
        {verifyPanel ? (
          <div className="flex flex-col items-center gap-4 text-center px-2 py-4">
            <span aria-hidden style={{ fontSize: 34 }}>✉️</span>
            <p className="text-base font-semibold text-white/90">{t("verifyEmailTitle")}</p>
            <p className="text-sm text-white/50 leading-relaxed max-w-xs">
              {t("verifyEmailBody")}
            </p>
            <button
              type="button"
              disabled={resendState === "sending" || resendState === "cooldown"}
              onClick={async () => {
                setResendState("sending")
                const r = await resendVerificationEmail(verifyPanel)
                if (r.ok) {
                  setResendState("cooldown")
                  setCooldownSec(60)
                  const timer = setInterval(() => {
                    setCooldownSec((s) => {
                      if (s <= 1) {
                        clearInterval(timer)
                        setResendState("idle")
                        return 0
                      }
                      return s - 1
                    })
                  }, 1000)
                } else {
                  // Rate limited or failed — still show cooldown to avoid hammering
                  setResendState("cooldown")
                  setCooldownSec(r.message === "rate_limited" ? 900 : 30)
                  const timer = setInterval(() => {
                    setCooldownSec((s) => {
                      if (s <= 1) {
                        clearInterval(timer)
                        setResendState("idle")
                        return 0
                      }
                      return s - 1
                    })
                  }, 1000)
                }
              }}
              className="min-h-[48px] px-8 font-semibold text-sm disabled:opacity-50"
              style={{ background: "var(--ql-accent)", color: "var(--ql-accent-ink)", borderRadius: "var(--ql-r-btn)" }}
            >
              {resendState === "sending"
                ? "…"
                : resendState === "cooldown"
                  ? `${t("verifyEmailResendCooldown")} ${cooldownSec}s`
                  : t("verifyEmailResend")}
            </button>
            <button
              type="button"
              onClick={() => { setVerifyPanel(null); setResendState("idle") }}
              className="text-sm text-white/40 hover:text-white/70 min-h-[44px]"
            >
              {t("verifyEmailBack")}
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {errors.form && (
            <p className="text-sm text-red-400/95 font-light text-center px-2 leading-relaxed">
              {errors.form}
              {!hasRegisteredAccount() && (
                <>
                  {" "}
                  <Link href="/register" className="text-white/60 hover:underline">
                    {t("loginSignUp")}
                  </Link>
                </>
              )}
            </p>
          )}

          <CinematicField label={t("regEmail")} error={errors.email}>
            <Input
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder={t("regEmailPlaceholder")}
            />
          </CinematicField>

          <CinematicField label={t("regPassword")} error={errors.password}>
            <Input
              type="password"
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => update("password", e.target.value)}
              placeholder={t("regPasswordPlaceholder")}
            />
          </CinematicField>

          <div className="flex items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id="remember"
                checked={form.remember}
                onCheckedChange={(checked) => update("remember", checked === true)}
              />
              <label htmlFor="remember" className="ttm-type-muted cursor-pointer whitespace-nowrap">
                {t("loginRemember")}
              </label>
            </div>
            <Link href="/forgot-password" className="ttm-type-muted ttm-auth-forgot whitespace-nowrap hover:underline">
              {t("loginForgotPassword")}
            </Link>
          </div>

          <CinematicButton
            type="submit"
            variant="primary"
            size="mobile"
            className="w-full mt-1"
            disabled={loading}
          >
            {loading ? t("loginLoading") : t("loginSubmit")}
          </CinematicButton>
        </form>
        )}

        <p className="text-center ttm-type-muted mt-6">
          {t("loginNoAccount")}{" "}
          <Link href="/register" className="text-white/60 hover:underline">
            {t("loginSignUp")}
          </Link>
        </p>
      </CinematicCard>
    </motion.div>
  )
}

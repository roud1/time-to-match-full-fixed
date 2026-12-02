"use client"

/**
 * Lost connection while the app is open: a full-screen Kairo screen instead of silently broken
 * buttons. Two cases:
 *  - no internet (the browser reports offline);
 *  - the server does not answer (requests to /api fail or the host answers 502/503/504 — e.g. the
 *    server restarting or waking up) and a check of /api/ready confirms it.
 * It re-checks by itself (and at once when the network comes back), hides when the server answers
 * again, refreshes the data on screen and says so. A single failed request never shows it: the
 * check must fail too.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useI18n } from "@/client/lib/i18n"

type State = "ok" | "offline" | "server" | "checking"

const RETRY_DELAYS = [3, 5, 10, 15, 30]
const PROBE_TIMEOUT_MS = 8000

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false

export function ConnectionGuard() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [state, setState] = useState<State>("ok")
  const [retryIn, setRetryIn] = useState(0)
  const shownRef = useRef(false)
  const attemptRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const busyRef = useRef(false)
  const fetchRef = useRef<typeof fetch | null>(null)
  const checkRef = useRef<() => Promise<void>>(async () => {})

  const clearTimers = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (tickRef.current) clearInterval(tickRef.current)
    timerRef.current = null
    tickRef.current = null
  }

  const check = useCallback(async () => {
    if (busyRef.current) return
    clearTimers()
    setRetryIn(0)
    const schedule = (next: State) => {
      shownRef.current = true
      setState(next)
      let left = RETRY_DELAYS[Math.min(attemptRef.current, RETRY_DELAYS.length - 1)]
      attemptRef.current++
      setRetryIn(left)
      tickRef.current = setInterval(() => {
        left--
        if (left > 0) setRetryIn(left)
      }, 1000)
      timerRef.current = setTimeout(() => void checkRef.current(), left * 1000)
    }
    if (isOffline()) {
      schedule("offline")
      return
    }
    busyRef.current = true
    if (shownRef.current) setState("checking")
    const ctrl = new AbortController()
    const abort = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS)
    let healthy = false
    try {
      const res = await (fetchRef.current ?? fetch)(`/api/ready?ts=${Date.now()}`, {
        cache: "no-store",
        signal: ctrl.signal,
      })
      healthy = res.ok
    } catch {
      healthy = false
    } finally {
      clearTimeout(abort)
      busyRef.current = false
    }
    if (healthy) {
      attemptRef.current = 0
      if (shownRef.current) {
        shownRef.current = false
        setState("ok")
        toast.success(t("connRestored"))
        void queryClient.invalidateQueries()
      }
      return
    }
    schedule(isOffline() ? "offline" : "server")
  }, [queryClient, t])

  useEffect(() => {
    checkRef.current = check
  }, [check])

  useEffect(() => {
    // Watch the app's own API calls: a network failure or a gateway error triggers a check.
    const original = window.fetch
    fetchRef.current = original
    let pending: ReturnType<typeof setTimeout> | null = null
    const suspect = () => {
      if (pending || shownRef.current) return
      pending = setTimeout(() => {
        pending = null
        void checkRef.current()
      }, 300)
    }
    const isOwnApi = (input: RequestInfo | URL) => {
      try {
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, window.location.href)
        return url.origin === window.location.origin && url.pathname.startsWith("/api/") && url.pathname !== "/api/ready"
      } catch {
        return false
      }
    }
    const wrapped: typeof fetch = async (input, init) => {
      const own = isOwnApi(input)
      try {
        const res = await original(input, init)
        if (own && (res.status === 502 || res.status === 503 || res.status === 504)) suspect()
        return res
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === "AbortError"
        if (own && !aborted) suspect()
        throw err
      }
    }
    window.fetch = wrapped

    const onOffline = () => void checkRef.current()
    const onOnline = () => {
      attemptRef.current = 0
      void checkRef.current()
    }
    const onVisible = () => {
      if (document.visibilityState === "visible" && shownRef.current) {
        attemptRef.current = 0
        void checkRef.current()
      }
    }
    window.addEventListener("offline", onOffline)
    window.addEventListener("online", onOnline)
    document.addEventListener("visibilitychange", onVisible)
    if (isOffline()) void checkRef.current()
    return () => {
      if (window.fetch === wrapped) window.fetch = original
      if (pending) clearTimeout(pending)
      window.removeEventListener("offline", onOffline)
      window.removeEventListener("online", onOnline)
      document.removeEventListener("visibilitychange", onVisible)
      clearTimers()
    }
  }, [])

  if (state === "ok") return null

  const offline = state === "offline"
  const checking = state === "checking"
  return (
    <div
      className="kr-conn"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="kr-conn-title"
      aria-describedby="kr-conn-body"
      data-testid="connection-guard"
      data-state={state}
    >
      <div className="kr-conn__inner">
        {/* eslint-disable-next-line @next/next/no-img-element -- static logo, also shown offline */}
        <img className="kr-conn__logo" src="/kairo/kairo-logo.webp" alt="Kairo" width={156} height={63} />
        <div className="kr-conn__icon" aria-hidden="true">
          {checking ? (
            <svg className="kr-conn__spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M21 12a9 9 0 1 1-6.2-8.6" />
            </svg>
          ) : offline ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 2l20 20" />
              <path d="M8.5 16.4a5 5 0 0 1 7 0" />
              <path d="M5 12.9a10 10 0 0 1 5.2-2.7" />
              <path d="M19 12.9a10 10 0 0 0-2.1-1.6" />
              <path d="M2 8.8a15 15 0 0 1 4.2-2.6" />
              <path d="M22 8.8A15 15 0 0 0 10.7 5" />
              <path d="M12 20h.01" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17.5 19H8a6 6 0 1 1 1.4-11.8A6.5 6.5 0 0 1 21 11.5 4 4 0 0 1 17.5 19z" />
              <path d="M12 10v4" />
              <path d="M12 17h.01" />
            </svg>
          )}
        </div>
        <h2 id="kr-conn-title" className="kr-conn__title">
          {offline ? t("connOfflineTitle") : t("connServerTitle")}
        </h2>
        <p id="kr-conn-body" className="kr-conn__body">
          {offline ? t("connOfflineBody") : t("connServerBody")}
        </p>
        <button
          type="button"
          className="kr-conn__retry"
          disabled={checking}
          onClick={() => {
            attemptRef.current = 0
            void check()
          }}
        >
          {t("connRetry")}
        </button>
        <div className="kr-conn__status" aria-live="polite">
          {!checking && retryIn > 0 ? t("connRetryIn").replace("{s}", String(retryIn)) : ""}
        </div>
      </div>
    </div>
  )
}

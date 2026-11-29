"use client"

import Image from "@/client/components/ui/smart-image"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { ArrowRight, ShieldCheck, Timer, Users, Zap } from "lucide-react"
import { LanguageSwitcher } from "@/client/components/language-switcher"
import { useI18n } from "@/client/lib/i18n"
import { isLoggedIn } from "@/client/lib/user-profile"
import styles from "./kairo-home.module.css"

// The animation (and its ~45 KB of point data) loads after the page is shown.
/** Intro length for a signed-in user in the app: until just after the kiss. */
const INTRO_MS = 9300
const INTRO_REDUCED_MS = 2500
const LEAVE_FADE_MS = 700

const DAY_SECONDS = 24 * 60 * 60

/** "hh:mm:ss" for the illustrative countdown. */
function formatClock(seconds: number) {
  const pad = (v: number) => String(v).padStart(2, "0")
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`
}

/** The timer on the start screen: starts at 24:00:00 and ticks down once a second. */
function useCountdown() {
  const [left, setLeft] = useState(DAY_SECONDS)
  useEffect(() => {
    const started = Date.now()
    const tick = () => {
      const passed = Math.floor((Date.now() - started) / 1000)
      setLeft(DAY_SECONDS - (passed % DAY_SECONDS))
    }
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])
  return formatClock(left)
}

/**
 * iPhone home-screen app (standalone, translucent status bar): the browser reports a viewport one
 * status bar shorter than the screen it actually draws on, so a page sized to the viewport stops
 * short and leaves an empty band at the bottom. There the page takes the real screen height.
 */
function useStandaloneHeight() {
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean }
    if (nav.standalone !== true) return
    const measure = () => {
      const landscape = window.matchMedia("(orientation: landscape)").matches
      const screenH = landscape
        ? Math.min(window.screen.width, window.screen.height)
        : Math.max(window.screen.width, window.screen.height)
      setHeight(screenH > window.innerHeight ? screenH : null)
    }
    measure()
    window.addEventListener("resize", measure)
    window.addEventListener("orientationchange", measure)
    return () => {
      window.removeEventListener("resize", measure)
      window.removeEventListener("orientationchange", measure)
    }
  }, [])
  return height
}

const ParticleScene = dynamic(() => import("./particle-scene").then((m) => m.ParticleScene), { ssr: false })

/**
 * Public start page (Kairo) — website, installed PWA and the native app alike.
 * Layout follows the home reference: brand, headline, particle animation with the 24-hour timer
 * as an illustration of the match mechanic (it counts down from 24:00:00 while the page is open; nothing
 * is stored or sent), three facts, CTA.
 */
export function KairoHome() {
  const { t } = useI18n()
  const router = useRouter()
  const [loggedIn, setLoggedIn] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const heroRef = useRef<HTMLDivElement>(null)
  const clock = useCountdown()
  const fullHeight = useStandaloneHeight()
  const leaveTimer = useRef<number | undefined>(undefined)

  /** Fade the start screen out, then open the feed. */
  const goToApp = () => {
    if (leaveTimer.current !== undefined) window.clearTimeout(leaveTimer.current)
    setLeaving(true)
    leaveTimer.current = window.setTimeout(() => router.replace("/app"), LEAVE_FADE_MS)
  }

  useEffect(() => {
    const logged = isLoggedIn()
    setLoggedIn(logged)
    // Inside the app a signed-in user sees the start screen as an intro (the faces meet and
    // kiss), then it fades into the feed; the button skips the wait.
    if (!logged || !document.documentElement.hasAttribute("data-ttm-app")) return
    router.prefetch("/app")
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const timer = window.setTimeout(
      () => {
        setLeaving(true)
        leaveTimer.current = window.setTimeout(() => router.replace("/app"), LEAVE_FADE_MS)
      },
      reduce ? INTRO_REDUCED_MS : INTRO_MS
    )
    return () => {
      window.clearTimeout(timer)
      if (leaveTimer.current !== undefined) window.clearTimeout(leaveTimer.current)
    }
  }, [router])

  const features = [
    { Icon: Zap, label: t("lvHomeFeatFast") },
    { Icon: Users, label: t("lvHomeFeatMatch") },
    { Icon: ShieldCheck, label: t("lvHomeFeatSafe") },
  ]

  return (
    <main
      className={leaving ? `${styles.page} ${styles.leaving}` : styles.page}
      aria-labelledby="lv-home-title"
      style={fullHeight ? ({ "--kr-full-h": `${fullHeight}px` } as CSSProperties) : undefined}
    >
      {/* Full-screen particles behind the content; the scene centres on the hero area. */}
      <ParticleScene className={styles.scene} anchorRef={heroRef} />
      <div className={styles.lang}>
        <LanguageSwitcher embedded />
      </div>

      <header className={styles.brand}>
        <Image
          src="/kairo/kairo-logo.webp"
          alt="Kairo"
          width={660}
          height={268}
          priority
          sizes="(max-width: 380px) 200px, 240px"
          className={styles.logo}
        />
      </header>

      <section className={styles.intro}>
        <h1 id="lv-home-title" className="kr-display">
          {t("lvHomeHeadline")} <em>{t("lvHomeHeadlineAccent")}</em>
        </h1>
        <p>{t("lvHomeSubtitle")}</p>
      </section>

      <div className={styles.hero}>
        <div className={styles.stage} ref={heroRef} />
        <div className={styles.timer} role="img" aria-label={`24:00:00 — ${t("lvHomeTimerLabel")}`}>
          <strong className="kr-timer">
            <Timer aria-hidden strokeWidth={1.5} />
            {clock}
          </strong>
          <span>{t("lvHomeTimerLabel")}</span>
        </div>
      </div>

      <ul className={styles.features}>
        {features.map(({ Icon, label }) => (
          <li key={label}>
            <Icon aria-hidden strokeWidth={1.3} />
            <span>{label}</span>
          </li>
        ))}
      </ul>

      <footer className={styles.actions}>
        {loggedIn ? (
          <Link
            className={styles.cta}
            href="/app"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              goToApp()
            }}
          >
            {t("navApp")} <ArrowRight aria-hidden strokeWidth={1.8} />
          </Link>
        ) : (
          <>
            <Link className={styles.cta} href="/register">
              {t("lvHomeCta")} <ArrowRight aria-hidden strokeWidth={1.8} />
            </Link>
            <p>
              {t("regHasAccount")} <Link href="/login">{t("regSignIn")}</Link>
            </p>
          </>
        )}
      </footer>
    </main>
  )
}

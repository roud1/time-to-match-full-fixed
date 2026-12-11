"use client"

import Image from "@/client/components/ui/smart-image"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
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
  return { clock: formatClock(left), share: left / DAY_SECONDS }
}

const DIAL = 200
const DIAL_R = 92
const DIAL_C = 2 * Math.PI * DIAL_R

/**
 * Orbit design: the day as a dial of 24 hours around the particle scene. The gradient arc is the
 * time still left, a small star runs at its end. Decorative (the timer text carries the meaning).
 */
function DayOrbit({ share }: { share: number }) {
  const angle = -Math.PI / 2 + share * 2 * Math.PI
  const x = DIAL / 2 + Math.cos(angle) * DIAL_R
  const y = DIAL / 2 + Math.sin(angle) * DIAL_R
  return (
    <svg className={styles.dial} viewBox={`0 0 ${DIAL} ${DIAL}`} aria-hidden>
      <defs>
        <linearGradient id="kr-home-orbit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className={styles.dialStopA} />
          <stop offset="1" className={styles.dialStopB} />
        </linearGradient>
      </defs>
      <circle className={styles.dialTrack} cx={DIAL / 2} cy={DIAL / 2} r={DIAL_R} />
      <circle
        className={styles.dialArc}
        cx={DIAL / 2}
        cy={DIAL / 2}
        r={DIAL_R}
        stroke="url(#kr-home-orbit)"
        strokeDasharray={`${share * DIAL_C} ${DIAL_C}`}
        transform={`rotate(-90 ${DIAL / 2} ${DIAL / 2})`}
      />
      {Array.from({ length: 24 }, (_, h) => {
        const a = (h / 24) * 2 * Math.PI - Math.PI / 2
        const long = h % 6 === 0
        const r1 = DIAL_R - (long ? 7 : 3.5)
        return (
          <line
            key={h}
            className={long ? styles.dialTickMain : styles.dialTick}
            x1={DIAL / 2 + Math.cos(a) * r1}
            y1={DIAL / 2 + Math.sin(a) * r1}
            x2={DIAL / 2 + Math.cos(a) * DIAL_R}
            y2={DIAL / 2 + Math.sin(a) * DIAL_R}
          />
        )
      })}
      <circle className={styles.dialStar} cx={x} cy={y} r={5.5} />
    </svg>
  )
}

const ParticleScene = dynamic(() => import("./particle-scene").then((m) => m.ParticleScene), { ssr: false })

/**
 * Public start page (Kairo) — website, installed PWA and the native app alike.
 * Layout follows the home reference: brand, headline, particle animation inside a 24-hour orbit
 * (Orbit design, "the day as a dial") with the timer
 * as an illustration of the match mechanic (it counts down from 24:00:00 while the page is open; nothing
 * is stored or sent), three facts, CTA.
 */
export function KairoHome() {
  const { t } = useI18n()
  const router = useRouter()
  const [loggedIn, setLoggedIn] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const heroRef = useRef<HTMLDivElement>(null)
  const { clock, share } = useCountdown()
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
        <h1 id="lv-home-title" className="kr-display kr-sky-display">
          {t("lvHomeHeadline")} <em>{t("lvHomeHeadlineAccent")}</em>
        </h1>
        <p>{t("lvHomeSubtitle")}</p>
      </section>

      <div className={styles.hero}>
        <div className={styles.stage} ref={heroRef}>
          <DayOrbit share={share} />
        </div>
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

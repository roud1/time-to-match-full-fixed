"use client"

import Link from "next/link"
import { motion } from "motion/react"
import { Navbar } from "@/client/components/navbar"
import { Footer } from "@/client/components/footer"
import { TtmButton } from "@/client/components/ds/ttm-button"
import { useI18n } from "@/client/lib/i18n"

const FADE_UP = (delay = 0) => ({
  initial: { opacity: 0, y: 22 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.65, ease: [0.22, 1, 0.36, 1] as const },
})

const IN_VIEW = (delay = 0) => ({
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { delay, duration: 0.65, ease: [0.22, 1, 0.36, 1] as const },
})

export default function StoryPage() {
  const { t } = useI18n()

  return (
    <main className="min-h-screen bg-transparent">
      <Navbar />

      {/* ── Hero ── */}
      <section className="pt-32 pb-16 px-6 max-w-2xl mx-auto">
        <motion.p {...FADE_UP(0)} className="ttm-overline mb-4">
          {t("storyOverline")}
        </motion.p>
        <motion.h1
          {...FADE_UP(0.07)}
          className="text-4xl sm:text-5xl tracking-tight leading-[1.08] mb-6"
          style={{ color: "var(--ql-text)", fontFamily: "var(--ql-serif)", fontWeight: 500 }}
        >
          {t("storyHeroTitle")}
        </motion.h1>
        <motion.p {...FADE_UP(0.13)} className="ttm-body text-lg leading-relaxed">
          {t("storyHeroSub")}
        </motion.p>
      </section>

      {/* ── Why 24 hours ── */}
      <section className="max-w-2xl mx-auto px-6 pb-16">
        <motion.h2
          {...IN_VIEW()}
          className="text-2xl sm:text-3xl tracking-tight mb-8"
          style={{ color: "var(--ql-text)", fontWeight: 600 }}
        >
          {t("storyWhyTitle")}
        </motion.h2>

        <div className="space-y-8">
          {[
            { num: "01", titleKey: "storyWhy1Title", bodyKey: "storyWhy1Body" },
            { num: "02", titleKey: "storyWhy2Title", bodyKey: "storyWhy2Body" },
            { num: "03", titleKey: "storyWhy3Title", bodyKey: "storyWhy3Body" },
          ].map((item, i) => (
            <motion.div
              key={item.num}
              {...IN_VIEW(i * 0.07)}
              className="flex gap-5 items-start"
            >
              <span
                className="shrink-0 text-xs font-bold tabular-nums mt-1.5"
                style={{ color: "var(--ql-lilac)" }}
              >
                {item.num}
              </span>
              <div>
                <h3 className="text-base font-semibold mb-2" style={{ color: "var(--ql-text)" }}>
                  {t(item.titleKey as Parameters<typeof t>[0])}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: "var(--ql-text-2)" }}>
                  {t(item.bodyKey as Parameters<typeof t>[0])}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ── What we built ── */}
      <section className="max-w-2xl mx-auto px-6 pb-16">
        <motion.div
          {...IN_VIEW()}
          className="rounded-2xl p-6 sm:p-8 space-y-4"
          style={{
            background: "var(--ql-surface)",
            border: "1px solid var(--ql-line)",
            borderRadius: "var(--ql-r-card)",
          }}
        >
          <h2 className="text-xl font-semibold" style={{ color: "var(--ql-text)" }}>
            {t("storyBuiltTitle")}
          </h2>
          <p className="text-sm leading-relaxed" style={{ color: "var(--ql-text-2)" }}>
            {t("storyBuiltBody1")}
          </p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--ql-text-2)" }}>
            {t("storyBuiltBody2")}
          </p>
        </motion.div>
      </section>

      {/* ── Final CTA ── */}
      <section className="text-center pb-28 px-6">
        <motion.div {...IN_VIEW()} className="space-y-4">
          <p
            className="text-2xl tracking-tight"
            style={{ color: "var(--ql-text)", fontFamily: "var(--ql-serif)", fontWeight: 500 }}
          >
            {t("storyCtaTitle")}
          </p>
          <p className="text-sm max-w-sm mx-auto leading-relaxed" style={{ color: "var(--ql-text-2)" }}>
            {t("storyCtaSub")}
          </p>
          <div className="pt-2">
            <TtmButton href="/register">{t("storyCtaButton")}</TtmButton>
          </div>
          <p className="mt-4">
            <Link
              href="/"
              className="text-sm" style={{ color: "var(--ql-text-2)" }}
            >
              ← {t("storyBackHome")}
            </Link>
          </p>
        </motion.div>
      </section>

      <Footer />
    </main>
  )
}

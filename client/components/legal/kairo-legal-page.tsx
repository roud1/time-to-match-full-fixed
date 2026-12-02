"use client"

import type { ReactNode } from "react"
import { Navbar } from "@/client/components/navbar"
import { Footer } from "@/client/components/footer"

/** Public information page in the Kairo style (account deletion, child safety standards). */
export function KairoLegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="kr-legal">
      <Navbar />
      <article className="kr-legal__inner">
        <h1 className="kr-legal__title">{title}</h1>
        <p className="kr-legal__updated">{updated}</p>
        {children}
      </article>
      <Footer />
    </main>
  )
}

export function KairoLegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kr-legal__section">
      <h2 className="kr-legal__h2">{title}</h2>
      <div className="kr-legal__body">{children}</div>
    </section>
  )
}

"use client"

import type { ReactNode } from "react"
import { KairoMark } from "@/client/components/brand/kairo-mark"
import "./status-page.css"

/** Calm full-screen state (404, error) in the app palette: mark, code, title, one line, actions. */
export function StatusPage({ code, title, body, children }: { code: string; title: string; body: string; children: ReactNode }) {
  return (
    <main className="ql-status">
      <div className="ql-status__inner">
        <span className="ql-status__mark" aria-hidden>
          <KairoMark size={36} />
        </span>
        <p className="ql-status__code">{code}</p>
        <h1 className="ql-status__title">{title}</h1>
        <p className="ql-status__body">{body}</p>
        <div className="ql-status__actions">{children}</div>
      </div>
    </main>
  )
}

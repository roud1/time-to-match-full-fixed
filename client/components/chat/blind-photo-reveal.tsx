"use client"

import { useEffect, useState } from "react"
import "./app-chats.css"
import { useQueryClient } from "@tanstack/react-query"
import { useI18n } from "@/client/lib/i18n"
import { MATCHES_QUERY_KEY, useMatchForProfile } from "@/client/hooks/use-matches"
import type { MatchDto } from "@/server/matches/types"

/**
 * A match from a blind date whose photo reveal did not reach 100 % keeps both photos hidden.
 * Here each person can agree to show them; the photos open once both agreed (server decides).
 */
export function BlindPhotoReveal({ profileId }: { profileId: number }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const match = useMatchForProfile(profileId)
  const state = match?.blindPhotoReveal
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // While waiting for the other person, look again now and then.
  const waiting = Boolean(state?.hidden && state.mine)
  useEffect(() => {
    if (!waiting) return
    const id = window.setInterval(() => void qc.invalidateQueries({ queryKey: MATCHES_QUERY_KEY }), 20_000)
    return () => window.clearInterval(id)
  }, [waiting, qc])

  if (!match || !state?.hidden) return null

  const send = async (consent: boolean) => {
    setBusy(true)
    setFailed(false)
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(match.id)}/reveal-photo`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent }),
      })
      if (!res.ok) throw new Error(String(res.status))
      const next = (await res.json()) as NonNullable<MatchDto["blindPhotoReveal"]>
      qc.setQueryData<MatchDto[]>(MATCHES_QUERY_KEY, (list) =>
        list?.map((m) => (m.id === match.id ? { ...m, blindPhotoReveal: next } : m))
      )
      // Photos opened: reload the match so its photo URLs arrive.
      if (!next.hidden) await qc.invalidateQueries({ queryKey: MATCHES_QUERY_KEY })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const text = state.mine
    ? t("blindPhotoWaitingPeer")
    : state.peer
      ? t("blindPhotoPeerReady")
      : t("blindPhotoHidden")

  return (
    <div className="ttm-blind-photo-reveal" data-testid="blind-photo-reveal">
      <p className="ttm-blind-photo-reveal__text">{failed ? t("blindPhotoRevealFailed") : text}</p>
      {state.mine ? (
        <button type="button" className="ttm-blind-photo-reveal__btn is-quiet" disabled={busy} onClick={() => void send(false)}>
          {t("blindPhotoCancel")}
        </button>
      ) : (
        <button type="button" className="ttm-blind-photo-reveal__btn" disabled={busy} onClick={() => void send(true)}>
          {t("blindPhotoRevealAction")}
        </button>
      )}
    </div>
  )
}

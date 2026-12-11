"use client"

import { useState } from "react"
import Link from "next/link"
import { useI18n } from "@/client/lib/i18n"

type Status = { kind: "created"; name: string; shared: number; forYou: number } | { kind: "deleted" } | { kind: "error"; signIn: boolean } | null

/**
 * One test profile for checking the feed on the live site. It appears in the feed of admins only,
 * with the "Test profile" badge (server/repositories/admin-test-profile.ts).
 */
export function AdminTestProfile() {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const call = async (method: "POST" | "DELETE") => {
    setBusy(true)
    setStatus(null)
    try {
      const res = await fetch("/api/admin/test-profile", { method, credentials: "include" })
      if (!res.ok) {
        setStatus({ kind: "error", signIn: res.status === 401 || res.status === 403 })
        return
      }
      const data = (await res.json()) as { profile?: { name: string; sharedCount?: number; sharedForYou?: number } }
      setStatus(
        method === "POST"
          ? {
              kind: "created",
              name: data.profile?.name ?? "",
              shared: data.profile?.sharedCount ?? 0,
              forYou: data.profile?.sharedForYou ?? data.profile?.sharedCount ?? 0,
            }
          : { kind: "deleted" }
      )
    } catch {
      setStatus({ kind: "error", signIn: false })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ttm-admin-card" aria-labelledby="admin-test-profile-title">
      <h2 id="admin-test-profile-title" className="ttm-admin-title" style={{ fontSize: "1.25rem" }}>
        {t("adminTestProfileTitle")}
      </h2>
      <p className="ttm-admin-subtitle">{t("adminTestProfileText")}</p>
      <div className="ttm-admin-header__actions" style={{ marginTop: "0.75rem" }}>
        <button className="ttm-admin-action ttm-admin-action--primary" type="button" disabled={busy} onClick={() => void call("POST")}>
          {t("adminTestProfileCreate")}
        </button>
        <button className="ttm-admin-action" type="button" disabled={busy} onClick={() => void call("DELETE")}>
          {t("adminTestProfileDelete")}
        </button>
      </div>
      {status?.kind === "created" ? (
        <p className="ttm-admin-subtitle" role="status" style={{ marginTop: "0.75rem" }}>
          {t("adminTestProfileCreated").replace("{name}", status.name)} <Link href="/app">{t("navApp")}</Link>
          <br />
          {status.shared === 0
            ? t("adminTestProfileNoShared")
            : status.forYou > 0
              ? t("adminTestProfileShared").replace("{count}", String(status.forYou))
              : t("adminTestProfileSharedOtherGender").replace("{count}", String(status.shared))}
        </p>
      ) : null}
      {status?.kind === "deleted" ? (
        <p className="ttm-admin-subtitle" role="status" style={{ marginTop: "0.75rem" }}>
          {t("adminTestProfileDeleted")}
        </p>
      ) : null}
      {status?.kind === "error" ? (
        <p className="ttm-admin-error" role="alert" style={{ marginTop: "0.75rem" }}>
          {status.signIn ? t("adminTestProfileSignIn") : t("adminErrorFetch")}
        </p>
      ) : null}
    </section>
  )
}

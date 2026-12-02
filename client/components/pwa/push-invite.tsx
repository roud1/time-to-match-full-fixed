"use client"

import { useEffect, useState } from "react"
import { Bell, X } from "lucide-react"
import { useI18n } from "@/client/lib/i18n"
import { getPushEnabled, isPushSupported, setPushEnabled } from "@/client/lib/push-notifications"
import { getVapidPublicKeyClient } from "@/client/lib/push-subscribe-client"
import { usePushSubscription } from "@/client/hooks/use-push-subscription"
import { nativeBridge } from "@/client/lib/capacitor-bridge"

const DISMISS_KEY = "kr-push-invite-dismissed"

/**
 * One quiet card in the app asking to turn on notifications about messages and likes, for the
 * iPhone home-screen app and browsers that support Web Push. Not shown in the Android app (it
 * asks through Android itself), when already on, when the browser blocked it, or once dismissed.
 */
export function PushInvite() {
  const { t } = useI18n()
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const { enablePush } = usePushSubscription(false)

  useEffect(() => {
    if (nativeBridge() || !isPushSupported()) return
    if (typeof Notification === "undefined" || Notification.permission === "denied") return
    if (getPushEnabled() && Notification.permission === "granted") return
    try {
      if (localStorage.getItem(DISMISS_KEY)) return
    } catch {
      return
    }
    let alive = true
    void getVapidPublicKeyClient().then((key) => alive && setShow(Boolean(key)))
    return () => {
      alive = false
    }
  }, [])

  if (!show) return null

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {
      /* storage blocked */
    }
    setShow(false)
  }

  const enable = async () => {
    setBusy(true)
    const ok = await enablePush().catch(() => false)
    setBusy(false)
    if (ok) setPushEnabled(true)
    // Granted → done; refused → the browser will not ask again, so the card goes too.
    setShow(false)
  }

  return (
    <div className="kr-push-invite" data-testid="push-invite">
      <span className="kr-push-invite__icon" aria-hidden>
        <Bell strokeWidth={1.8} />
      </span>
      <div className="kr-push-invite__text">
        <p className="kr-push-invite__title">{t("pushInviteTitle")}</p>
        <p className="kr-push-invite__body">{t("pushInviteBody")}</p>
        <button type="button" className="kr-push-invite__cta" disabled={busy} onClick={() => void enable()}>
          {t("pushPromptEnable")}
        </button>
      </div>
      <button type="button" className="kr-push-invite__close" aria-label={t("pushPromptLater")} onClick={dismiss}>
        <X strokeWidth={1.8} />
      </button>
    </div>
  )
}

import webpush from "web-push"
import type { PushSubscriptionJson, WebPushPayload } from "@/server/push/types"
import { getDb } from "@/server/db"
import { log } from "@/server/log"

type VapidKeys = { publicKey: string; privateKey: string }

const SETTINGS_KEY = "vapid_keys"
let cached: VapidKeys | null = null
let configured = false

function fromEnv(): VapidKeys | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  return publicKey && privateKey ? { publicKey, privateKey } : null
}

/**
 * The Web Push key pair. VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY win when set on the host; otherwise
 * the server creates a pair once and keeps it in app_settings (migration 033), so notifications
 * work without manual setup. The pair must never change afterwards: existing subscriptions are
 * bound to the public key.
 */
export async function getVapidKeys(): Promise<VapidKeys | null> {
  if (cached) return cached
  const env = fromEnv()
  if (env) return (cached = env)
  const sql = getDb()
  if (!sql) return null
  try {
    const read = async () =>
      (await sql<{ value: VapidKeys }[]>`SELECT value FROM app_settings WHERE key = ${SETTINGS_KEY}`)[0]?.value ?? null
    let keys = await read()
    if (!keys) {
      const fresh = webpush.generateVAPIDKeys()
      // Two servers starting at once: only the first insert wins, both then read the same pair.
      await sql`
        INSERT INTO app_settings (key, value) VALUES (${SETTINGS_KEY}, ${sql.json(fresh)})
        ON CONFLICT (key) DO NOTHING
      `
      keys = await read()
      if (keys) log.info("web_push_vapid_created")
    }
    if (keys?.publicKey && keys.privateKey) cached = keys
    return cached
  } catch (e) {
    log.warn("web_push_vapid_read_err", { err: e instanceof Error ? e.message : String(e) })
    return null
  }
}

async function ensureVapid(): Promise<boolean> {
  if (configured) return true
  const keys = await getVapidKeys()
  if (!keys) return false
  const subject = process.env.VAPID_SUBJECT ?? "mailto:support@timetomatch.app"
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey)
  configured = true
  return true
}

export async function isWebPushConfigured(): Promise<boolean> {
  return Boolean(await getVapidKeys())
}

export async function getVapidPublicKey(): Promise<string | null> {
  return (await getVapidKeys())?.publicKey ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null
}

/** Sends one push. "gone" = the browser dropped the subscription (404/410): forget it. */
export async function sendWebPush(
  subscription: PushSubscriptionJson,
  payload: WebPushPayload
): Promise<boolean> {
  if (!(await ensureVapid())) {
    log.warn("web_push_skip_no_vapid")
    return false
  }

  try {
    await webpush.sendNotification(
      subscription as Parameters<typeof webpush.sendNotification>[0],
      JSON.stringify(payload)
    )
    return true
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    log.warn("web_push_send_err", {
      err: e instanceof Error ? e.message : String(e),
      status,
      endpoint: subscription.endpoint.slice(0, 48),
    })
    if (status === 404 || status === 410) await forgetSubscription(subscription.endpoint)
    return false
  }
}

async function forgetSubscription(endpoint: string): Promise<void> {
  const sql = getDb()
  if (!sql) return
  await sql`UPDATE users SET push_subscription = NULL WHERE push_subscription->>'endpoint' = ${endpoint}`.catch(() => null)
}

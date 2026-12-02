/**
 * Runs the server's Firebase sender (server/push/fcm.ts) for one user with Google's endpoints
 * faked, and prints what was sent as JSON. Started by tests/e2e/fcm.spec.ts through `tsx`
 * (which resolves the "@/…" imports). Inputs come from the environment:
 *   FCM_HARNESS_USER, FCM_HARNESS_TOKEN_GONE, FCM_HARNESS_TOKEN_BAD_PAYLOAD,
 *   FIREBASE_SERVICE_ACCOUNT, DATABASE_URL.
 */
import { sendFcmToUser, isFcmConfigured } from "@/server/push/fcm"
import { getDb } from "@/server/db"

const gone = process.env.FCM_HARNESS_TOKEN_GONE
const badPayload = process.env.FCM_HARNESS_TOKEN_BAD_PAYLOAD
const calls: { url: string; body: string; auth?: string }[] = []

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  const body = typeof init?.body === "string" ? init.body : String(init?.body ?? "")
  calls.push({ url, body, auth: (init?.headers as Record<string, string> | undefined)?.Authorization })
  if (url === "https://oauth2.googleapis.com/token") {
    return new Response(JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }), { status: 200 })
  }
  if (url.includes("fcm.googleapis.com")) {
    const token = (JSON.parse(body) as { message: { token: string } }).message.token
    if (token === gone) {
      return new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 })
    }
    if (token === badPayload) {
      return new Response(JSON.stringify({ error: { status: "INVALID_ARGUMENT", message: "Invalid value at 'message.android.ttl'" } }), { status: 400 })
    }
    return new Response(JSON.stringify({ name: "projects/x/messages/1" }), { status: 200 })
  }
  return new Response("unexpected", { status: 599 })
}) as typeof fetch

async function main() {
  const configured = isFcmConfigured()
  const sent = await sendFcmToUser(process.env.FCM_HARNESS_USER!, {
    title: "Анна",
    body: "Новое сообщение",
    url: "/app?tab=chat&with=42",
    tag: "chat-42",
  })
  process.stdout.write(JSON.stringify({ configured, sent, calls }))
  await getDb()?.end()
}

main().catch((err) => {
  process.stderr.write(String(err instanceof Error ? err.stack : err))
  process.exit(1)
})

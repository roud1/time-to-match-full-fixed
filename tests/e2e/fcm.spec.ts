import { test, expect, request as playwrightRequest } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { generateKeyPairSync } from "node:crypto"
import path from "node:path"
import { decodeJwt } from "jose"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Android notifications (Firebase Cloud Messaging), end to end as far as it can run without a
 * phone: the app registers its token through the API → the server signs a Google OAuth assertion
 * with the service-account key → sends an HTTP v1 message with the right title / text / chat link
 * / channel → drops tokens Firebase reports as gone, keeps them on other errors.
 * Google's endpoints are replaced by a fake fetch (helpers/fcm-harness.ts); the real delivery to a
 * phone is checked with "Send a test notification" in the app.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

test.describe("Firebase notifications @db", () => {
  test("token registration → signed send → dead-token cleanup", async () => {
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const other = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const ready = (await (await api.get("/api/ready")).json()) as { mode?: string; database?: string }
    test.skip(ready.mode !== "production" || ready.database !== "ok" || !process.env.DATABASE_URL, "Requires Postgres")
    const u = await registerUserViaApi(api, createTestUser("fcm-a"))
    const u2 = await registerUserViaApi(other, createTestUser("fcm-b"))
    await markEmailVerified(u.email)
    const { default: postgres } = await import("postgres")
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
    const suffix = Date.now().toString(36)
    const tokOk = `fcm-ok-${suffix}-xxxxxxxxxxxxxxxxxxxx`
    const tokGone = `fcm-gone-${suffix}-xxxxxxxxxxxxxxxxxx`
    const tokPayload = `fcm-badpayload-${suffix}-xxxxxxxxxxxx`
    try {
      // 1. Registration through the API (what the app does after the user allows notifications).
      for (const token of [tokOk, tokGone, tokPayload]) {
        const res = await api.post("/api/push/device", { data: { token, platform: "android", locale: "ru" } })
        expect(res.ok()).toBe(true)
      }
      expect((await api.post("/api/push/device", { data: { token: "short" } })).status()).toBe(400)
      // A phone that signs into another account moves its token to that account.
      const moved = `fcm-moved-${suffix}-xxxxxxxxxxxxxxxxx`
      await api.post("/api/push/device", { data: { token: moved, platform: "android" } })
      await other.post("/api/push/device", { data: { token: moved, platform: "android" } })
      const owner = await sql<{ user_id: string }[]>`SELECT user_id FROM push_devices WHERE token = ${moved}`
      expect(owner[0]?.user_id).toBe(u2.id)
      // Another account cannot unregister someone else's token.
      await other.delete("/api/push/device", { data: { token: tokOk } })
      expect((await sql`SELECT 1 FROM push_devices WHERE token = ${tokOk}`).length).toBe(1)

      // 2. Sending, with Google's endpoints faked.
      const { privateKey } = generateKeyPairSync("rsa", {
        modulusLength: 2048,
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      })
      // The server's sender runs in a child process (tsx resolves its "@/…" imports) with Google's
      // endpoints faked there — see helpers/fcm-harness.ts.
      const out = execFileSync(process.execPath, [require.resolve("tsx/cli"), path.join(__dirname, "helpers", "fcm-harness.ts")], {
        cwd: path.join(__dirname, "..", ".."),
        env: {
          ...process.env,
          FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
            type: "service_account",
            project_id: "kairo-test",
            client_email: "firebase-adminsdk@kairo-test.iam.gserviceaccount.com",
            private_key: privateKey,
          }),
          FCM_HARNESS_USER: u.id,
          FCM_HARNESS_TOKEN_GONE: tokGone,
          FCM_HARNESS_TOKEN_BAD_PAYLOAD: tokPayload,
        },
        encoding: "utf8",
        timeout: 60_000,
      })
      const { configured, sent, calls } = JSON.parse(out) as {
        configured: boolean
        sent: number
        calls: { url: string; body: string; auth?: string }[]
      }
      expect(configured).toBe(true)
      expect(sent).toBe(1)

      // OAuth assertion: signed JWT for the service account with the FCM scope.
      const oauth = calls.find((c) => c.url === "https://oauth2.googleapis.com/token")!
      const assertion = new URLSearchParams(oauth.body).get("assertion")!
      const claims = decodeJwt(assertion)
      expect(claims.iss).toBe("firebase-adminsdk@kairo-test.iam.gserviceaccount.com")
      expect(claims.aud).toBe("https://oauth2.googleapis.com/token")
      expect(claims.scope).toBe("https://www.googleapis.com/auth/firebase.messaging")

      // The message: right device, title / text, link to the chat, the app's channel.
      const sends = calls.filter((c) => c.url.includes("messages:send"))
      expect(sends.length).toBe(3)
      expect(sends.every((c) => c.auth === "Bearer test-access-token")).toBe(true)
      const msg = (JSON.parse(sends.find((c) => c.body.includes(tokOk))!.body) as {
        message: { token: string; notification: { title: string; body: string }; data: { url: string }; android: { priority: string; notification: { channel_id: string } } }
      }).message
      expect(msg.notification).toEqual({ title: "Анна", body: "Новое сообщение" })
      expect(msg.data.url).toBe("/app?tab=chat&with=42")
      expect(msg.android.priority).toBe("high")
      expect(msg.android.notification.channel_id).toBe("luvia_default")

      // 3. Cleanup: the uninstalled app's token is gone; a payload error does not delete devices.
      const left = await sql<{ token: string }[]>`SELECT token FROM push_devices WHERE user_id = ${u.id} ORDER BY token`
      expect(left.map((r) => r.token).sort()).toEqual([tokOk, tokPayload].sort())
    } finally {
      await sql`DELETE FROM users WHERE id IN ${sql([u.id, u2.id])}`
      await sql.end()
      await api.dispose()
      await other.dispose()
    }
  })

  test("the server says whether Android notifications are configured", async ({ request }) => {
    const cfg = (await (await request.get("/api/push/config")).json()) as { nativePush?: unknown }
    expect(typeof cfg.nativePush).toBe("boolean")
  })
})

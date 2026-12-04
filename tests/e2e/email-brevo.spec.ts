import { test, expect, request as playwrightRequest } from "@playwright/test"
import http from "node:http"
import { createTestUser, markEmailVerified, registerUserViaApi } from "./helpers/test-user"

/**
 * Email over Brevo's HTTPS API (Render's free plan blocks SMTP). Runs when the app server was started
 * with BREVO_API_URL=http://127.0.0.1:$E2E_BREVO_MOCK_PORT/v3/smtp/email (plus BREVO_API_KEY and
 * BREVO_SENDER_EMAIL): this test plays Brevo, receives the reset email and follows its link.
 */
const port = Number(process.env.E2E_BREVO_MOCK_PORT ?? 0)
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"

type Sent = { headers: http.IncomingHttpHeaders; body: { sender: { name: string; email: string }; to: { email: string }[]; subject: string; htmlContent: string } }

test.describe("Email via Brevo @db", () => {
  test.skip(!port, "Set E2E_BREVO_MOCK_PORT and start the server with BREVO_API_URL pointing to it")

  test("forgot password sends a Kairo email through Brevo; its link sets a new password", async () => {
    const sent: Sent[] = []
    let fail = false
    const server = http.createServer((req, res) => {
      let raw = ""
      req.on("data", (c) => (raw += c))
      req.on("end", () => {
        sent.push({ headers: req.headers, body: JSON.parse(raw) })
        if (fail) {
          res.writeHead(400, { "content-type": "application/json" })
          res.end(JSON.stringify({ code: "unauthorized", message: "sender not valid" }))
          return
        }
        res.writeHead(201, { "content-type": "application/json" })
        res.end(JSON.stringify({ messageId: "<test@brevo>" }))
      })
    })
    await new Promise<void>((r) => server.listen(port, "127.0.0.1", r))
    const api = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } })
    const u = await registerUserViaApi(api, createTestUser("brevo"))
    await markEmailVerified(u.email)
    try {
      // Registration already sent the "confirm your email" letter through Brevo.
      await expect.poll(() => sent.filter((m) => m.body.subject.includes("Confirm")).length, { timeout: 10_000 }).toBe(1)
      const res = await api.post("/api/v1/auth/forgot-password", { data: { email: u.email } })
      expect(res.ok(), await res.text()).toBe(true)
      const resets = () => sent.filter((m) => m.body.htmlContent.includes("/reset-password?token="))
      await expect.poll(() => resets().length, { timeout: 10_000 }).toBe(1)
      const mail = resets()[0]
      expect(mail.headers["api-key"]).toBeTruthy()
      expect(mail.body.to).toEqual([{ email: u.email }])
      expect(mail.body.sender.name).toBe("Kairo")
      expect(mail.body.subject).toContain("Kairo")
      const link = /href="([^"]*\/reset-password\?token=[^"]+)"/.exec(mail.body.htmlContent)?.[1]
      expect(link).toBeTruthy()
      const token = new URL(link!.replace(/&amp;/g, "&")).searchParams.get("token")!
      const reset = await api.post("/api/v1/auth/reset-password", { data: { token, password: "N3w!Passw0rd-brevo" } })
      expect(reset.ok()).toBe(true)
      const login = await api.post("/api/v1/auth/login", { data: { email: u.email, password: "N3w!Passw0rd-brevo" } })
      expect(login.ok()).toBe(true)

      // Brevo refuses (e.g. unverified sender): the user still gets the neutral answer.
      fail = true
      const again = await api.post("/api/v1/auth/forgot-password", { data: { email: u.email } })
      expect(again.ok()).toBe(true)
      await expect.poll(() => resets().length, { timeout: 10_000 }).toBe(2)
    } finally {
      const { default: postgres } = await import("postgres")
      const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
      await sql`DELETE FROM users WHERE id = ${u.id}`
      await sql.end()
      await api.dispose()
      server.close()
    }
  })
})

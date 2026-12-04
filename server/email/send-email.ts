import { Resend } from "resend"
import nodemailer, { type Transporter } from "nodemailer"
import { log } from "@/server/log"
import { maskEmail } from "@/server/mask-email"

/**
 * Email transport, first configured wins:
 *  - Brevo HTTP API: BREVO_API_KEY, BREVO_SENDER_EMAIL (a sender verified in Brevo), BREVO_SENDER_NAME
 *            (optional, "Kairo"). Goes over HTTPS, so it works on Render's free plan, which blocks
 *            outgoing SMTP ports 25/465/587. Free plan: 300 emails a day, no own domain needed.
 *  - SMTP:   SMTP_HOST, SMTP_PORT (587 STARTTLS or 465 TLS), SMTP_USER, SMTP_PASS, SMTP_FROM (optional)
 *            works with Gmail (app password), Brevo, Mailgun, Yandex, any provider — no own domain needed.
 *  - Resend: RESEND_API_KEY, RESEND_FROM_EMAIL (needs a verified domain to reach arbitrary recipients).
 */

const BREVO_URL = "https://api.brevo.com/v3/smtp/email"


function brevoConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim() && process.env.BREVO_SENDER_EMAIL?.trim())
}

/** The Brevo request for one email (exported for tests). */
export function buildBrevoRequest(to: string, subject: string, html: string): { url: string; init: RequestInit } {
  return {
    url: process.env.BREVO_API_URL?.trim() || BREVO_URL,
    init: {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY!.trim(),
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: process.env.BREVO_SENDER_NAME?.trim() || "Kairo", email: process.env.BREVO_SENDER_EMAIL!.trim() },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
    },
  }
}

async function sendViaBrevo(to: string, subject: string, html: string): Promise<boolean> {
  const { url, init } = buildBrevoRequest(to, subject, html)
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) {
      // Brevo explains refusals (unverified sender, bad key, daily limit) in the body; no address in it.
      const detail = (await res.text().catch(() => "")).slice(0, 300)
      log.error("email_send_err", { to: maskEmail(to), via: "brevo", status: res.status, detail })
      return false
    }
    log.info("email_sent", { to: maskEmail(to), subject, via: "brevo" })
    return true
  } catch (e) {
    log.error("email_send_exception", { to: maskEmail(to), via: "brevo", err: e instanceof Error ? e.message : String(e) })
    return false
  }
}

let resendClient: Resend | null = null
let smtpTransport: Transporter | null = null

function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS)
}

function getSmtp(): Transporter | null {
  if (!smtpConfigured()) return null
  if (!smtpTransport) {
    const port = Number(process.env.SMTP_PORT ?? 587)
    smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST!.trim(),
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER!.trim(), pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })
  }
  return smtpTransport
}

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  if (!resendClient) resendClient = new Resend(key)
  return resendClient
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  if (brevoConfigured()) return sendViaBrevo(to, subject, html)

  const smtp = getSmtp()
  if (smtp) {
    const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER!.trim()
    try {
      await smtp.sendMail({ from: `Kairo <${from}>`, to, subject, html })
      log.info("email_sent", { to: maskEmail(to), subject, via: "smtp" })
      return true
    } catch (e) {
      log.error("email_send_exception", { to: maskEmail(to), via: "smtp", err: e instanceof Error ? e.message : String(e) })
      return false
    }
  }

  const resend = getResend()
  if (!resend) {
    log.warn("email_skip_no_provider", { to: maskEmail(to), subject })
    return false
  }

  const from = process.env.RESEND_FROM_EMAIL ?? "onboarding@resend.dev"
  try {
    const { error } = await resend.emails.send({ from, to, subject, html })
    if (error) {
      log.error("email_send_err", { to: maskEmail(to), via: "resend", message: error.message })
      return false
    }
    log.info("email_sent", { to: maskEmail(to), subject, via: "resend" })
    return true
  } catch (e) {
    log.error("email_send_exception", { to: maskEmail(to), via: "resend", err: e instanceof Error ? e.message : String(e) })
    return false
  }
}

export function isEmailConfigured(): boolean {
  return brevoConfigured() || smtpConfigured() || Boolean(process.env.RESEND_API_KEY)
}

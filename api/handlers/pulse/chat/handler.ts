import { NextResponse } from "next/server"
import { z } from "zod"
import {
  getOpenRouterClient,
  getOpenRouterModel,
  isOpenRouterConfigured,
} from "@/server/openrouter"
import { pickLocalPulseReply } from "@/client/lib/pulse/local-replies"
import type { Locale } from "@/client/lib/i18n"
import { isLocale } from "@/client/lib/i18n/config"
import { getSessionFromRequest } from "@/server/auth/session-request"
import { verifyCsrfOrigin } from "@/server/auth/require-auth"
import { checkRateLimit } from "@/server/rate-limit"

/**
 * POST /api/pulse/chat — the in-app AI guide.
 * The AI provider (paid key) is used only for a signed-in user, from the site itself, within a
 * per-user hourly limit, with bounded input. Anyone else — or over the limit — gets the built-in
 * local reply, so this cannot be used as a free relay to the AI provider.
 */
const bodySchema = z.object({
  messages: z
    .array(
      z.object({
        // Only the two chat roles: a client must not be able to send "system" instructions.
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      })
    )
    .max(40),
  locale: z.string().max(10).optional(),
})

const AI_PER_HOUR = 40

const SYSTEM = `You are Kairo AI, the warm AI guide inside the dating app "Kairo".
You help users with: conversation openers, keeping chats respectful and alive, emotional tone, and match timing.
Reply in the user's language (locale hint). Keep answers concise (2-4 short paragraphs max), practical, never preachy.
Do not pretend to be a real human match. Do not give medical or legal advice.`

export async function POST(req: Request) {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 })
  }

  const messages = parsed.data.messages.filter((m) => m.content.trim())
  const locale: Locale = parsed.data.locale && isLocale(parsed.data.locale) ? parsed.data.locale : "ru"
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? ""

  if (!lastUser.trim()) {
    return NextResponse.json({ error: "empty_message" }, { status: 400 })
  }

  const local = () => NextResponse.json({ reply: pickLocalPulseReply(locale, lastUser) })

  if (!isOpenRouterConfigured()) return local()
  const session = await getSessionFromRequest()
  if (!session || !verifyCsrfOrigin(req)) return local()
  const limit = await checkRateLimit(`pulse-ai:${session.sub}`, AI_PER_HOUR, 60 * 60_000)
  if (!limit.ok) return local()

  try {
    const client = getOpenRouterClient()
    const completion = await client.chat.completions.create({
      model: getOpenRouterModel(),
      temperature: 0.75,
      max_tokens: 480,
      messages: [
        { role: "system", content: SYSTEM },
        ...messages.slice(-20).map((m) => ({
          role: m.role,
          content: m.content.trim(),
        })),
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim()
    if (!reply) return local()
    return NextResponse.json({ reply })
  } catch (err) {
    console.error("[pulse/chat]", err instanceof Error ? err.message : "error")
    return local()
  }
}

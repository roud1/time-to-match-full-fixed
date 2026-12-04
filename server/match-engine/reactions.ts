import { getDb } from "@/server/db"
import { getMatchForUser } from "@/server/match-engine/repository"
import type { MessageReaction } from "@/shared/types/reactions"

export type SetReactionResult =
  | { ok: true; emoji: MessageReaction | null }
  | { ok: false; code: "not_found" | "expired" | "own_message" }

/**
 * Puts (or with `emoji = null` removes) the person's reaction on a message of the other person
 * in their match. Only the two people of a live match; never on one's own message.
 */
export async function setMessageReaction(input: {
  likeId: string
  userId: string
  messageId: string
  emoji: MessageReaction | null
}): Promise<SetReactionResult> {
  const db = getDb()
  if (!db) return { ok: false, code: "not_found" }
  const ctx = await getMatchForUser(input.likeId, input.userId)
  if (!ctx) return { ok: false, code: "not_found" }
  const { match } = ctx
  if (match.status === "expired" || new Date(match.expires_at).getTime() <= Date.now()) {
    return { ok: false, code: "expired" }
  }

  const [msg] = await db<{ sender_id: string }[]>`
    SELECT sender_id FROM match_messages WHERE id = ${input.messageId} AND match_id = ${match.id}
  `
  if (!msg) return { ok: false, code: "not_found" }
  if (msg.sender_id === input.userId) return { ok: false, code: "own_message" }

  if (input.emoji === null) {
    await db`DELETE FROM match_message_reactions WHERE message_id = ${input.messageId} AND user_id = ${input.userId}`
  } else {
    await db`
      INSERT INTO match_message_reactions (message_id, user_id, emoji)
      VALUES (${input.messageId}, ${input.userId}, ${input.emoji})
      ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = now()
    `
  }
  return { ok: true, emoji: input.emoji }
}

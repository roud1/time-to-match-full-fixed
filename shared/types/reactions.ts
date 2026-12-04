/** Emoji a person can put on the other's chat message (one per message; the same one again removes it). */
export const MESSAGE_REACTIONS = ["❤️", "😂", "🔥", "😮", "👍"] as const

export type MessageReaction = (typeof MESSAGE_REACTIONS)[number]

export function isMessageReaction(v: unknown): v is MessageReaction {
  return typeof v === "string" && (MESSAGE_REACTIONS as readonly string[]).includes(v)
}

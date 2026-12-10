import type { GamificationSnapshot } from "@/server/gamification/types"
import type { MatchStatus } from "@/server/match-engine/types"
import type { LikeReason } from "@/client/lib/likes/like-reason"

export type MatchBondStats = {
  totalMessages: number
  prolongCount: number
  bondLevel: number
  /** 0–1 progress toward the next bond prolong (every 5 messages). */
  bondProgress: number
  /** Messages left until +6h prolong (0 = at threshold / just prolonged). */
  messagesUntilNext: number
  lastProlongedAt: string | null
}

export type MatchDto = {
  id: string
  peerUserId: string
  peerName: string | null
  /** Peer's main photo; null while a blind-date match has not fully revealed it. */
  peerPhoto?: string | null
  /** Peer's age from the birth date (null if unknown). */
  peerAge?: number | null
  /** Peer's city (null if unknown). */
  peerCity?: string | null
  peerGender?: "male" | "female" | null
  /** Peer's "about me" (null if empty). */
  peerBio?: string | null
  /** Peer's interest names (as on Discover cards). */
  peerInterests?: string[]
  /** All of the peer's photos (public URLs; empty while a blind date is not revealed). */
  peerPhotos?: string[]
  /** Start of the newest message (list preview; null: none yet). */
  lastMessageText?: string | null
  /** Time of the newest message in this conversation (null: none yet). */
  lastMessageAt?: string | null
  /** The newest message was written by the other person (basis of the unread badge). */
  lastMessageFromPeer?: boolean
  /** What caught each person's eye when they liked (null: neither gave a reason). */
  likeReasons?: { mine: LikeReason | null; peer: LikeReason | null } | null
  /** Set when the match came from a blind date: photos stay hidden until both agree (hidden=false after). */
  blindPhotoReveal?: { hidden: boolean; mine: boolean; peer: boolean } | null
  expiresAt: string
  isFrozen: boolean
  isExpired: boolean
  /** Canonical engine status (24h lifecycle). */
  status?: MatchStatus
  bond: MatchBondStats
}

export type MessageSentResponse = {
  prolonged: boolean
  newExpiresAt?: string
  bondLevel: number
  totalMessages: number
  bondProgress: number
  prolongCount: number
  messagesUntilNext: number
  addedHours?: number
  systemMessage?: string
  gamification?: GamificationSnapshot
  /** True when OpenRouter analysis was queued on a message threshold. */
  analysisQueued?: boolean
}

export type FreezeMatchResponse = {
  match: MatchDto
  gamification?: GamificationSnapshot
}

export type FreezeMatchErrorCode = "freeze_cooldown" | "already_frozen" | "not_found" | "expired" | "forbidden"

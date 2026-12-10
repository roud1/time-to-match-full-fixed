import type { Locale } from "@/client/lib/i18n"
import type { LikeReason } from "@/client/lib/likes/like-reason"
import { buildDemoSwipeProfiles, type SwipeProfile } from "@/client/lib/demo-profiles"
import { filterProfilesForUser } from "@/client/lib/swipe-gender-filter"
import type { GeoPosition } from "@/client/lib/geo"
import { getUserProfile } from "@/client/lib/user-profile"
import { recordProfileActivity } from "@/client/lib/profile-life-store"
import {
  ensureConnectionForMatch,
  migrateConnectionsFromMatches,
  recordConnectionMessage,
  setMemoryProfileName,
} from "@/client/lib/connection-store"
import { emitActivityBump } from "@/client/lib/activity-notify"
import { broadcastPresenceUpdate } from "@/client/lib/presence/realtime-presence"
import { getPulseProfile } from "@/client/lib/pulse/profile"
import { isPulseProfileId } from "@/client/lib/pulse/constants"
import { getAppMode } from "@/client/lib/auth/client"
import { postDiscoverLike, postDiscoverPass } from "@/client/lib/discover/api"
import { discoverIdToNumeric } from "@/client/lib/discover/map-profile"
import { fetchMatchDetail, sendMatchMessage, type ServerMatchMessage } from "@/client/lib/matches/api"
import {
  chatThreadUpdatedAt,
  mergeChatThreads,
  serverMessagesToChat,
  threadsFromServerMatches,
} from "@/client/lib/matches/map-chat"
import { resolveMatchIdForProfile, storeServerMatchId } from "@/client/lib/matches/resolve"
import { isLocalMatchId } from "@/client/lib/match-freeze-client"
import type { MessageSentResponse } from "@/server/matches/types"

const SOCIAL_KEY = "ttm-social"

export type ChatMessage = {
  id: string
  from: "me" | "them" | "system"
  text: string
  at: number
  /** Emoji reactions to this message: mine and the other person's. */
  reactions?: { mine: string | null; theirs: string | null }
}

export type ChatThread = {
  profileId: number
  messages: ChatMessage[]
  updatedAt: number
  /** From the server's match list: the newest message is from the other person. */
  lastFromThem?: boolean
  /** From the server's match list: start of the newest message (list preview before the chat is loaded here). */
  lastText?: string
}

type SocialState = {
  likedYou: number[]
  yourLikes: number[]
  passed: number[]
  matches: number[]
  chats: ChatThread[]
  seeded: boolean
}

const DEFAULT: SocialState = {
  likedYou: [],
  yourLikes: [],
  passed: [],
  matches: [],
  chats: [],
  seeded: false,
}

function load(): SocialState {
  if (typeof window === "undefined") return { ...DEFAULT }
  try {
    const raw = localStorage.getItem(SOCIAL_KEY)
    if (!raw) return { ...DEFAULT }
    const parsed = { ...DEFAULT, ...JSON.parse(raw) } as SocialState
    parsed.chats = parsed.chats.filter((c) => c.profileId > 0)
    return parsed
  } catch {
    return { ...DEFAULT }
  }
}

function save(state: SocialState) {
  if (typeof window === "undefined") return
  localStorage.setItem(SOCIAL_KEY, JSON.stringify(state))
}

const GREETINGS: Partial<Record<Locale, string[]>> = {
  ru: [
    "Привет! Рада взаимной симпатии 👋",
    "Привет! Как дела?",
    "О, мы совпали! Давай познакомимся?",
  ],
  uk: [
    "Привіт! Рада взаємній симпатії 👋",
    "Привіт! Як справи?",
    "О, ми збіглися! Давай познайомимось?",
  ],
  en: [
    "Hey! Glad we matched 👋",
    "Hi! How's your day?",
    "We matched! Want to chat?",
  ],
}

function ensureSeeded(state: SocialState, locale: Locale, position: GeoPosition | null): SocialState {
  if (state.seeded) return state
  const user = getUserProfile()
  const all = filterProfilesForUser(buildDemoSwipeProfiles(locale, position), user)
  const pick = [0, 2, 4, 6, 8, 10]
    .map((i) => all[i]?.id)
    .filter((id): id is number => id != null)
  return {
    ...state,
    likedYou: pick,
    seeded: true,
  }
}

function syncConnections(state: SocialState) {
  const chatTimes = new Map(state.chats.map((c) => [c.profileId, c.updatedAt]))
  migrateConnectionsFromMatches(state.matches, chatTimes)
}

export function getSocialState(locale: Locale, position: GeoPosition | null) {
  let state = load()
  if (!state.seeded) {
    state = ensureSeeded(state, locale, position)
    save(state)
  }
  syncConnections(state)
  return state
}

export function getProfileById(
  id: number,
  locale: Locale,
  position: GeoPosition | null
): SwipeProfile | undefined {
  if (id <= 0) return undefined
  if (isPulseProfileId(id)) return getPulseProfile(locale)
  return buildDemoSwipeProfiles(locale, position).find((p) => p.id === id)
}

const DELETED_CHATS_KEY = "ttm-chat-deleted"

function readDeletedChats(): Record<string, number> {
  if (typeof window === "undefined") return {}
  try {
    const raw = JSON.parse(localStorage.getItem(DELETED_CHATS_KEY) ?? "{}") as unknown
    return raw && typeof raw === "object" ? (raw as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/**
 * Hides what was deleted on this device: messages up to the deletion, and the whole thread
 * while nothing newer arrived. The match itself (server) is untouched, so a new message brings
 * the conversation back with only the new messages.
 */
function withoutDeleted(threads: ChatThread[]): ChatThread[] {
  const deleted = readDeletedChats()
  const out: ChatThread[] = []
  for (const th of threads) {
    const at = deleted[String(th.profileId)]
    if (!at) {
      out.push(th)
      continue
    }
    const messages = th.messages.filter((m) => m.at > at)
    const newer = threadActivityAt(th) > at
    if (messages.length === 0 && !newer) continue
    out.push({ ...th, messages, ...(newer ? {} : { lastText: undefined }) })
  }
  return out
}

/**
 * Time of the newest message in a thread (loaded here, or known from the server's match list).
 * Not `updatedAt`: for a match without messages that is its expiry time, which is in the future,
 * so such a chat could never be deleted.
 */
export function threadActivityAt(th: ChatThread): number {
  const last = th.messages.length ? Math.max(...th.messages.map((m) => m.at)) : 0
  const fromList = th.lastFromThem !== undefined ? th.updatedAt : 0
  return Math.max(last, fromList)
}

function withoutDeletedThread(thread: ChatThread): ChatThread {
  const at = readDeletedChats()[String(thread.profileId)]
  if (!at) return thread
  return { ...thread, messages: thread.messages.filter((m) => m.at > at) }
}

/**
 * Deletes a conversation on this device (Pulse AI chat cannot be deleted). Server matches are
 * rebuilt from the match list on every sync, so the deletion is remembered by time instead of
 * only dropping the local copy (which used to bring the chat straight back).
 */
export function deleteChatThread(profileId: number, lastActivityAt = 0): boolean {
  if (profileId <= 0 || isPulseProfileId(profileId)) return false
  if (typeof window === "undefined") return false
  // Message times come from the server's clock: if this phone's clock is behind, an old message
  // would look newer than the deletion and bring the chat back. Never mark it before them.
  const local = load().chats.find((c) => c.profileId === profileId)
  const now = Math.max(Date.now(), lastActivityAt + 1, local ? threadActivityAt(local) + 1 : 0)
  try {
    const deleted = readDeletedChats()
    deleted[String(profileId)] = now
    localStorage.setItem(DELETED_CHATS_KEY, JSON.stringify(deleted))
  } catch {
    return false
  }
  const state = load()
  save({ ...state, chats: state.chats.filter((c) => c.profileId !== profileId) })
  // Nothing in a deleted chat counts as unread.
  try {
    localStorage.setItem(`ttm-chat-seen:${profileId}`, String(now))
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new CustomEvent("ttm-social-updated"))
  return true
}

export function getLikedYouProfiles(locale: Locale, position: GeoPosition | null): SwipeProfile[] {
  const { likedYou } = getSocialState(locale, position)
  const all = filterProfilesForUser(buildDemoSwipeProfiles(locale, position))
  return likedYou
    .map((id) => all.find((p) => p.id === id))
    .filter((p): p is SwipeProfile => Boolean(p))
}

export function getMatchProfiles(locale: Locale, position: GeoPosition | null): SwipeProfile[] {
  const { matches } = getSocialState(locale, position)
  const all = filterProfilesForUser(buildDemoSwipeProfiles(locale, position))
  return matches
    .map((id) => all.find((p) => p.id === id))
    .filter((p): p is SwipeProfile => Boolean(p))
}

export function getChatMessagesForProfile(profileId: number): ChatMessage[] {
  const thread = load().chats.find((c) => c.profileId === profileId)
  return thread?.messages ?? []
}

export function getChats(locale: Locale, position: GeoPosition | null): ChatThread[] {
  const state = getSocialState(locale, position)
  return withoutDeleted([...state.chats]).sort((a, b) => b.updatedAt - a.updatedAt)
}

function applyLocalSwipeState(
  state: SocialState,
  profile: SwipeProfile,
  direction: "left" | "right",
  matched: boolean
): SocialState {
  let next = { ...state }
  if (direction === "left") {
    if (!next.passed.includes(profile.id)) next.passed.push(profile.id)
    return next
  }

  if (!next.yourLikes.includes(profile.id)) next.yourLikes.push(profile.id)
  if (matched && !next.matches.includes(profile.id)) {
    next.matches.push(profile.id)
  }
  return next
}

function finalizeSwipeSideEffects(
  profile: SwipeProfile,
  direction: "left" | "right",
  matched: boolean,
  locale: Locale,
  state: SocialState
) {
  save(state)
  recordProfileActivity()
  if (typeof window === "undefined") return

  window.dispatchEvent(new CustomEvent("ttm-social-updated"))
  if (matched && direction === "right") {
    ensureConnectionForMatch(profile.id)
    setMemoryProfileName(profile.id, profile.name)
    recordConnectionMessage(profile.id, "them")
    emitActivityBump("matches")
    void import("@/client/lib/gamification/api").then(({ reportAchievementEvent, dispatchGamificationUpdate }) =>
      reportAchievementEvent({ event: "match_created" }).then((snap) =>
        dispatchGamificationUpdate(snap ?? undefined)
      )
    )
  } else if (
    direction === "right" &&
    state.likedYou.includes(profile.id) &&
    !state.matches.includes(profile.id)
  ) {
    emitActivityBump("likes")
  }
}

async function tryServerSwipe(
  profile: SwipeProfile,
  direction: "left" | "right",
  options?: { superLike?: boolean; reason?: LikeReason | null }
): Promise<
  | { matched: boolean; matchId?: string }
  | { serverError: true }
  | { likeLimitReached: true }
  | { noteRejected: "note_contact" | "note_too_long" }
  | null
> {
  if (!profile.userId || typeof window === "undefined") return null

  const mode = await getAppMode()
  if (mode === "demo") return null

  if (direction === "right") {
    const res = await postDiscoverLike(profile.userId, { superLike: options?.superLike, reason: options?.reason })
    if (!res.ok) {
      if ("likeLimitReached" in res && res.likeLimitReached) return { likeLimitReached: true }
      if ("noteRejected" in res) return { noteRejected: res.noteRejected }
      if ("demoFallback" in res && res.demoFallback) return null
      return { serverError: true }
    }
    if (res.matched && res.matchId) {
      storeServerMatchId(profile.id, res.matchId)
    }
    return { matched: res.matched, matchId: res.matched ? res.matchId : undefined }
  }

  const res = await postDiscoverPass(profile.userId)
  if (!res.ok) {
    if ("demoFallback" in res && res.demoFallback) return null
    return { serverError: true }
  }
  return { matched: false }
}

function recordSwipeLocal(
  profile: SwipeProfile,
  direction: "left" | "right",
  locale: Locale,
  position: GeoPosition | null
): { matched: boolean; state: SocialState } {
  let state = load()
  state = ensureSeeded(state, locale, position)

  if (direction === "left") {
    if (!state.passed.includes(profile.id)) state.passed.push(profile.id)
    return { matched: false, state }
  }

  if (!state.yourLikes.includes(profile.id)) state.yourLikes.push(profile.id)

  const alreadyLikedYou = state.likedYou.includes(profile.id)
  let matched = false

  if (alreadyLikedYou) {
    if (!state.matches.includes(profile.id)) {
      state.matches.push(profile.id)
      matched = true
      const greetings = GREETINGS[locale] ?? GREETINGS.en ?? []
      const text = greetings[profile.id % greetings.length] ?? greetings[0] ?? "Hey!"
      const existing = state.chats.find((c) => c.profileId === profile.id)
      if (!existing) {
        state.chats.push({
          profileId: profile.id,
          updatedAt: Date.now(),
          messages: [
            {
              id: `m-${Date.now()}`,
              from: "them",
              text,
              at: Date.now(),
            },
          ],
        })
      }
    }
  } else if (Math.random() < 0.35 && !state.likedYou.includes(profile.id)) {
    state.likedYou.push(profile.id)
  }

  return { matched, state }
}

export async function recordSwipe(
  profile: SwipeProfile,
  direction: "left" | "right",
  locale: Locale,
  position: GeoPosition | null,
  options?: { superLike?: boolean; reason?: LikeReason | null }
): Promise<{
  matched: boolean
  serverError?: boolean
  likeLimitReached?: boolean
  noteRejected?: "note_contact" | "note_too_long"
}> {
  const serverResult = await tryServerSwipe(profile, direction, options)
  if (serverResult && "likeLimitReached" in serverResult) {
    return { matched: false, likeLimitReached: true }
  }
  if (serverResult && "noteRejected" in serverResult) {
    return { matched: false, noteRejected: serverResult.noteRejected }
  }
  if (serverResult && "serverError" in serverResult) {
    return { matched: false, serverError: true }
  }
  if (serverResult) {
    let state = load()
    state = ensureSeeded(state, locale, position)
    state = applyLocalSwipeState(state, profile, direction, serverResult.matched)
    finalizeSwipeSideEffects(profile, direction, serverResult.matched, locale, state)
    return serverResult
  }

  const { matched, state } = recordSwipeLocal(profile, direction, locale, position)
  finalizeSwipeSideEffects(profile, direction, matched, locale, state)
  return { matched }
}

export async function likeBack(
  profileId: number,
  locale: Locale,
  position: GeoPosition | null
): Promise<boolean> {
  const profile = getProfileById(profileId, locale, position)
  if (!profile) return false
  const result = await recordSwipe(profile, "right", locale, position)
  return result.matched || getSocialState(locale, position).matches.includes(profileId)
}

function pushMessage(
  state: SocialState,
  profileId: number,
  from: "me" | "them" | "system",
  text: string,
  locale: Locale,
  position: GeoPosition | null
): SocialState {
  const trimmed = text.trim()
  if (!trimmed || profileId <= 0) return state

  const now = Date.now()
  let next = ensureSeeded(state, locale, position)
  let thread = next.chats.find((c) => c.profileId === profileId)

  if (!thread) {
    thread = { profileId, messages: [], updatedAt: now }
    next = { ...next, chats: [...next.chats, thread] }
  }

  const updatedThread: ChatThread = {
    ...thread,
    messages: [...thread.messages, { id: `m-${now}-${from}`, from, text: trimmed, at: now }],
    updatedAt: now,
  }

  next = {
    ...next,
    chats: next.chats.map((c) => (c.profileId === profileId ? updatedThread : c)),
  }

  save(next)
  if (from !== "system") {
    recordConnectionMessage(profileId, from === "me" ? "me" : "them")
    if (from === "me") recordProfileActivity()
  }
  const profile = getProfileById(profileId, locale, position)
  if (profile) setMemoryProfileName(profileId, profile.name)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ttm-social-updated"))
    if (from === "them") emitActivityBump("chats")
    broadcastPresenceUpdate({ profileId, source: "social" })
  }
  return next
}

export function sendMessage(
  profileId: number,
  text: string,
  locale: Locale,
  position: GeoPosition | null
) {
  pushMessage(load(), profileId, "me", text, locale, position)
}

export function appendSystemMessage(
  profileId: number,
  text: string,
  locale: Locale,
  position: GeoPosition | null
) {
  pushMessage(load(), profileId, "system", text, locale, position)
}

export function receiveMessage(
  profileId: number,
  text: string,
  locale: Locale,
  position: GeoPosition | null
) {
  pushMessage(load(), profileId, "them", text, locale, position)
}

/** Append a server message by id (Socket.io / REST sync); skips duplicates. */
export function appendServerMessage(
  profileId: number,
  message: { id: string; from: "me" | "them"; text: string; at: number },
  locale: Locale,
  position: GeoPosition | null
): boolean {
  if (profileId <= 0) return false
  const state = load()
  const thread = state.chats.find((c) => c.profileId === profileId)
  if (thread?.messages.some((m) => m.id === message.id)) return false

  const now = Date.now()
  let next = ensureSeeded(state, locale, position)
  let existing = next.chats.find((c) => c.profileId === profileId)

  if (!existing) {
    existing = { profileId, messages: [], updatedAt: now }
    next = { ...next, chats: [...next.chats, existing] }
  }

  const updatedThread: ChatThread = {
    ...existing,
    messages: [...existing.messages, message],
    updatedAt: message.at,
  }

  next = {
    ...next,
    chats: next.chats.map((c) => (c.profileId === profileId ? updatedThread : c)),
  }

  save(next)
  recordConnectionMessage(profileId, message.from === "me" ? "me" : "them")
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ttm-social-updated"))
    if (message.from === "them") emitActivityBump("chats")
    broadcastPresenceUpdate({ profileId, source: "social" })
  }
  return true
}

export function getUnreadLikesCount(locale: Locale, position: GeoPosition | null): number {
  const { likedYou, yourLikes, matches } = getSocialState(locale, position)
  return likedYou.filter((id) => !yourLikes.includes(id) && !matches.includes(id)).length
}

export function getUnreadChatsCount(): number {
  return 0
}

function replaceThreadMessages(
  state: SocialState,
  profileId: number,
  messages: ChatMessage[],
  locale: Locale,
  position: GeoPosition | null
): SocialState {
  const next = ensureSeeded(state, locale, position)
  const updatedAt = chatThreadUpdatedAt(messages)
  const existing = next.chats.find((c) => c.profileId === profileId)
  const thread: ChatThread = existing
    ? { ...existing, messages, updatedAt }
    : { profileId, messages, updatedAt }
  return {
    ...next,
    chats: existing
      ? next.chats.map((c) => (c.profileId === profileId ? thread : c))
      : [...next.chats, thread],
  }
}

/** Sync server messages into local chat cache (read-through for production). */
export function syncServerThreadMessages(
  profileId: number,
  serverMessages: ServerMatchMessage[],
  locale: Locale,
  position: GeoPosition | null
): ChatThread {
  const fromServer = serverMessagesToChat(serverMessages)
  // Messages still on their way to the server stay visible (shown as soon as they are typed).
  const current = load().chats.find((c) => c.profileId === profileId)
  const pending = (current?.messages ?? []).filter((m) => pendingMessageIds.has(m.id))
  const messages = pending.length ? [...fromServer, ...pending] : fromServer
  const next = replaceThreadMessages(load(), profileId, messages, locale, position)
  save(next)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ttm-social-updated"))
  }
  const thread = next.chats.find((c) => c.profileId === profileId)
  return thread ?? { profileId, messages, updatedAt: chatThreadUpdatedAt(messages) }
}

/** Build chat inbox from GET /api/matches in production; null = use local demo store. */
export async function loadServerChatThreads(
  locale: Locale,
  position: GeoPosition | null
): Promise<ChatThread[] | null> {
  const mode = await getAppMode()
  if (mode === "demo") return null

  const { fetchActiveMatches } = await import("@/client/lib/match-freeze-client")
  const matches = await fetchActiveMatches()
  const local = getSocialState(locale, position)
  for (const m of matches) {
    storeServerMatchId(discoverIdToNumeric(m.peerUserId), m.id)
  }
  return threadsFromServerMatches(matches, local.chats)
}

/** Ids of own messages shown before the server confirmed them. */
const pendingMessageIds = new Set<string>()
let sendQueue: Promise<unknown> = Promise.resolve()

function updateThreadMessages(profileId: number, update: (messages: ChatMessage[]) => ChatMessage[]): void {
  const state = load()
  const thread = state.chats.find((c) => c.profileId === profileId)
  if (!thread) return
  const messages = update(thread.messages)
  save({
    ...state,
    chats: state.chats.map((c) =>
      c.profileId === profileId ? { ...c, messages, updatedAt: chatThreadUpdatedAt(messages) } : c
    ),
  })
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ttm-social-updated"))
}

/** Shows an own message right away, before the server answers; returns its temporary id. */
function addPendingMessage(profileId: number, text: string, locale: Locale, position: GeoPosition | null): string {
  const now = Date.now()
  const id = `pending-${now}-${Math.random().toString(36).slice(2, 8)}`
  pendingMessageIds.add(id)
  const state = ensureSeeded(load(), locale, position)
  const thread = state.chats.find((c) => c.profileId === profileId) ?? { profileId, messages: [], updatedAt: now }
  const updated: ChatThread = { ...thread, messages: [...thread.messages, { id, from: "me", text, at: now }], updatedAt: now }
  save({
    ...state,
    chats: state.chats.some((c) => c.profileId === profileId)
      ? state.chats.map((c) => (c.profileId === profileId ? updated : c))
      : [...state.chats, updated],
  })
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ttm-social-updated"))
  return id
}

function settlePendingMessage(profileId: number, pendingId: string, confirmed: { id: string; at: number } | null): void {
  pendingMessageIds.delete(pendingId)
  updateThreadMessages(profileId, (messages) => {
    if (!confirmed) return messages.filter((m) => m.id !== pendingId)
    // A poll may already have brought the confirmed copy: then just drop the temporary one.
    if (messages.some((m) => m.id === confirmed.id)) return messages.filter((m) => m.id !== pendingId)
    return messages.map((m) => (m.id === pendingId ? { ...m, id: confirmed.id, at: confirmed.at } : m))
  })
}

/**
 * Open chat without a socket: fetch the messages and update the thread only when something
 * changed (new or removed messages). Returns the thread when it changed, else null.
 */
export async function pollServerMessagesForProfile(
  profileId: number,
  locale: Locale,
  position: GeoPosition | null
): Promise<ChatThread | null> {
  const mode = await getAppMode()
  if (mode === "demo") return null
  const matchId = await resolveMatchIdForProfile(profileId)
  if (isLocalMatchId(matchId)) return null
  const detail = await fetchMatchDetail(matchId)
  if (!detail.ok) return null
  const local = (load().chats.find((c) => c.profileId === profileId)?.messages ?? []).filter(
    (m) => m.from !== "system" && !pendingMessageIds.has(m.id)
  )
  const server = detail.match.messages
  const reactionKey = (r?: { mine: string | null; theirs: string | null }) => `${r?.mine ?? ""}|${r?.theirs ?? ""}`
  const same =
    local.length === server.length &&
    local.every((m, i) => m.id === server[i]?.id && reactionKey(m.reactions) === reactionKey(server[i]?.reactions))
  if (same) return null
  return withoutDeletedThread(syncServerThreadMessages(profileId, server, locale, position))
}

/** Replace my reaction on one message of the thread (local copy only). */
function applyLocalReaction(profileId: number, messageId: string, emoji: string | null): string | null | undefined {
  const state = load()
  const thread = state.chats.find((c) => c.profileId === profileId)
  const msg = thread?.messages.find((m) => m.id === messageId)
  if (!thread || !msg) return undefined
  const previous = msg.reactions?.mine ?? null
  const theirs = msg.reactions?.theirs ?? null
  const messages = thread.messages.map((m) =>
    m.id === messageId ? { ...m, reactions: emoji || theirs ? { mine: emoji, theirs } : undefined } : m
  )
  save({ ...state, chats: state.chats.map((c) => (c.profileId === profileId ? { ...c, messages } : c)) })
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ttm-social-updated"))
  return previous
}

/**
 * Put (or with null remove) my reaction on the other person's message: shown at once, saved on
 * the server, undone when the server refuses. Returns an error code or null.
 */
export async function setChatReaction(profileId: number, messageId: string, emoji: string | null): Promise<string | null> {
  const previous = applyLocalReaction(profileId, messageId, emoji)
  if (previous === undefined) return "not_found"
  const matchId = await resolveMatchIdForProfile(profileId)
  if (isLocalMatchId(matchId)) return null
  const { sendMessageReaction } = await import("@/client/lib/matches/api")
  const res = await sendMessageReaction(matchId, messageId, emoji)
  if (res.ok) return null
  applyLocalReaction(profileId, messageId, previous)
  return res.error ?? "reaction_failed"
}

export type SendChatMessageResult =
  | { mode: "local" }
  | { mode: "server"; payload: MessageSentResponse; matchId: string; systemMessage?: string }
  | { mode: "error"; reason: string }

/** Send chat message — server in production, localStorage fallback in demo. */
export async function sendChatMessage(
  profileId: number,
  text: string,
  locale: Locale,
  position: GeoPosition | null
): Promise<SendChatMessageResult> {
  const trimmed = text.trim()
  if (!trimmed || profileId <= 0) return { mode: "error", reason: "empty" }

  const mode = await getAppMode()
  if (mode === "demo") {
    sendMessage(profileId, trimmed, locale, position)
    return { mode: "local" }
  }

  const matchId = await resolveMatchIdForProfile(profileId)
  if (isLocalMatchId(matchId)) {
    sendMessage(profileId, trimmed, locale, position)
    return { mode: "local" }
  }

  const pendingId = addPendingMessage(profileId, trimmed, locale, position)
  // Sends go out one after another, so quick messages keep their order.
  const run = sendQueue.then(() => sendMatchMessage(matchId, trimmed))
  sendQueue = run.catch(() => null)
  const result = await run
  if (!result.ok) {
    if ("demoFallback" in result && result.demoFallback) {
      settlePendingMessage(profileId, pendingId, null)
      sendMessage(profileId, trimmed, locale, position)
      return { mode: "local" }
    }
    settlePendingMessage(profileId, pendingId, null)
    return { mode: "error", reason: ("error" in result ? result.error : undefined) ?? "send_failed" }
  }

  // Swap the temporary message for the saved one; no need to reload the whole conversation.
  const createdAt = Date.parse(result.message.createdAt)
  settlePendingMessage(profileId, pendingId, {
    id: result.message.id,
    at: Number.isFinite(createdAt) ? createdAt : Date.now(),
  })

  const payload: MessageSentResponse = {
    ...(result.bond ?? {
      prolonged: false,
      bondLevel: 0,
      totalMessages: 0,
      bondProgress: 0,
      prolongCount: 0,
      messagesUntilNext: 5,
    }),
    systemMessage: result.systemMessage,
    gamification: result.gamification,
  }

  if (typeof window !== "undefined" && result.bond) {
    window.dispatchEvent(
      new CustomEvent("ttm-bond-updated", { detail: { profileId, payload, matchId } })
    )
    if (payload.prolonged) {
      window.dispatchEvent(new CustomEvent("ttm-connection-updated"))
    }
  }

  return {
    mode: "server",
    payload,
    matchId,
    systemMessage: result.systemMessage,
  }
}

/** Load persisted messages for an open chat thread. */
export async function loadServerMessagesForProfile(
  profileId: number,
  locale: Locale,
  position: GeoPosition | null
): Promise<ChatThread | null> {
  const mode = await getAppMode()
  if (mode === "demo") return null

  const matchId = await resolveMatchIdForProfile(profileId)
  if (isLocalMatchId(matchId)) return null

  const detail = await fetchMatchDetail(matchId)
  if (!detail.ok) return null

  return withoutDeletedThread(syncServerThreadMessages(profileId, detail.match.messages, locale, position))
}

/** Merge server match list with local demo threads for inbox display. */
export async function getChatsWithServerSync(
  locale: Locale,
  position: GeoPosition | null
): Promise<ChatThread[]> {
  const local = getChats(locale, position)
  const serverThreads = await loadServerChatThreads(locale, position)
  if (serverThreads === null) return local
  return withoutDeleted(mergeChatThreads(local, serverThreads))
}

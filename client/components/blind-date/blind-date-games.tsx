"use client"

import { PairGames, type PairGamesActions } from "@/client/components/games/pair-games"
import { blindDateApi, type ApiResult, type BlindRoom } from "@/client/lib/blind-date-client"

/** Blind Date games: the shared games UI wired to the room API. */
export function BlindGames(props: {
  room: BlindRoom
  now: number
  onRoom: (r: BlindRoom) => void
  onError: (code: string) => void
}) {
  const { room, onRoom } = props
  const apply = async (call: Promise<ApiResult<BlindRoom>>): Promise<string | null> => {
    const res = await call
    if (!res.ok) return res.error
    onRoom(res.data)
    return null
  }
  const actions: PairGamesActions = {
    start: (key, category) => apply(blindDateApi.startGame(room.id, key, category)),
    answer: (sessionId, round, answer) => apply(blindDateApi.answer(room.id, sessionId, round, answer)),
    skip: (sessionId, round) => apply(blindDateApi.skipRound(room.id, sessionId, round)),
    end: (sessionId) => apply(blindDateApi.endGame(room.id, sessionId)),
  }
  return (
    <PairGames
      game={room.game}
      gamesPlayed={room.gamesPlayed}
      peerName={room.peer.name}
      now={props.now}
      actions={actions}
      onError={props.onError}
    />
  )
}

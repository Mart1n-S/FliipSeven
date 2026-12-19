// Test helpers: a fake multiplayer server for the room store and its screens.
import {
  createSession,
  sessionDraw,
  sessionStay,
  type Session,
  type SessionDeps,
} from '@/application/session/GameSession'
import type {
  Credentials,
  GameUpdate,
  JoinResult,
  PublicGame,
  PublicRoom,
} from '@/infrastructure/multiplayer/protocol'
import type {
  Reply,
  RoomConnection,
  RoomConnectionListeners,
  RoomRequest,
} from '@/infrastructure/multiplayer/socketClient'

export const LEA = { id: 'm-lea', pseudo: 'Léa', connected: true }
export const TOM = { id: 'm-tom', pseudo: 'Tom', connected: true }

export function roomWith(
  members: PublicRoom['members'],
  overrides: Partial<PublicRoom> = {},
): PublicRoom {
  return {
    id: 'room-1',
    code: 'ABC234',
    hostId: LEA.id,
    phase: 'lobby',
    members,
    maxPlayers: 18,
    ...overrides,
  }
}

export function seatOf(memberId: string): Credentials {
  return { roomId: 'room-1', memberId, token: `token-of-${memberId}` }
}

const SESSION_DEPS: SessionDeps = {
  random: { nextInt: () => 0 },
  now: () => '2026-12-19T20:00:00.000Z',
}

/** Léa and Tom's game, dealt by Léa and waiting for Tom (seat 1) to play. */
export function dealtSession(): Session {
  let session = createSession(SESSION_DEPS, ['Léa', 'Tom'])
  while (session.game.dealQueue !== null) session = sessionDraw(SESSION_DEPS, session)
  return session
}

/** The next card is drawn for whoever must receive it. */
export function drawn(session: Session): Session {
  return sessionDraw(SESSION_DEPS, session)
}

/** The player whose turn it is stays. */
export function stayed(session: Session): Session {
  return sessionStay(SESSION_DEPS, session)
}

/** What the server shows of a session: no deck, Léa at seat 0, Tom at seat 1. */
export function publicGame(session: Session, overrides: Partial<PublicGame> = {}): PublicGame {
  const { deck, discard, ...table } = session.game
  return {
    table,
    deckSize: deck.length,
    discardSize: discard.length,
    lastEvent: session.lastEvent,
    lastDrawnCardId: session.lastDrawnCardId,
    lastRoundScores: session.lastRoundScores,
    lastRoundEnd: session.lastRoundEnd,
    seats: [LEA.id, TOM.id],
    ready: [],
    clock: null,
    ...overrides,
  }
}

/** The push that brings a phone from `from` journal entries up to this session. */
export function updateTo(
  session: Session,
  from: number,
  overrides: Partial<PublicGame> = {},
): GameUpdate {
  return { game: publicGame(session, overrides), from, entries: session.history.slice(from) }
}

export interface Sent {
  readonly event: RoomRequest
  readonly payload: unknown
}

type Answer = (event: RoomRequest, payload: unknown) => Reply<unknown> | undefined

/**
 * Stands in for the multiplayer server: records each request and answers
 * with `answer` (when it returns a reply) or a plain success. Creating a
 * room seats Léa as host; joining seats Tom next to her.
 */
export function fakeServer() {
  const server = {
    listeners: null as RoomConnectionListeners | null,
    online: false,
    sent: [] as Sent[],
    closed: 0,
    answer: (() => undefined) as Answer,
    /** Push something from the server, as Socket.IO would. */
    get push(): RoomConnectionListeners {
      if (server.listeners === null) throw new Error('No connection open.')
      return server.listeners
    },
    connect(listeners: RoomConnectionListeners): RoomConnection {
      server.listeners = listeners
      return {
        async request(event, payload) {
          if (!server.online) {
            server.online = true
            listeners.status('online')
          }
          server.sent.push({ event, payload })
          return (server.answer(event, payload) ?? defaultAnswer(event)) as never
        },
        close() {
          server.closed += 1
          server.online = false
        },
      }
    },
    events(): RoomRequest[] {
      return server.sent.map((s) => s.event)
    },
  }
  return server
}

function defaultAnswer(event: RoomRequest): Reply<unknown> {
  const joined = (memberId: string, room: PublicRoom): Reply<JoinResult> => ({
    ok: true,
    data: { credentials: seatOf(memberId), room },
  })
  switch (event) {
    case 'room:create':
      return joined(LEA.id, roomWith([LEA]))
    case 'room:join':
      return joined(TOM.id, roomWith([LEA, TOM]))
    case 'room:resume':
      return joined(LEA.id, roomWith([LEA, TOM]))
    default:
      return { ok: true, data: null }
  }
}

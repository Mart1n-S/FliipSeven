// Test helpers: a fake multiplayer server for the room store and its screens.
import type { Credentials, JoinResult, PublicRoom } from '@/infrastructure/multiplayer/protocol'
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

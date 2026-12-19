import { io, type Socket } from 'socket.io-client'
import {
  SOCKET_PATH,
  type Ack,
  type ClientToServerEvents,
  type ClosedReason,
  type ErrorCode,
  type GameUpdate,
  type PublicRoom,
  type ServerToClientEvents,
} from './protocol'

/** How a request can fail: a refusal from the server, or no server to ask. */
export type RequestError = ErrorCode | 'NETWORK'

export type Reply<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: RequestError }

export type RoomRequest = keyof ClientToServerEvents
export type RequestOf<E extends RoomRequest> = Parameters<ClientToServerEvents[E]>[0]
type AckOf<E extends RoomRequest> = Parameters<Parameters<ClientToServerEvents[E]>[1]>[0]
export type ResultOf<E extends RoomRequest> = AckOf<E> extends Ack<infer T> ? T : never

/** What the server pushes, and the connection going up or down. */
export interface RoomConnectionListeners {
  state(room: PublicRoom): void
  /** The game moved on: the new table and the journal entries this phone lacks. */
  game(update: GameUpdate): void
  closed(reason: ClosedReason): void
  draining(): void
  /** `online` again after a drop: the server has forgotten this phone, it must claim its seat. */
  status(status: 'online' | 'offline'): void
}

/** The line between a phone and the multiplayer server. */
export interface RoomConnection {
  /** Send a request and wait for the answer. Never throws: a lost server is `NETWORK`. */
  request<E extends RoomRequest>(event: E, payload: RequestOf<E>): Promise<Reply<ResultOf<E>>>
  /** Hang up for good. */
  close(): void
}

export interface ConnectOptions {
  /** Server address. By default the page's own origin, as in production. */
  readonly url?: string
  readonly connectTimeoutMs?: number
  readonly requestTimeoutMs?: number
}

/**
 * Open a connection to the multiplayer server (lazily: on the first request).
 *
 * WebSocket only: long polling would need every request of a phone to reach
 * the same server instance, and two instances run side by side while the
 * server is being updated. Socket.IO reconnects on its own after a drop.
 */
export function connectToRoomServer(
  listeners: RoomConnectionListeners,
  options: ConnectOptions = {},
): RoomConnection {
  const connectTimeoutMs = options.connectTimeoutMs ?? 10_000
  const requestTimeoutMs = options.requestTimeoutMs ?? 8_000
  const socketOptions = { path: SOCKET_PATH, transports: ['websocket'], autoConnect: false }
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> =
    options.url === undefined ? io(socketOptions) : io(options.url, socketOptions)

  socket.on('room:state', (room) => listeners.state(room))
  socket.on('game:state', (update) => listeners.game(update))
  socket.on('room:closed', (reason) => listeners.closed(reason))
  socket.on('server:draining', () => listeners.draining())
  socket.on('connect', () => listeners.status('online'))
  socket.on('disconnect', () => listeners.status('offline'))

  /** Resolves once connected, or with the reason it could not be. */
  function connected(): Promise<RequestError | null> {
    if (socket.connected) return Promise.resolve(null)
    if (!socket.active) socket.connect()
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish('NETWORK'), connectTimeoutMs)
      const onConnect = () => finish(null)
      const onError = (error: Error) => {
        // Refused by the server itself (too many connections from this
        // address, or the server is full): Socket.IO will not retry this
        // one on its own.
        if (!socket.active) finish(refusal(error.message))
      }
      function finish(result: RequestError | null): void {
        clearTimeout(timer)
        socket.off('connect', onConnect)
        socket.off('connect_error', onError)
        resolve(result)
      }
      socket.on('connect', onConnect)
      socket.on('connect_error', onError)
    })
  }

  return {
    async request(event, payload) {
      const failure = await connected()
      if (failure !== null) return { ok: false, error: failure }
      // The event map cannot follow a generic event name: the types above
      // already tie each request to its answer.
      const untyped = socket as unknown as Socket
      try {
        return await untyped.timeout(requestTimeoutMs).emitWithAck(event, payload)
      } catch {
        return { ok: false, error: 'NETWORK' }
      }
    },
    close() {
      socket.removeAllListeners()
      socket.disconnect()
    },
  }
}

/** What a refused connection means for the player: the server says why. */
function refusal(message: string): RequestError {
  return message === 'RATE_LIMITED' || message === 'TOO_MANY_ROOMS' ? message : 'NETWORK'
}

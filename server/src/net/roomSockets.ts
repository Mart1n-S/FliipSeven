import type { Server, Socket } from 'socket.io'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type {
  Ack,
  ClientToServerEvents,
  ClosedReason,
  ErrorCode,
  GameUpdate,
  ServerToClientEvents,
} from '@/infrastructure/multiplayer/protocol'
import { autoStepDelay, DEFAULT_PACING, isBigMoment, type Move, type Pacing } from '../game/table'
import type { Logger } from '../log'
import type { Member, Room, RoomRegistry } from '../rooms/RoomRegistry'
import { clientIp } from './clientIp'
import { ConnectionCounter, TokenBucket, WindowLimiter } from './rateLimit'
import {
  parseCreate,
  parseCredentials,
  parseEmpty,
  parseJoin,
  parseKick,
  parseResolve,
} from './validate'

export interface SocketData {
  /** Used for rate limiting only (see `clientIp`). */
  ip: string
  roomId: string | null
  memberId: string | null
}

export type Flip7Io = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>
type Flip7Socket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>

export interface Limits {
  /** Rooms one address may open per window. */
  readonly createsPerWindow: number
  /** Join attempts per address per window, wrong codes included: a full table on one Wi-Fi. */
  readonly joinsPerWindow: number
  /**
   * Come-back attempts per address per window. Generous: every locked
   * screen or network drop is one, for each phone of a table sharing one
   * Wi-Fi. The 128-bit token cannot be guessed, so this only bounds the work.
   */
  readonly resumesPerWindow: number
  readonly windowMs: number
  /** Simultaneous connections per address: a whole table on one Wi-Fi fits. */
  readonly connectionsPerAddress: number
  /**
   * Simultaneous connections in all, whatever their address. This is what
   * bounds the server's memory: a limit per address does not, against
   * many addresses.
   */
  readonly maxConnections: number
  /** Messages per connection: sustained rate, and short burst. */
  readonly messagesPerSecond: number
  readonly messageBurst: number
}

export const DEFAULT_LIMITS: Limits = {
  createsPerWindow: 6,
  joinsPerWindow: 60,
  resumesPerWindow: 300,
  windowMs: 10 * 60_000,
  connectionsPerAddress: 40,
  maxConnections: Number.POSITIVE_INFINITY,
  messagesPerSecond: 5,
  messageBurst: 20,
}

export interface RoomSocketOptions {
  readonly registry: RoomRegistry
  readonly logger: Logger
  readonly random: RandomProvider
  readonly trustProxy: string | null
  readonly isDraining: () => boolean
  readonly limits?: Partial<Limits>
  /** How fast the server plays its own steps (the deal...). Tests make it instant. */
  readonly pacing?: Partial<Pacing>
  /**
   * How late the server acts on a countdown that ran out (ms): a tap made
   * in the last instant on a phone still reaches it in time.
   */
  readonly clockGraceMs?: number
}

const DEFAULT_CLOCK_GRACE_MS = 500

export interface RoomSockets {
  /** Housekeeping: expired rooms, absent hosts, old rate-limit entries. */
  sweep(): void
  /** Tell every phone that the server is about to stop. */
  announceDraining(): void
  /** Cancel the steps the server was about to play (shutdown). */
  stop(): void
}

/**
 * Wire the room messages to the registry.
 *
 * Every request is answered through its acknowledgement: `{ ok: true }`
 * with the result, or `{ ok: false, error }` with a code the phone turns
 * into a sentence. A request without acknowledgement is ignored.
 */
export function attachRoomSockets(io: Flip7Io, options: RoomSocketOptions): RoomSockets {
  const { registry, logger } = options
  const limits: Limits = { ...DEFAULT_LIMITS, ...options.limits }
  const createLimiter = new WindowLimiter(limits.createsPerWindow, limits.windowMs)
  const joinLimiter = new WindowLimiter(limits.joinsPerWindow, limits.windowMs)
  const resumeLimiter = new WindowLimiter(limits.resumesPerWindow, limits.windowMs)
  const connections = new ConnectionCounter(limits.connectionsPerAddress)
  const pacing: Pacing = { ...DEFAULT_PACING, ...options.pacing }
  const deps = { random: options.random }
  /** The connection currently holding each seat. */
  const socketByMember = new Map<string, Flip7Socket>()
  /** The next step the server plays in each game (the deal...). */
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** When each game's countdown runs out. */
  const clockTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const clockGraceMs = options.clockGraceMs ?? DEFAULT_CLOCK_GRACE_MS
  /** How much of each game's journal the phones already have. */
  const journalSent = new Map<string, number>()

  /** Connections open right now, all addresses together. */
  let openConnections = 0

  io.use((socket, next) => {
    // Full: the phone says the server has too many games right now.
    if (openConnections >= limits.maxConnections) {
      next(new Error('TOO_MANY_ROOMS'))
      return
    }
    const ip = clientIp(socket.request, options.trustProxy)
    if (!connections.tryOpen(ip)) {
      next(new Error('RATE_LIMITED'))
      return
    }
    openConnections += 1
    socket.data = { ip, roomId: null, memberId: null }
    socket.on('disconnect', () => {
      openConnections -= 1
      connections.close(ip)
    })
    next()
  })

  function broadcast(room: Room): void {
    io.to(room.id).emit('room:state', registry.toPublic(room))
  }

  /** The whole game, journal included: for a phone that (re)joins it. */
  function fullUpdate(room: Room): GameUpdate | null {
    const game = registry.toPublicGame(room)
    if (game === null || room.session === null) return null
    return { game, from: 0, entries: room.session.history }
  }

  /**
   * The game changed: send it to every phone with the new journal
   * entries, then plan the server's next step.
   */
  function gameChanged(room: Room): void {
    if (room.session === null) {
      forgetRoom(room.id)
      return
    }
    const history = room.session.history
    // A new game starts its journal over.
    const sent = Math.min(journalSent.get(room.id) ?? 0, history.length)
    const entries = history.slice(sent)
    // Everyone watches the animation before anyone plays on, and the next
    // countdown only starts after it.
    if (entries.some(isBigMoment)) registry.holdMoves(room.id, pacing.highlightMs)
    const game = registry.toPublicGame(room)
    if (game === null) return
    io.to(room.id).emit('game:state', { game, from: sent, entries })
    journalSent.set(room.id, history.length)
    if (game.table.phase === 'finished')
      logger.info('game finished', { rounds: game.table.roundNumber })
    planStep(room, entries)
    scheduleClock(room.id)
  }

  /** Act when the room's countdown runs out (the registry says what it costs). */
  function scheduleClock(roomId: string): void {
    cancelClock(roomId)
    const delay = registry.clockDelay(roomId)
    if (delay === null) return
    clockTimers.set(
      roomId,
      setTimeout(() => {
        clockTimers.delete(roomId)
        try {
          const room = registry.timeout(roomId, deps)
          // Not over after all (the countdown moved): wait for its new end.
          if (room === null) scheduleClock(roomId)
          else gameChanged(room)
        } catch (error) {
          logger.error('timeout failed', {
            error: error instanceof Error ? error.message : 'unknown',
          })
        }
      }, delay + clockGraceMs),
    )
  }

  function cancelClock(roomId: string): void {
    clearTimeout(clockTimers.get(roomId))
    clockTimers.delete(roomId)
  }

  function planStep(room: Room, fresh: GameUpdate['entries']): void {
    cancelStep(room.id)
    if (room.session === null) return
    const delay = autoStepDelay(room.session.game, fresh, pacing)
    if (delay === null) return
    timers.set(
      room.id,
      setTimeout(() => {
        timers.delete(room.id)
        try {
          const next = registry.autoStep(room.id, deps)
          if (next !== null) gameChanged(next)
        } catch (error) {
          logger.error('server step failed', {
            error: error instanceof Error ? error.message : 'unknown',
          })
        }
      }, delay),
    )
  }

  function cancelStep(roomId: string): void {
    clearTimeout(timers.get(roomId))
    timers.delete(roomId)
  }

  /** A room is gone, or its game: forget the game. */
  function forgetRoom(roomId: string): void {
    cancelStep(roomId)
    cancelClock(roomId)
    journalSent.delete(roomId)
  }

  function bind(socket: Flip7Socket, room: Room, member: Member): void {
    const previous = socketByMember.get(member.id)
    if (previous !== undefined && previous !== socket) close(previous, 'replaced')
    socket.data.roomId = room.id
    socket.data.memberId = member.id
    socketByMember.set(member.id, socket)
    void socket.join(room.id)
  }

  function unbind(socket: Flip7Socket): void {
    const { roomId, memberId } = socket.data
    if (roomId !== null) void socket.leave(roomId)
    if (memberId !== null && socketByMember.get(memberId) === socket)
      socketByMember.delete(memberId)
    socket.data.roomId = null
    socket.data.memberId = null
  }

  /** This connection no longer holds a seat: say why, then hang up. */
  function close(socket: Flip7Socket, reason: ClosedReason): void {
    unbind(socket)
    socket.emit('room:closed', reason)
    socket.disconnect(true)
  }

  io.on('connection', (socket) => {
    const bucket = new TokenBucket(limits.messagesPerSecond, limits.messageBurst)

    /** Rate limit, validate, run, and always answer. */
    function handle<T, R>(
      raw: unknown,
      ack: unknown,
      parse: (raw: unknown) => T | null,
      run: (req: T) => Ack<R>,
    ): void {
      if (typeof ack !== 'function') return
      const reply = ack as (res: Ack<R>) => void
      if (!bucket.tryTake()) return reply(failure('RATE_LIMITED'))
      const req = parse(raw)
      if (req === null) return reply(failure('INVALID_REQUEST'))
      try {
        reply(run(req))
      } catch (error) {
        logger.error('request failed', {
          error: error instanceof Error ? error.message : 'unknown',
        })
        reply(failure('INVALID_REQUEST'))
      }
    }

    /** The seat this connection holds, or null. */
    function seat(): { roomId: string; memberId: string } | null {
      const { roomId, memberId } = socket.data
      return roomId === null || memberId === null ? null : { roomId, memberId }
    }

    socket.on('room:create', (raw, ack) =>
      handle(raw, ack, parseCreate, (req) => {
        if (seat() !== null) return failure('INVALID_REQUEST')
        if (options.isDraining()) return failure('SERVER_DRAINING')
        if (!createLimiter.tryHit(socket.data.ip)) return failure('RATE_LIMITED')
        const result = registry.create(req.pseudo)
        if (!result.ok) return failure(result.error)
        const { room, member } = result.value
        bind(socket, room, member)
        logger.info('room created', { rooms: registry.size })
        return success({
          credentials: { roomId: room.id, memberId: member.id, token: member.token },
          room: registry.toPublic(room),
        })
      }),
    )

    socket.on('room:join', (raw, ack) =>
      handle(raw, ack, parseJoin, (req) => {
        if (seat() !== null) return failure('INVALID_REQUEST')
        if (options.isDraining()) return failure('SERVER_DRAINING')
        if (!joinLimiter.tryHit(socket.data.ip)) return failure('RATE_LIMITED')
        const result = registry.join(req.code, req.pseudo)
        if (!result.ok) return failure(result.error)
        const { room, member } = result.value
        bind(socket, room, member)
        broadcast(room)
        return success({
          credentials: { roomId: room.id, memberId: member.id, token: member.token },
          room: registry.toPublic(room),
        })
      }),
    )

    socket.on('room:resume', (raw, ack) =>
      handle(raw, ack, parseCredentials, (req) => {
        if (seat() !== null) return failure('INVALID_REQUEST')
        if (!resumeLimiter.tryHit(socket.data.ip)) return failure('RATE_LIMITED')
        const result = registry.authenticate(req.roomId, req.memberId, req.token)
        if (!result.ok) return failure(result.error)
        const { room, member } = result.value
        bind(socket, room, member)
        registry.setConnected(room.id, member.id, true)
        broadcast(room)
        const game = fullUpdate(room)
        if (game !== null) socket.emit('game:state', game)
        // Back in a game nobody was connected to: its countdown starts over.
        scheduleClock(room.id)
        return success({ credentials: req, room: registry.toPublic(room) })
      }),
    )

    socket.on('room:kick', (raw, ack) =>
      handle(raw, ack, parseKick, (req) => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const result = registry.kick(current.roomId, current.memberId, req.memberId, req.changeCode)
        if (!result.ok) return failure(result.error)
        const kickedSocket = socketByMember.get(result.value.kicked.id)
        if (kickedSocket !== undefined) close(kickedSocket, 'kicked')
        broadcast(result.value.room)
        logger.info('member kicked', { codeChanged: req.changeCode })
        return success(null)
      }),
    )

    socket.on('room:new-code', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const result = registry.renewCode(current.roomId, current.memberId)
        if (!result.ok) return failure(result.error)
        broadcast(result.value)
        return success(null)
      }),
    )

    socket.on('room:start', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        if (options.isDraining()) return failure('SERVER_DRAINING')
        const result = registry.start(current.roomId, current.memberId, deps)
        if (!result.ok) return failure(result.error)
        broadcast(result.value)
        journalSent.set(result.value.id, 0)
        gameChanged(result.value)
        logger.info('game started', { players: result.value.members.length })
        return success(null)
      }),
    )

    socket.on('room:leave', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const before = registry.get(current.roomId)?.session
        const result = registry.leave(current.roomId, current.memberId)
        unbind(socket)
        if (!result.ok) return failure(result.error)
        const room = result.value.room
        if (room === null) forgetRoom(current.roomId)
        else {
          broadcast(room)
          if (room.session !== before) gameChanged(room)
          else scheduleClock(room.id)
        }
        return success(null)
      }),
    )

    socket.on('room:quit', (raw, ack) =>
      handle(raw, ack, parseCredentials, (req) => {
        const current = seat()
        if (current !== null && current.memberId !== req.memberId) {
          return failure('INVALID_REQUEST')
        }
        if (!resumeLimiter.tryHit(socket.data.ip)) return failure('RATE_LIMITED')
        const check = registry.authenticate(req.roomId, req.memberId, req.token)
        if (!check.ok) return failure(check.error)
        const phase = check.value.room.phase
        const result = registry.quit(req.roomId, req.memberId)
        if (!result.ok) return failure(result.error)

        // The seat is gone: whichever connection held it lets go of it.
        const holder = socketByMember.get(req.memberId)
        if (holder !== undefined && holder !== socket) close(holder, 'quit')
        if (current !== null) unbind(socket)
        const room = result.value.room
        if (room === null) forgetRoom(req.roomId)
        else {
          broadcast(room)
          if (room.session !== null) gameChanged(room)
        }
        logger.info('member quit', { phase })
        return success(null)
      }),
    )

    /** A move of the player holding this connection's seat. */
    function play(move: Move): Ack<null> {
      const current = seat()
      if (current === null) return failure('NOT_IN_ROOM')
      const result = registry.play(current.roomId, current.memberId, move, deps)
      if (!result.ok) return failure(result.error)
      gameChanged(result.value)
      return success(null)
    }

    socket.on('game:draw', (raw, ack) => handle(raw, ack, parseEmpty, () => play({ kind: 'draw' })))
    socket.on('game:stay', (raw, ack) => handle(raw, ack, parseEmpty, () => play({ kind: 'stay' })))
    socket.on('game:resolve', (raw, ack) =>
      handle(raw, ack, parseResolve, (req) => play({ kind: 'resolve', target: req.target })),
    )

    socket.on('game:ready', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const result = registry.ready(current.roomId, current.memberId)
        if (!result.ok) return failure(result.error)
        gameChanged(result.value)
        return success(null)
      }),
    )

    socket.on('game:replay', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const result = registry.replay(current.roomId, current.memberId)
        if (!result.ok) return failure(result.error)
        forgetRoom(current.roomId)
        broadcast(result.value)
        return success(null)
      }),
    )

    socket.on('game:sync', (raw, ack) =>
      handle(raw, ack, parseEmpty, () => {
        const current = seat()
        if (current === null) return failure('NOT_IN_ROOM')
        const room = registry.get(current.roomId)
        const update = room === undefined ? null : fullUpdate(room)
        return update === null ? failure('MOVE_NOT_ALLOWED') : success(update)
      }),
    )

    socket.on('disconnect', () => {
      const current = seat()
      // A seat taken over by another connection is not a disconnection.
      if (current === null || socketByMember.get(current.memberId) !== socket) return
      socketByMember.delete(current.memberId)
      const before = registry.get(current.roomId)?.session
      const room = registry.setConnected(current.roomId, current.memberId, false)
      if (room === null) return
      broadcast(room)
      // Between rounds, the others may no longer wait for this player.
      if (room.session !== before) gameChanged(room)
      // Nobody left connected: the countdown stops.
      else scheduleClock(room.id)
    })
  })

  return {
    sweep() {
      const { deleted, hostChanged } = registry.sweep()
      for (const room of deleted) {
        forgetRoom(room.id)
        for (const member of room.members) {
          const socket = socketByMember.get(member.id)
          if (socket !== undefined) close(socket, 'expired')
        }
      }
      for (const room of hostChanged) broadcast(room)
      if (deleted.length > 0)
        logger.info('rooms expired', { count: deleted.length, rooms: registry.size })
      createLimiter.prune()
      joinLimiter.prune()
      resumeLimiter.prune()
    },
    announceDraining() {
      io.emit('server:draining')
    },
    stop() {
      for (const roomId of [...timers.keys()]) cancelStep(roomId)
      for (const roomId of [...clockTimers.keys()]) cancelClock(roomId)
    },
  }
}

function success<R>(data: R): Ack<R> {
  return { ok: true, data }
}

function failure<R>(error: ErrorCode): Ack<R> {
  return { ok: false, error }
}

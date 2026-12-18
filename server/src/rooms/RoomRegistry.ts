import { timingSafeEqual } from 'node:crypto'
import {
  createSession,
  sessionRemovePlayer,
  type Session,
  type SessionDeps,
} from '@/application/session/GameSession'
import { MIN_PLAYERS } from '@/domain/rules/game'
import {
  normalizePseudo,
  normalizeRoomCode,
  samePseudo,
  type ErrorCode,
  type PublicRoom,
  type RoomPhase,
} from '@/infrastructure/multiplayer/protocol'
import { cryptoIds, type IdSource } from './ids'

export interface Member {
  readonly id: string
  readonly pseudo: string
  /** Secret proof of the seat. Never leaves the server except to its owner. */
  readonly token: string
  connected: boolean
  /** When the connection was lost (ms), `null` while connected. */
  disconnectedAt: number | null
}

export interface Room {
  readonly id: string
  code: string
  hostId: string
  phase: RoomPhase
  /** Join order, which is also the seating order once the game starts. */
  readonly members: Member[]
  session: Session | null
  /** Since when nobody is connected (ms), `null` while someone is. */
  emptySince: number | null
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ErrorCode }

export interface RegistryOptions {
  readonly maxRooms: number
  readonly maxPlayersPerRoom: number
  readonly now?: () => number
  readonly ids?: IdSource
  /** A room nobody is connected to is deleted after this long. */
  readonly emptyRoomTtlMs?: number
  /** In the waiting room, a disconnected host hands over after this long. */
  readonly hostGraceMs?: number
}

export interface SweepOutcome {
  /** Rooms deleted because nobody was left connected. */
  readonly deleted: readonly Room[]
  /** Waiting rooms whose host changed because the host was gone too long. */
  readonly hostChanged: readonly Room[]
}

const DEFAULT_EMPTY_ROOM_TTL_MS = 10 * 60_000
const DEFAULT_HOST_GRACE_MS = 60_000

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: ErrorCode): Result<T> => ({ ok: false, error })

/**
 * Every room of the server, in memory only. Nothing is written anywhere:
 * when the process stops, the rooms are gone.
 *
 * Knows nothing about the network: the socket layer calls it and sends
 * the results. Every check that protects a room lives here (who may kick,
 * who may start, who may come back), so it is tested without a socket.
 */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>()
  private readonly roomIdByCode = new Map<string, string>()
  private readonly now: () => number
  private readonly ids: IdSource
  private readonly emptyRoomTtlMs: number
  private readonly hostGraceMs: number
  private readonly options: RegistryOptions

  constructor(options: RegistryOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.ids = options.ids ?? cryptoIds
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? DEFAULT_EMPTY_ROOM_TTL_MS
    this.hostGraceMs = options.hostGraceMs ?? DEFAULT_HOST_GRACE_MS
  }

  get size(): number {
    return this.rooms.size
  }

  /**
   * Games still worth waiting for before shutting down: started, not over,
   * and with at least one player connected.
   */
  get activeGamesCount(): number {
    let count = 0
    for (const room of this.rooms.values()) {
      const unfinished = room.session !== null && room.session.game.phase !== 'finished'
      if (room.phase === 'playing' && unfinished && room.emptySince === null) count += 1
    }
    return count
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId)
  }

  /** Open a room; the creator is its host. */
  create(rawPseudo: string): Result<{ room: Room; member: Member }> {
    if (this.rooms.size >= this.options.maxRooms) return fail('TOO_MANY_ROOMS')
    const pseudo = normalizePseudo(rawPseudo)
    if (pseudo === null) return fail('PSEUDO_INVALID')

    const member = this.newMember(pseudo)
    const room: Room = {
      id: this.ids.roomId(),
      code: this.uniqueCode(),
      hostId: member.id,
      phase: 'lobby',
      members: [member],
      session: null,
      emptySince: null,
    }
    this.rooms.set(room.id, room)
    this.roomIdByCode.set(room.code, room.id)
    return ok({ room, member })
  }

  /** Join the waiting room that has this code. */
  join(rawCode: string, rawPseudo: string): Result<{ room: Room; member: Member }> {
    const code = normalizeRoomCode(rawCode)
    const roomId = code === null ? undefined : this.roomIdByCode.get(code)
    const room = roomId === undefined ? undefined : this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    // Once started, nobody new can sit down: only the players of the game
    // can come back, with their token.
    if (room.phase !== 'lobby') return fail('GAME_STARTED')
    if (room.members.length >= this.options.maxPlayersPerRoom) return fail('ROOM_FULL')

    const pseudo = normalizePseudo(rawPseudo)
    if (pseudo === null) return fail('PSEUDO_INVALID')
    if (room.members.some((m) => samePseudo(m.pseudo, pseudo))) return fail('PSEUDO_TAKEN')

    const member = this.newMember(pseudo)
    room.members.push(member)
    room.emptySince = null
    return ok({ room, member })
  }

  /** Prove a seat with its token (reload, reconnection). */
  authenticate(
    roomId: string,
    memberId: string,
    token: string,
  ): Result<{ room: Room; member: Member }> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    const member = room.members.find((m) => m.id === memberId)
    if (member === undefined || !sameSecret(member.token, token)) return fail('UNKNOWN_MEMBER')
    return ok({ room, member })
  }

  /**
   * The host excludes a player. Their token dies with their seat. With
   * `changeCode`, the code changes too, so they cannot come back with it;
   * the players already in the room are not affected (they hold tokens).
   */
  kick(
    roomId: string,
    actorId: string,
    targetId: string,
    changeCode: boolean,
  ): Result<{ room: Room; kicked: Member }> {
    const check = this.requireHostInLobby(roomId, actorId)
    if (!check.ok) return fail(check.error)
    const room = check.value
    if (targetId === actorId) return fail('INVALID_REQUEST')
    const index = room.members.findIndex((m) => m.id === targetId)
    if (index < 0) return fail('UNKNOWN_MEMBER')

    const [kicked] = room.members.splice(index, 1) as [Member]
    if (changeCode) this.replaceCode(room)
    return ok({ room, kicked })
  }

  /** The host replaces the room code; the old one stops working at once. */
  renewCode(roomId: string, actorId: string): Result<Room> {
    const check = this.requireHostInLobby(roomId, actorId)
    if (!check.ok) return fail(check.error)
    this.replaceCode(check.value)
    return ok(check.value)
  }

  /** The host starts the game: seats follow the join order. */
  start(roomId: string, actorId: string, deps: SessionDeps): Result<Room> {
    const check = this.requireHostInLobby(roomId, actorId)
    if (!check.ok) return fail(check.error)
    const room = check.value
    if (room.members.length < MIN_PLAYERS) return fail('NOT_ENOUGH_PLAYERS')
    // Everyone must be there when the cards are dealt.
    if (room.members.some((m) => !m.connected)) return fail('PLAYER_DISCONNECTED')

    room.session = createSession(
      deps,
      room.members.map((m) => m.pseudo),
    )
    room.phase = 'playing'
    return ok(room)
  }

  /**
   * A player leaves on purpose. In the waiting room they lose their seat
   * (and the host role passes on); the room closes when nobody is left.
   * During a game their seat is kept: leaving counts as a disconnection.
   */
  leave(roomId: string, memberId: string): Result<{ room: Room | null }> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    const index = room.members.findIndex((m) => m.id === memberId)
    if (index < 0) return fail('UNKNOWN_MEMBER')

    if (room.phase === 'playing') {
      this.setConnected(roomId, memberId, false)
      return ok({ room })
    }

    room.members.splice(index, 1)
    if (room.members.length === 0) {
      this.delete(room)
      return ok({ room: null })
    }
    if (room.hostId === memberId) room.hostId = nextHost(room).id
    this.refreshEmptySince(room)
    return ok({ room })
  }

  /**
   * A player gives their seat up for good. In the waiting room this is
   * leaving. During a game they leave it with their cards and their score
   * (see `removePlayer` for what happens to the table); once the game is
   * over, the results keep their name. The host role passes on, and the
   * room closes when nobody is left.
   */
  quit(roomId: string, memberId: string): Result<{ room: Room | null }> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    const index = room.members.findIndex((m) => m.id === memberId)
    if (index < 0) return fail('UNKNOWN_MEMBER')

    // Seats follow the join order: the game's players and the members
    // stay aligned as long as both lose the same seat.
    const session = room.session
    if (session !== null && session.game.phase !== 'finished') {
      const now = () => new Date(this.now()).toISOString()
      room.session = sessionRemovePlayer({ now }, session, index)
    }

    room.members.splice(index, 1)
    if (room.members.length === 0) {
      this.delete(room)
      return ok({ room: null })
    }
    if (room.hostId === memberId) room.hostId = nextHost(room).id
    this.refreshEmptySince(room)
    return ok({ room })
  }

  /** Record a connection or a disconnection of a member. */
  setConnected(roomId: string, memberId: string, connected: boolean): Room | null {
    const room = this.rooms.get(roomId)
    const member = room?.members.find((m) => m.id === memberId)
    if (room === undefined || member === undefined) return null
    member.connected = connected
    member.disconnectedAt = connected ? null : this.now()
    this.refreshEmptySince(room)
    return room
  }

  /**
   * Housekeeping, called every minute: delete the rooms nobody is
   * connected to anymore, and hand the host role over when a waiting
   * room's host has been gone too long.
   */
  sweep(): SweepOutcome {
    const now = this.now()
    const deleted: Room[] = []
    const hostChanged: Room[] = []
    for (const room of this.rooms.values()) {
      if (room.emptySince !== null && now - room.emptySince >= this.emptyRoomTtlMs) {
        this.delete(room)
        deleted.push(room)
        continue
      }
      if (room.phase !== 'lobby') continue
      const host = room.members.find((m) => m.id === room.hostId)
      const hostGone =
        host === undefined ||
        (host.disconnectedAt !== null && now - host.disconnectedAt >= this.hostGraceMs)
      const successor = room.members.find((m) => m.connected && m.id !== room.hostId)
      if (hostGone && successor !== undefined) {
        room.hostId = successor.id
        hostChanged.push(room)
      }
    }
    return { deleted, hostChanged }
  }

  /** The room as its members see it: no tokens, no game internals. */
  toPublic(room: Room): PublicRoom {
    return {
      id: room.id,
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      members: room.members.map((m) => ({ id: m.id, pseudo: m.pseudo, connected: m.connected })),
      maxPlayers: this.options.maxPlayersPerRoom,
    }
  }

  // ----- internals -------------------------------------------------

  private newMember(pseudo: string): Member {
    return {
      id: this.ids.memberId(),
      pseudo,
      token: this.ids.token(),
      connected: true,
      disconnectedAt: null,
    }
  }

  private requireHostInLobby(roomId: string, actorId: string): Result<Room> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    if (room.hostId !== actorId) return fail('NOT_HOST')
    if (room.phase !== 'lobby') return fail('GAME_STARTED')
    return ok(room)
  }

  private replaceCode(room: Room): void {
    this.roomIdByCode.delete(room.code)
    room.code = this.uniqueCode()
    this.roomIdByCode.set(room.code, room.id)
  }

  private uniqueCode(): string {
    // 32^6 ≈ 1 billion codes for a few dozen rooms: a collision is rare,
    // and simply drawn again.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const code = this.ids.roomCode()
      if (!this.roomIdByCode.has(code)) return code
    }
    throw new Error('RoomRegistry: could not find a free room code.')
  }

  private refreshEmptySince(room: Room): void {
    const anyoneConnected = room.members.some((m) => m.connected)
    if (anyoneConnected) room.emptySince = null
    else room.emptySince ??= this.now()
  }

  private delete(room: Room): void {
    this.rooms.delete(room.id)
    this.roomIdByCode.delete(room.code)
  }
}

/** The next host: the earliest member still connected, else the earliest member. */
function nextHost(room: Room): Member {
  return room.members.find((m) => m.connected) ?? (room.members[0] as Member)
}

/** Compare two secrets in constant time, so the comparison leaks nothing. */
function sameSecret(expected: string, given: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

import { timingSafeEqual } from 'node:crypto'
import {
  createSession,
  sessionRemovePlayer,
  sessionStartNextRound,
  sessionTimeout,
  TIMEOUTS_BEFORE_STOP,
  type Session,
  type SessionDeps,
} from '@/application/session/GameSession'
import { currentTurn } from '@/application/session/turn'
import { MIN_PLAYERS } from '@/domain/rules/game'
import {
  normalizePseudo,
  normalizeRoomCode,
  samePseudo,
  type ErrorCode,
  type PublicGame,
  type PublicRoom,
  type RoomPhase,
  type TurnClock,
} from '@/infrastructure/multiplayer/protocol'
import { playAutoStep, playMove, type Move } from '../game/table'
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
  /**
   * During a game, the member at each seat of the game, in seat order.
   * `null` for a member who left once the game was over.
   */
  seats: (string | null)[]
  /** Between rounds: the members ready for the next round. */
  readonly ready: Set<string>
  /** Until when (ms) the players wait for the animation of a big moment. */
  movesHeldUntil: number
  /** The countdown of whoever the game waits for, `null` when none runs. */
  clock: RoomClock | null
  /** Each member's timeouts in a row (reset when they play or are ready). */
  readonly timeouts: Map<string, number>
  /** Since when nobody is connected (ms), `null` while someone is. */
  emptySince: number | null
}

/** A countdown of a room, on the server's clock. */
export interface RoomClock {
  /** Who it runs for: the player who draws or stops, who chooses, or the players not ready. */
  readonly kind: 'decide' | 'choose' | 'ready'
  readonly totalMs: number
  /** When it runs out (ms). */
  readonly deadline: number
}

/** How long each kind of wait lasts (ms). */
export interface Clocks {
  /** To draw or stop. */
  readonly decideMs: number
  /** To choose who receives a special card. */
  readonly chooseMs: number
  /** Between rounds, for the others once someone is ready. */
  readonly readyMs: number
}

export const DEFAULT_CLOCKS: Clocks = { decideMs: 30_000, chooseMs: 20_000, readyMs: 30_000 }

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
  /** A disconnected host hands over after this long. */
  readonly hostGraceMs?: number
  readonly clocks?: Partial<Clocks>
}

export interface SweepOutcome {
  /** Rooms deleted because nobody was left connected. */
  readonly deleted: readonly Room[]
  /** Rooms whose host changed because the host was gone too long. */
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
  private readonly clocks: Clocks
  private readonly options: RegistryOptions

  constructor(options: RegistryOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.ids = options.ids ?? cryptoIds
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? DEFAULT_EMPTY_ROOM_TTL_MS
    this.hostGraceMs = options.hostGraceMs ?? DEFAULT_HOST_GRACE_MS
    this.clocks = { ...DEFAULT_CLOCKS, ...options.clocks }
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
      seats: [],
      ready: new Set(),
      movesHeldUntil: 0,
      clock: null,
      timeouts: new Map(),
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
    room.seats = room.members.map((m) => m.id)
    room.ready.clear()
    room.movesHeldUntil = 0
    room.timeouts.clear()
    room.phase = 'playing'
    this.syncClock(room, true)
    return ok(room)
  }

  /** A player plays: draw, stop, or give the special card they drew. */
  play(roomId: string, memberId: string, move: Move, deps: SessionDeps): Result<Room> {
    const found = this.requireSeat(roomId, memberId)
    if (!found.ok) return fail(found.error)
    const { room, session, seat } = found.value
    if (this.now() < room.movesHeldUntil) return fail('TOO_EARLY')
    const result = playMove({ ...deps, now: this.isoNow }, session, seat, move)
    if (!result.ok) return fail(result.error)
    room.session = result.session
    room.timeouts.delete(memberId)
    this.syncClock(room, true)
    return ok(room)
  }

  /**
   * A big moment is playing on the phones: no move for `ms`, and the
   * countdown of the next player only starts after it.
   */
  holdMoves(roomId: string, ms: number): void {
    const room = this.rooms.get(roomId)
    if (room === undefined) return
    room.movesHeldUntil = this.now() + ms
    const clock = room.clock
    if (clock !== null && clock.kind !== 'ready') {
      room.clock = { ...clock, deadline: room.movesHeldUntil + clock.totalMs }
    }
  }

  /**
   * The room's countdown ran out: a card is drawn for the player it ran
   * for, they stop, or their special card goes to them (see
   * `sessionTimeout`); between rounds, the next one starts without the
   * players not ready. `null`: nothing to do (no countdown, or not over yet).
   */
  timeout(roomId: string, deps: SessionDeps): Room | null {
    const room = this.rooms.get(roomId)
    const clock = room?.clock ?? null
    const session = room?.session ?? null
    if (room === undefined || clock === null || session === null) return null
    if (this.now() < clock.deadline) return null

    if (clock.kind === 'ready') {
      this.openNextRound(room, session)
    } else {
      const turn = currentTurn(session.game)
      const memberId =
        turn.kind === 'decide' || turn.kind === 'choose' ? (room.seats[turn.seat] ?? null) : null
      const before = memberId === null ? 0 : (room.timeouts.get(memberId) ?? 0)
      room.session = sessionTimeout({ ...deps, now: this.isoNow }, session, before)
      if (memberId !== null) room.timeouts.set(memberId, before + 1)
    }
    this.syncClock(room, true)
    return room
  }

  /** How long until the room's countdown runs out (ms), `null` when none runs. */
  clockDelay(roomId: string): number | null {
    const clock = this.rooms.get(roomId)?.clock ?? null
    return clock === null ? null : Math.max(0, clock.deadline - this.now())
  }

  /**
   * Play what the server owes the table (a card of the deal or of a Trois
   * à la suite, a card with a single possible player). `null`: nothing to
   * play, the game waits for a player.
   */
  autoStep(roomId: string, deps: SessionDeps): Room | null {
    const room = this.rooms.get(roomId)
    if (room === undefined || room.phase !== 'playing' || room.session === null) return null
    const next = playAutoStep({ ...deps, now: this.isoNow }, room.session)
    if (next === null) return null
    room.session = next
    this.syncClock(room, true)
    return room
  }

  /** Between rounds, a player is ready: the next round starts once everyone connected is. */
  ready(roomId: string, memberId: string): Result<Room> {
    const found = this.requireSeat(roomId, memberId)
    if (!found.ok) return fail(found.error)
    const { room, session } = found.value
    if (session.game.phase !== 'between-rounds') return fail('MOVE_NOT_ALLOWED')
    room.ready.add(memberId)
    room.timeouts.delete(memberId)
    this.startNextRoundIfReady(room)
    this.syncClock(room, true)
    return ok(room)
  }

  /** The host, once the game is over: back to the waiting room, with the same code. */
  replay(roomId: string, actorId: string): Result<Room> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    if (room.hostId !== actorId) return fail('NOT_HOST')
    if (room.phase !== 'playing' || room.session?.game.phase !== 'finished') {
      return fail('MOVE_NOT_ALLOWED')
    }
    room.phase = 'lobby'
    room.session = null
    room.seats = []
    room.ready.clear()
    room.clock = null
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

    const seat = room.seats.indexOf(memberId)
    const session = room.session
    if (session !== null && seat >= 0) {
      if (session.game.phase === 'finished') {
        room.seats[seat] = null
      } else {
        room.session = sessionRemovePlayer({ now: this.isoNow }, session, seat)
        room.seats.splice(seat, 1)
      }
    }
    room.ready.delete(memberId)
    room.timeouts.delete(memberId)

    room.members.splice(index, 1)
    if (room.members.length === 0) {
      this.delete(room)
      return ok({ room: null })
    }
    if (room.hostId === memberId) room.hostId = nextHost(room).id
    this.refreshEmptySince(room)
    this.startNextRoundIfReady(room)
    this.syncClock(room, true)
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
    const before = room.session
    // Between rounds, a player who leaves no longer holds the others up.
    if (!connected) this.startNextRoundIfReady(room)
    // A countdown runs on while a player is away; it stops when nobody is left.
    this.syncClock(room, room.session !== before)
    return room
  }

  /**
   * Housekeeping, called every minute: delete the rooms nobody is
   * connected to anymore, and hand the host role over when the host has
   * been gone too long (in a game, so someone can bring everyone back to
   * the waiting room at the end).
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

  /** The game as its players see it: no deck order. `null` outside a game. */
  toPublicGame(room: Room): PublicGame | null {
    const session = room.session
    if (session === null) return null
    const { deck, discard, ...table } = session.game
    return {
      table,
      deckSize: deck.length,
      discardSize: discard.length,
      lastEvent: session.lastEvent,
      lastDrawnCardId: session.lastDrawnCardId,
      lastRoundScores: session.lastRoundScores,
      lastRoundEnd: session.lastRoundEnd,
      seats: [...room.seats],
      ready: [...room.ready],
      clock: this.publicClock(room),
    }
  }

  // ----- internals -------------------------------------------------

  private readonly isoNow = (): string => new Date(this.now()).toISOString()

  /** The game of the room, and the seat this member holds in it. */
  private requireSeat(
    roomId: string,
    memberId: string,
  ): Result<{ room: Room; session: Session; seat: number }> {
    const room = this.rooms.get(roomId)
    if (room === undefined) return fail('ROOM_NOT_FOUND')
    const session = room.session
    if (room.phase !== 'playing' || session === null) return fail('MOVE_NOT_ALLOWED')
    const seat = room.seats.indexOf(memberId)
    if (seat < 0) return fail('UNKNOWN_MEMBER')
    return ok({ room, session, seat })
  }

  /** The countdown as the phones count it: durations, not dates. */
  private publicClock(room: Room): TurnClock | null {
    const clock = room.clock
    if (clock === null) return null
    return { totalMs: clock.totalMs, leftMs: Math.max(0, clock.deadline - this.now()) }
  }

  /**
   * Set the countdown of whoever the game now waits for. After a change of
   * the game (`gameChanged`), a draw-or-stop or choose countdown starts
   * over: it is a new decision. Otherwise (someone came or went) it runs
   * on. No countdown runs while nobody is connected: it starts over when
   * someone comes back. Between rounds, the first player ready starts the
   * one of the others, and later ones do not restart it.
   */
  private syncClock(room: Room, gameChanged: boolean): void {
    const session = room.session
    if (room.phase !== 'playing' || session === null || room.emptySince !== null) {
      room.clock = null
      return
    }
    const turn = currentTurn(session.game)
    if (turn.kind === 'decide' || turn.kind === 'choose') {
      if (!gameChanged && room.clock?.kind === turn.kind) return
      const totalMs = turn.kind === 'decide' ? this.clocks.decideMs : this.clocks.chooseMs
      const start = Math.max(this.now(), room.movesHeldUntil)
      room.clock = { kind: turn.kind, totalMs, deadline: start + totalMs }
      return
    }
    if (session.game.phase === 'between-rounds' && room.ready.size > 0) {
      if (room.clock?.kind === 'ready') return
      const totalMs = this.clocks.readyMs
      room.clock = { kind: 'ready', totalMs, deadline: this.now() + totalMs }
      return
    }
    room.clock = null
  }

  /**
   * Between rounds, start the next one as soon as every connected player
   * is ready. A disconnected player does not hold the others up.
   */
  private startNextRoundIfReady(room: Room): void {
    const session = room.session
    if (room.phase !== 'playing' || session?.game.phase !== 'between-rounds') return
    const present = room.members.filter((m) => m.connected && room.seats.includes(m.id))
    if (present.length === 0 || present.some((m) => !room.ready.has(m.id))) return
    this.openNextRound(room, session)
  }

  /**
   * Open the next round. A player still away after running out of time
   * twice in a row sits it out (and every round after, until they are back).
   */
  private openNextRound(room: Room, session: Session): void {
    const paused = room.seats.flatMap((id, seat) => {
      const member = room.members.find((m) => m.id === id)
      const gone = member !== undefined && !member.connected
      return gone && (room.timeouts.get(member.id) ?? 0) >= TIMEOUTS_BEFORE_STOP ? [seat] : []
    })
    room.session = sessionStartNextRound({ now: this.isoNow }, session, paused)
    room.ready.clear()
  }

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

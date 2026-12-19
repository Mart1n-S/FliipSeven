import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { currentTurn, type Turn } from '@/application/session/turn'
import type { HistoryEntry } from '@/application/session/journal'
import { MIN_PLAYERS } from '@/domain/rules/game'
import type {
  ClosedReason,
  Credentials,
  GameUpdate,
  JoinResult,
  PublicGame,
  PublicMember,
  PublicRoom,
} from '@/infrastructure/multiplayer/protocol'
import {
  browserMultiplayerStorage,
  type MultiplayerStorage,
} from '@/infrastructure/multiplayer/seatStorage'
import {
  connectToRoomServer,
  type Reply,
  type RequestOf,
  type ResultOf,
  type RoomConnection,
  type RoomConnectionListeners,
  type RoomRequest,
} from '@/infrastructure/multiplayer/socketClient'

/**
 * Why this phone is no longer in a room, when it did not choose to leave:
 * the server closed its seat, or the seat could not be found again
 * (`gone`: the room expired, or the server restarted).
 */
export type ExitReason = ClosedReason | 'gone'

interface RoomStoreDeps {
  connect: (listeners: RoomConnectionListeners) => RoomConnection
  storage: MultiplayerStorage
}

let activeDeps: RoomStoreDeps = {
  connect: (listeners) => connectToRoomServer(listeners),
  storage: browserMultiplayerStorage(),
}

/** Tests swap the server connection and the storage for fakes, before creating the store. */
export function setRoomStoreDeps(deps: Partial<RoomStoreDeps>): void {
  activeDeps = { ...activeDeps, ...deps }
}

const DONE: Reply<null> = { ok: true, data: null }
const NO_TURN: Turn = { kind: 'none' }

/**
 * This phone's view of its multiplayer room.
 *
 * The server owns the room: the store only mirrors what it pushes
 * (`room:state`) and sends requests, each answered with a {@link Reply}.
 * The connection opens on the first request, so solo players never open
 * one. After a network drop, Socket.IO reconnects by itself and the store
 * claims its seat back with the saved token.
 *
 * During a game the server also pushes the table (`game:state`) with only
 * the journal entries this phone lacks; the store adds them to its copy.
 */
export const useRoomStore = defineStore('room', () => {
  const deps = activeDeps
  const room = shallowRef<PublicRoom | null>(null)
  const credentials = shallowRef<Credentials | null>(null)
  const online = ref(false)
  /** The server is being updated: no new room or game until it is back. */
  const draining = ref(false)
  const exitReason = ref<ExitReason | null>(null)
  /** The game being played in the room, as the server shows it. */
  const game = shallowRef<PublicGame | null>(null)
  /** Its journal, rebuilt from the entries the server sends. */
  const history = shallowRef<readonly HistoryEntry[]>([])
  let connection: RoomConnection | null = null
  let resyncing = false

  const me = computed<PublicMember | null>(() => member(credentials.value?.memberId))
  const host = computed<PublicMember | null>(() => member(room.value?.hostId))
  const isHost = computed(() => me.value !== null && me.value.id === room.value?.hostId)
  const enoughPlayers = computed(() => (room.value?.members.length ?? 0) >= MIN_PLAYERS)
  const everyoneConnected = computed(() => room.value?.members.every((m) => m.connected) ?? false)
  const canStart = computed(
    () =>
      isHost.value &&
      room.value?.phase === 'lobby' &&
      enoughPlayers.value &&
      everyoneConnected.value,
  )

  /** This phone's seat in the game (index of `game.table.players`), or -1. */
  const mySeat = computed(() => {
    const id = credentials.value?.memberId
    return id === undefined || game.value === null ? -1 : game.value.seats.indexOf(id)
  })
  const turn = computed<Turn>(() => (game.value === null ? NO_TURN : currentTurn(game.value.table)))
  /** This player must draw or stay. */
  const myTurn = computed(
    () => mySeat.value >= 0 && turn.value.kind === 'decide' && turn.value.seat === mySeat.value,
  )
  /** This player must choose who receives their special card. */
  const myChoice = computed(
    () => mySeat.value >= 0 && turn.value.kind === 'choose' && turn.value.seat === mySeat.value,
  )
  /** Between rounds: this player is ready for the next one. */
  const amReady = computed(() => {
    const id = credentials.value?.memberId
    return id !== undefined && (game.value?.ready.includes(id) ?? false)
  })

  function member(id: string | undefined): PublicMember | null {
    return room.value?.members.find((m) => m.id === id) ?? null
  }

  function showRoom(next: PublicRoom): void {
    room.value = next
    // Back in the waiting room: the game is over for everyone.
    if (next.phase === 'lobby') clearGame()
  }

  function clearGame(): void {
    game.value = null
    history.value = []
  }

  function applyUpdate(update: GameUpdate): void {
    if (update.from === 0) {
      history.value = update.entries
    } else if (update.from === history.value.length) {
      if (update.entries.length > 0) history.value = [...history.value, ...update.entries]
    } else {
      // Entries missed (or arriving while the whole journal is on its way).
      void resync()
      return
    }
    game.value = update.game
  }

  /** Ask the server for the whole game again. */
  async function resync(): Promise<void> {
    if (resyncing || credentials.value === null) return
    resyncing = true
    try {
      const reply = await request('game:sync', {})
      if (reply.ok && credentials.value !== null) {
        history.value = reply.data.entries
        game.value = reply.data.game
      }
    } finally {
      resyncing = false
    }
  }

  const listeners: RoomConnectionListeners = {
    state(next) {
      const seat = credentials.value
      if (seat === null || next.id !== seat.roomId) return
      showRoom(next)
      // Kept current for the home screen's way back (code, game started...).
      deps.storage.saveSeat(seat, next)
    },
    game(update) {
      if (credentials.value === null || resyncing) return
      applyUpdate(update)
    },
    closed(reason) {
      // A seat taken over by another tab is still valid there: keep it saved.
      exit(reason, reason !== 'replaced')
    },
    draining() {
      draining.value = true
    },
    status(status) {
      online.value = status === 'online'
      // Back after a drop: the server dropped this connection from the room.
      if (status === 'online' && room.value !== null) void resume()
    },
  }

  function request<E extends RoomRequest>(
    event: E,
    payload: RequestOf<E>,
  ): Promise<Reply<ResultOf<E>>> {
    connection ??= deps.connect(listeners)
    return connection.request(event, payload)
  }

  /** Take the seat the server just gave. */
  function enter(reply: Reply<JoinResult>): Reply<null> {
    if (!reply.ok) return reply
    credentials.value = reply.data.credentials
    showRoom(reply.data.room)
    exitReason.value = null
    deps.storage.saveSeat(reply.data.credentials, reply.data.room)
    return DONE
  }

  function exit(reason: ExitReason | null, forget = true): void {
    if (forget && credentials.value !== null) deps.storage.forgetSeat(credentials.value)
    room.value = null
    credentials.value = null
    clearGame()
    exitReason.value = reason
    online.value = false
    draining.value = false
    connection?.close()
    connection = null
  }

  async function create(pseudo: string): Promise<Reply<null>> {
    deps.storage.savePseudo(pseudo)
    return enter(await request('room:create', { pseudo }))
  }

  async function join(code: string, pseudo: string): Promise<Reply<null>> {
    deps.storage.savePseudo(pseudo)
    return enter(await request('room:join', { code, pseudo }))
  }

  /** Is there a seat to come back to (in this tab, or saved on the phone)? */
  function hasSeat(): boolean {
    return credentials.value !== null || deps.storage.loadSeat() !== null
  }

  /** Claim the seat back: after a reload, a reopened link or a network drop. */
  async function resume(): Promise<Reply<null>> {
    const seat = credentials.value ?? deps.storage.loadSeat()
    if (seat === null) return { ok: false, error: 'NOT_IN_ROOM' }
    credentials.value = seat
    const reply = await request('room:resume', seat)
    if (!reply.ok && (reply.error === 'ROOM_NOT_FOUND' || reply.error === 'UNKNOWN_MEMBER')) {
      exit('gone')
      return reply
    }
    return enter(reply)
  }

  /** A request about the seat already held. Refused at once while offline. */
  async function seatRequest<E extends RoomRequest>(
    event: E,
    payload: RequestOf<E>,
  ): Promise<Reply<null>> {
    if (credentials.value === null) return { ok: false, error: 'NOT_IN_ROOM' }
    if (!online.value) return { ok: false, error: 'NETWORK' }
    const reply = await request(event, payload)
    return reply.ok ? DONE : reply
  }

  function kick(memberId: string, changeCode: boolean): Promise<Reply<null>> {
    return seatRequest('room:kick', { memberId, changeCode })
  }

  function renewCode(): Promise<Reply<null>> {
    return seatRequest('room:new-code', {})
  }

  function start(): Promise<Reply<null>> {
    return seatRequest('room:start', {})
  }

  function draw(): Promise<Reply<null>> {
    return seatRequest('game:draw', {})
  }

  function stay(): Promise<Reply<null>> {
    return seatRequest('game:stay', {})
  }

  /** Give the special card to the player at seat `target`. */
  function resolve(target: number): Promise<Reply<null>> {
    return seatRequest('game:resolve', { target })
  }

  /** Between rounds: ready for the next one. */
  function ready(): Promise<Reply<null>> {
    return seatRequest('game:ready', {})
  }

  /** The game is over: the host takes everyone back to the waiting room. */
  function replay(): Promise<Reply<null>> {
    return seatRequest('game:replay', {})
  }

  /**
   * Leave the room. Done on this phone even if the server cannot be told.
   * A game keeps its players: the seat stays saved, to come back to it.
   */
  async function leave(): Promise<void> {
    const keepSeat = room.value?.phase === 'playing'
    await seatRequest('room:leave', {})
    exit(null, !keepSeat)
  }

  /**
   * Give the seat up for good: in the waiting room, during a game (the
   * player and their score leave it), or from the home screen, where no
   * connection is open yet. The seat is forgotten once the server agrees,
   * or says it no longer exists; otherwise it stays, to try again or to
   * come back to it.
   */
  async function quit(): Promise<Reply<null>> {
    const seat = credentials.value ?? deps.storage.loadSeat()
    if (seat === null) return DONE
    if (credentials.value !== null && !online.value) return { ok: false, error: 'NETWORK' }
    const reply = await request('room:quit', seat)
    if (!reply.ok && reply.error !== 'ROOM_NOT_FOUND' && reply.error !== 'UNKNOWN_MEMBER') {
      // Opened only for this request (home screen): do not keep it open.
      if (room.value === null) {
        connection?.close()
        connection = null
      }
      return reply
    }
    credentials.value = seat
    exit(null)
    return DONE
  }

  function dismissExit(): void {
    exitReason.value = null
  }

  function rememberedPseudo(): string {
    return deps.storage.loadPseudo()
  }

  return {
    room,
    credentials,
    online,
    draining,
    exitReason,
    game,
    history,
    mySeat,
    turn,
    myTurn,
    myChoice,
    amReady,
    me,
    host,
    isHost,
    enoughPlayers,
    everyoneConnected,
    canStart,
    create,
    join,
    hasSeat,
    resume,
    kick,
    renewCode,
    start,
    draw,
    stay,
    resolve,
    ready,
    replay,
    leave,
    quit,
    dismissExit,
    rememberedPseudo,
  }
})

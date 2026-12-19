// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { io as connect, type Socket } from 'socket.io-client'
import type { HistoryEntry } from '@/application/session/journal'
import { currentTurn, type Turn } from '@/application/session/turn'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import {
  SOCKET_PATH,
  type Ack,
  type ClientToServerEvents,
  type GameUpdate,
  type JoinResult,
  type PublicGame,
  type ServerToClientEvents,
} from '@/infrastructure/multiplayer/protocol'
import { createFlip7Server, type Flip7Server, type ServerDeps } from './app'
import { loadConfig } from './config'

/*
 * A game played through the real server by connected phones: the server
 * deals, checks every move, and keeps every phone's copy of the game and
 * of its journal in step.
 */

type Client = Socket<ServerToClientEvents, ClientToServerEvents>

const zero: RandomProvider = { nextInt: () => 0 }
const INSTANT = { dealMs: 0, forcedDrawMs: 0, resolveMs: 0, highlightMs: 0 }

let server: Flip7Server | null = null
let baseUrl = ''
const clients: Client[] = []

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect()
  await server?.close()
  server = null
})

async function start(pacing = INSTANT, extra: ServerDeps = {}): Promise<Flip7Server> {
  server = createFlip7Server(loadConfig({}), { random: zero, pacing, ...extra })
  baseUrl = `http://localhost:${await server.listen(0)}`
  return server
}

/** A phone, with its own copy of the game rebuilt from the updates it receives. */
interface Phone {
  readonly socket: Client
  game: PublicGame | null
  journal: HistoryEntry[]
  /** Every update received, as sent. */
  readonly updates: GameUpdate[]
  memberId: string
}

async function phone(): Promise<Phone> {
  const socket: Client = connect(baseUrl, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  })
  clients.push(socket)
  const p: Phone = { socket, game: null, journal: [], updates: [], memberId: '' }
  socket.on('game:state', (update) => {
    p.updates.push(update)
    // The journal continues from where this phone is, or starts over.
    expect(update.from === 0 || update.from === p.journal.length).toBe(true)
    p.journal = [...(update.from === 0 ? [] : p.journal), ...update.entries]
    p.game = update.game
  })
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('connect_error', reject)
  })
  return p
}

function call<E extends keyof ClientToServerEvents>(
  p: Phone,
  event: E,
  payload: Parameters<ClientToServerEvents[E]>[0],
): Promise<Parameters<Parameters<ClientToServerEvents[E]>[1]>[0]> {
  return (p.socket.emitWithAck as (e: string, x: unknown) => Promise<never>)(event, payload)
}

function data<T>(ack: Ack<T>): T {
  if (!ack.ok) throw new Error(`expected success, got ${ack.error}`)
  return ack.data
}

/** Wait until this phone's copy of the game passes `test`. */
async function until(p: Phone, test: (game: PublicGame) => boolean): Promise<PublicGame> {
  for (let i = 0; i < 400; i += 1) {
    if (p.game !== null && test(p.game)) return p.game
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('the game never reached the expected state')
}

const turnOf = (game: PublicGame): Turn => currentTurn(game.table)
/** The server has nothing left to play by itself: a player must act, or the round is over. */
const settled = (game: PublicGame) => turnOf(game).kind !== 'auto'

/** Léa (host) and Tom in a started game, the deal over. */
async function gameForTwo(pacing = INSTANT, extra: ServerDeps = {}) {
  await start(pacing, extra)
  const lea = await phone()
  const created: JoinResult = data(await call(lea, 'room:create', { pseudo: 'Léa' }))
  lea.memberId = created.credentials.memberId
  const tom = await phone()
  const joined = data(await call(tom, 'room:join', { code: created.room.code, pseudo: 'Tom' }))
  tom.memberId = joined.credentials.memberId
  data(await call(lea, 'room:start', {}))
  await until(lea, settled)
  await until(tom, (g) => g.table.roundNumber === lea.game!.table.roundNumber && settled(g))
  return { lea, tom, created, joined }
}

/** The phone of the player the game waits for, and the other one. */
function whoPlays(lea: Phone, tom: Phone): [Phone, Phone] {
  const turn = turnOf(lea.game!)
  if (turn.kind !== 'decide' && turn.kind !== 'choose')
    throw new Error(`no player turn: ${turn.kind}`)
  return lea.game!.seats[turn.seat] === lea.memberId ? [lea, tom] : [tom, lea]
}

describe('online game', () => {
  it('deals by itself, then lets only the player whose turn it is play', async () => {
    const { lea, tom } = await gameForTwo()
    expect(lea.journal.filter((e) => e.kind === 'deal').length).toBeGreaterThanOrEqual(2)
    expect(tom.journal).toEqual(lea.journal)

    const [player, other] = whoPlays(lea, tom)
    const turn = turnOf(player.game!)
    if (turn.kind === 'choose') {
      expect(await call(other, 'game:resolve', { target: turn.targets[0]! })).toEqual({
        ok: false,
        error: 'NOT_YOUR_TURN',
      })
      data(await call(player, 'game:resolve', { target: turn.targets[0]! }))
    } else {
      expect(await call(other, 'game:draw', {})).toEqual({ ok: false, error: 'NOT_YOUR_TURN' })
      const before = player.journal.length
      data(await call(player, 'game:stay', {}))
      await until(other, () => other.journal.length > before)
      expect(other.journal.at(-1)).toMatchObject({ kind: 'stay' })
    }
  })

  it('sends each journal entry once, not the whole journal every time', async () => {
    const { lea } = await gameForTwo()
    expect(lea.updates.length).toBeGreaterThan(2)
    expect(lea.updates.slice(1).every((u) => u.from > 0)).toBe(true)
    const sent = lea.updates.reduce((n, u) => n + u.entries.length, 0)
    expect(sent).toBe(lea.journal.length)
  })

  it('never sends the order of the deck to the phones', async () => {
    const { lea } = await gameForTwo()
    for (const update of lea.updates) {
      expect(update.game.table).not.toHaveProperty('deck')
      expect(update.game.table).not.toHaveProperty('discard')
      expect(update.game.deckSize).toBeGreaterThan(0)
    }
  })

  it('plays a whole round, then starts the next once both players are ready', async () => {
    const { lea, tom } = await gameForTwo()

    // Each player stops, or gives a special card to the first possible player.
    while (lea.game!.table.phase === 'in-round') {
      await until(lea, settled)
      if (lea.game!.table.phase !== 'in-round') break
      const [player] = whoPlays(lea, tom)
      const turn = turnOf(player.game!)
      const before = lea.journal.length
      if (turn.kind === 'choose') {
        data(await call(player, 'game:resolve', { target: turn.targets[0]! }))
      } else {
        data(await call(player, 'game:stay', {}))
      }
      await until(lea, () => lea.journal.length > before)
    }
    await until(tom, (g) => g.table.phase === 'between-rounds')
    expect(tom.journal).toEqual(lea.journal)
    expect(lea.game!.lastRoundEnd).not.toBeNull()

    data(await call(lea, 'game:ready', {}))
    await until(tom, (g) => g.ready.includes(lea.memberId))
    expect(tom.game!.table.phase).toBe('between-rounds')
    data(await call(tom, 'game:ready', {}))

    await until(lea, (g) => g.table.roundNumber === 2 && settled(g))
    expect(lea.journal.some((e) => e.kind === 'round-start' && e.roundNumber === 2)).toBe(true)
  })

  it('gives a phone that comes back the whole game, journal included', async () => {
    const { lea, joined } = await gameForTwo()
    const back = await phone()

    data(await call(back, 'room:resume', joined.credentials))
    await until(back, () => back.journal.length === lea.journal.length)

    expect(back.updates[0]?.from).toBe(0)
    expect(back.journal).toEqual(lea.journal)
    expect(data(await call(back, 'game:sync', {})).entries).toEqual(lea.journal)
  })

  it('brings everyone back to the waiting room when the host replays a finished game', async () => {
    const { lea, tom, created } = await gameForTwo()
    expect(await call(lea, 'game:replay', {})).toEqual({ ok: false, error: 'MOVE_NOT_ALLOWED' })
    const room = server!.registry.get(created.room.id)!
    room.session = { ...room.session!, game: { ...room.session!.game, phase: 'finished' } }

    const back = new Promise((resolve) =>
      tom.socket.on('room:state', (r) => r.phase === 'lobby' && resolve(r)),
    )
    expect(await call(tom, 'game:replay', {})).toEqual({ ok: false, error: 'NOT_HOST' })
    data(await call(lea, 'game:replay', {}))

    await back
    expect(await call(tom, 'game:draw', {})).toEqual({ ok: false, error: 'MOVE_NOT_ALLOWED' })
  })

  it('lets nobody play on while a big moment plays on the phones', async () => {
    const { lea, tom } = await gameForTwo({ ...INSTANT, highlightMs: 60_000 })

    // Players draw until one of them is eliminated (the deck is not shuffled).
    for (let draws = 0; !lea.journal.some((e) => e.kind === 'bust'); draws += 1) {
      if (draws === 10) throw new Error('nobody was eliminated')
      const [player] = whoPlays(lea, tom)
      const before = lea.journal.length
      data(await call(player, 'game:draw', {}))
      await until(lea, () => lea.journal.length > before)
    }

    // The next player's countdown only starts once the animation is over.
    const clock = lea.game!.clock!
    expect(clock.leftMs).toBeGreaterThan(clock.totalMs)

    const [next] = whoPlays(lea, tom)
    expect(await call(next, 'game:draw', {})).toEqual({ ok: false, error: 'TOO_EARLY' })
    expect(await call(next, 'game:stay', {})).toEqual({ ok: false, error: 'TOO_EARLY' })
  })

  it('moves on by itself when nobody plays, and starts the next round without the latecomers', async () => {
    const short = { decideMs: 120, chooseMs: 120, readyMs: 120 }
    const { lea, tom } = await gameForTwo(INSTANT, { registry: { clocks: short }, clockGraceMs: 0 })
    // The first state where a player must act carries their countdown.
    expect(lea.updates.find((u) => settled(u.game))?.game.clock?.totalMs).toBe(120)

    // Nobody plays: turns are skipped, then each player stops.
    await until(lea, (g) => g.table.phase === 'between-rounds')
    const outcomes = lea.journal.flatMap((e) => (e.kind === 'timeout' ? [e.outcome] : []))
    expect(outcomes).toContain('skipped')
    expect(outcomes.at(-1)).toBe('stayed')
    expect(lea.game!.clock).toBeNull()
    await until(tom, () => tom.journal.length === lea.journal.length)
    expect(tom.journal).toEqual(lea.journal)

    // Léa is ready, Tom never taps: the round starts anyway.
    data(await call(lea, 'game:ready', {}))
    const readyState = lea.updates.find((u) => u.game.ready.includes(lea.memberId))
    expect(readyState?.game.clock?.totalMs).toBe(120)
    await until(tom, (g) => g.table.roundNumber === 2)
  })

  it('refuses a malformed move', async () => {
    const { lea } = await gameForTwo()
    for (const target of [-1, 18, 1.5, '0']) {
      expect(await call(lea, 'game:resolve', { target } as never)).toEqual({
        ok: false,
        error: 'INVALID_REQUEST',
      })
    }
    const stranger = await phone()
    expect(await call(stranger, 'game:draw', {})).toEqual({ ok: false, error: 'NOT_IN_ROOM' })
  })
})

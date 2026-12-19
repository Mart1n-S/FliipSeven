// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { io as connect, type Socket } from 'socket.io-client'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import {
  SOCKET_PATH,
  type Ack,
  type ClientToServerEvents,
  type JoinResult,
  type PublicRoom,
  type ServerToClientEvents,
} from '@/infrastructure/multiplayer/protocol'
import { connectionCap, createFlip7Server, type Flip7Server, type ServerDeps } from './app'
import { loadConfig } from './config'

type Client = Socket<ServerToClientEvents, ClientToServerEvents>

const zero: RandomProvider = { nextInt: () => 0 }

let server: Flip7Server | null = null
let baseUrl = ''
const clients: Client[] = []

async function start(
  env: Record<string, string> = {},
  deps: ServerDeps = {},
): Promise<Flip7Server> {
  server = createFlip7Server(loadConfig(env), { random: zero, ...deps })
  const port = await server.listen(0)
  baseUrl = `http://localhost:${port}`
  return server
}

/** Connect a phone. Resolves once connected, rejects if the server refuses. */
function phone(origin?: string): Promise<Client> {
  const socket: Client = connect(baseUrl, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: origin === undefined ? {} : { origin },
  })
  clients.push(socket)
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

/** Send a request and wait for its answer. */
function call<E extends keyof ClientToServerEvents>(
  socket: Client,
  event: E,
  payload: Parameters<ClientToServerEvents[E]>[0],
): Promise<Parameters<Parameters<ClientToServerEvents[E]>[1]>[0]> {
  return (socket.emitWithAck as (e: string, p: unknown) => Promise<never>)(event, payload)
}

function data<T>(ack: Ack<T>): T {
  if (!ack.ok) throw new Error(`expected success, got ${ack.error}`)
  return ack.data
}

/** Wait for the next room state matching `predicate`. */
function nextState(socket: Client, predicate: (room: PublicRoom) => boolean): Promise<PublicRoom> {
  return new Promise((resolve) => {
    const listener = (room: PublicRoom) => {
      if (!predicate(room)) return
      socket.off('room:state', listener)
      resolve(room)
    }
    socket.on('room:state', listener)
  })
}

/** A host and a guest in the same waiting room. */
async function tableForTwo() {
  const host = await phone()
  const created = data(await call(host, 'room:create', { pseudo: 'Léa' }))
  const guest = await phone()
  const joined = data(await call(guest, 'room:join', { code: created.room.code, pseudo: 'Tom' }))
  return { host, guest, created, joined }
}

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect()
  await server?.close()
  server = null
})

describe('multiplayer server: health', () => {
  it('answers the liveness and readiness checks with a bare status code', async () => {
    await start()
    const health = await fetch(`${baseUrl}/healthz`)
    const ready = await fetch(`${baseUrl}/readyz`)
    expect([health.status, ready.status]).toEqual([200, 200])
    expect(await health.text()).toBe('')
    expect((await fetch(`${baseUrl}/anything`)).status).toBe(404)
  })
})

describe('multiplayer server: waiting room', () => {
  it('lets a host open a room and a friend join it with the code', async () => {
    await start()
    const host = await phone()
    const created = data(await call(host, 'room:create', { pseudo: 'Léa' }))
    expect(created.room.members.map((m) => m.pseudo)).toEqual(['Léa'])
    expect(created.credentials.token).toHaveLength(22)

    const seen = nextState(host, (room) => room.members.length === 2)
    const guest = await phone()
    const joined = data(await call(guest, 'room:join', { code: created.room.code, pseudo: 'Tom' }))

    expect(joined.room.id).toBe(created.room.id)
    expect((await seen).members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])
  })

  it('excludes an intruder: their phone is told, the code changes, they cannot come back', async () => {
    await start()
    const { host, created } = await tableForTwo()
    const intruder = await phone()
    const sneaked: JoinResult = data(
      await call(intruder, 'room:join', { code: created.room.code, pseudo: 'Intrus' }),
    )

    const closed = new Promise((resolve) => intruder.once('room:closed', resolve))
    const after = nextState(host, (room) => room.members.length === 2)
    data(
      await call(host, 'room:kick', { memberId: sneaked.credentials.memberId, changeCode: true }),
    )

    expect(await closed).toBe('kicked')
    const room = await after
    expect(room.code).not.toBe(created.room.code)

    const again = await phone()
    expect(await call(again, 'room:join', { code: created.room.code, pseudo: 'Intrus' })).toEqual({
      ok: false,
      error: 'ROOM_NOT_FOUND',
    })
    expect(await call(again, 'room:resume', sneaked.credentials)).toEqual({
      ok: false,
      error: 'UNKNOWN_MEMBER',
    })
    const newcomer = data(await call(again, 'room:join', { code: room.code, pseudo: 'Inès' }))
    expect(newcomer.room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom', 'Inès'])
  })

  it('refuses what only the host may do', async () => {
    await start()
    const { guest, created } = await tableForTwo()
    expect(await call(guest, 'room:new-code', {})).toEqual({ ok: false, error: 'NOT_HOST' })
    expect(await call(guest, 'room:start', {})).toEqual({ ok: false, error: 'NOT_HOST' })
    expect(
      await call(guest, 'room:kick', { memberId: created.credentials.memberId, changeCode: false }),
    ).toEqual({ ok: false, error: 'NOT_HOST' })
  })

  it('shows a lost connection, and lets the player take their seat back with the token', async () => {
    await start()
    const { host, guest, joined } = await tableForTwo()

    const gone = nextState(host, (room) => room.members[1]?.connected === false)
    guest.disconnect()
    await gone

    const back = nextState(host, (room) => room.members[1]?.connected === true)
    const phoneAgain = await phone()
    const resumed = data(await call(phoneAgain, 'room:resume', joined.credentials))
    expect(resumed.room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])
    await back
  })

  it('hangs up the old tab when the same seat is opened elsewhere', async () => {
    await start()
    const { guest, joined } = await tableForTwo()
    const closed = new Promise((resolve) => guest.once('room:closed', resolve))

    const otherTab = await phone()
    data(await call(otherTab, 'room:resume', joined.credentials))

    expect(await closed).toBe('replaced')
  })

  it('starts the game for everyone and closes the door behind', async () => {
    await start()
    const { host, guest, created } = await tableForTwo()
    const started = nextState(guest, (room) => room.phase === 'playing')

    data(await call(host, 'room:start', {}))
    expect((await started).members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])

    const late = await phone()
    expect(await call(late, 'room:join', { code: created.room.code, pseudo: 'Inès' })).toEqual({
      ok: false,
      error: 'GAME_STARTED',
    })
  })

  it('lets a player quit a game for good, from another phone that holds no seat', async () => {
    await start()
    const { host, guest, created, joined } = await tableForTwo()
    const third = await phone()
    data(await call(third, 'room:join', { code: created.room.code, pseudo: 'Inès' }))
    data(await call(host, 'room:start', {}))

    const closed = new Promise((resolve) => guest.once('room:closed', resolve))
    const after = nextState(host, (room) => room.members.length === 2)
    const home = await phone()
    // A stranger without the token cannot do it.
    expect(await call(home, 'room:quit', { ...joined.credentials, token: 'x'.repeat(22) })).toEqual(
      { ok: false, error: 'UNKNOWN_MEMBER' },
    )
    data(await call(home, 'room:quit', joined.credentials))

    expect(await closed).toBe('quit')
    expect((await after).members.map((m) => m.pseudo)).toEqual(['Léa', 'Inès'])
    // The seat is gone: no coming back to it.
    expect(await call(home, 'room:resume', joined.credentials)).toEqual({
      ok: false,
      error: 'UNKNOWN_MEMBER',
    })
  })

  it('lets a player quit from the seat they hold, and keeps the connection usable', async () => {
    await start()
    const { host, guest, joined } = await tableForTwo()
    const after = nextState(host, (room) => room.members.length === 1)

    data(await call(guest, 'room:quit', joined.credentials))

    expect((await after).members.map((m) => m.pseudo)).toEqual(['Léa'])
    expect(guest.connected).toBe(true)
    expect(data(await call(guest, 'room:create', { pseudo: 'Tom' })).room.members).toHaveLength(1)
  })
})

describe('multiplayer server: protection', () => {
  it('refuses connections from another site', async () => {
    await start({ PUBLIC_ORIGIN: 'https://flip7.example.org' })
    await expect(phone('https://evil.example')).rejects.toThrow()
    await expect(phone('https://flip7.example.org')).resolves.toBeTruthy()
  })

  it('refuses malformed requests', async () => {
    await start()
    const socket = await phone()
    expect(await call(socket, 'room:create', { pseudo: '' })).toEqual({
      ok: false,
      error: 'INVALID_REQUEST',
    })
    expect(
      await (socket.emitWithAck as (e: string, p: unknown) => Promise<unknown>)('room:join', {
        code: 'ABC234',
        pseudo: 'Tom',
        isHost: true,
      }),
    ).toEqual({ ok: false, error: 'INVALID_REQUEST' })
  })

  it.each([
    // A valid request but for its depth: the standard parser would let it through.
    ['nested too deeply', `21["room:create",{"pseudo":${'['.repeat(50)}${']'.repeat(50)}}]`],
    ['too big', `21["room:create",{"pseudo":"${'a'.repeat(20_000)}"}]`],
    ['broken JSON', '21["room:create",{"pseudo":'],
    ['binary', '51-["room:create",{"_placeholder":true,"num":0}]'],
  ])('hangs up on a phone sending a message %s, and keeps serving the others', async (_, raw) => {
    await start()
    const attacker = await phone()
    const other = await phone()
    const hungUp = new Promise((resolve) => attacker.once('disconnect', () => resolve(true)))

    // Straight onto the wire, past the client's own encoder.
    attacker.io.engine.send(raw)

    expect(await hungUp).toBe(true)
    expect((await call(other, 'room:create', { pseudo: 'Léa' })).ok).toBe(true)
  })

  it('limits how many rooms one address may open', async () => {
    await start({}, { limits: { createsPerWindow: 2 } })
    for (const pseudo of ['A', 'B']) {
      const socket = await phone()
      data(await call(socket, 'room:create', { pseudo }))
    }
    const third = await phone()
    expect(await call(third, 'room:create', { pseudo: 'C' })).toEqual({
      ok: false,
      error: 'RATE_LIMITED',
    })
  })
})

describe('multiplayer server: memory', () => {
  it('takes every seat twice: its old connection not timed out yet, and the new one', () => {
    expect(connectionCap(50, 18)).toBe(1800)
    expect(connectionCap(1, 2)).toBe(4)
  })

  it('turns phones away once that many are connected, whatever their address', async () => {
    await start({ MAX_ROOMS: '1', MAX_PLAYERS_PER_ROOM: '2' })
    for (let i = 0; i < 4; i++) await phone()
    await expect(phone()).rejects.toThrow('TOO_MANY_ROOMS')
  })
})

describe('multiplayer server: update without cutting games', () => {
  it('stops taking new players at once, lets the game go on, then stops', async () => {
    await start({ DRAIN_TIMEOUT_MS: '400' }, { drainPollMs: 20 })
    const { host } = await tableForTwo()
    data(await call(host, 'room:start', {}))

    const warned = new Promise((resolve) => host.once('server:draining', () => resolve(true)))
    const drained = server!.drain()

    expect(await warned).toBe(true)
    expect((await fetch(`${baseUrl}/readyz`)).status).toBe(503)
    expect((await fetch(`${baseUrl}/healthz`)).status).toBe(200)
    expect(host.connected).toBe(true)
    const newcomer = await phone()
    expect(await call(newcomer, 'room:create', { pseudo: 'Max' })).toEqual({
      ok: false,
      error: 'SERVER_DRAINING',
    })

    await drained
    server = null
  })
})

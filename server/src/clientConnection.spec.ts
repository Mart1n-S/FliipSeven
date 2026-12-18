// @vitest-environment node
// The phones' connection module (`src/infrastructure/multiplayer/socketClient`)
// against the real server.
import { afterEach, describe, expect, it } from 'vitest'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type { ClosedReason, PublicRoom } from '@/infrastructure/multiplayer/protocol'
import {
  connectToRoomServer,
  type RoomConnection,
  type RoomConnectionListeners,
} from '@/infrastructure/multiplayer/socketClient'
import { createFlip7Server, type Flip7Server, type ServerDeps } from './app'
import { loadConfig } from './config'

const zero: RandomProvider = { nextInt: () => 0 }

let server: Flip7Server | null = null
const connections: RoomConnection[] = []

async function start(deps: ServerDeps = {}): Promise<string> {
  server = createFlip7Server(loadConfig({}), { random: zero, ...deps })
  const port = await server.listen(0)
  return `http://localhost:${port}`
}

/** A phone: its connection, and everything the server pushed to it. */
function phone(url: string) {
  const seen = {
    states: [] as PublicRoom[],
    closed: [] as ClosedReason[],
    status: [] as string[],
    draining: 0,
  }
  const listeners: RoomConnectionListeners = {
    state: (room) => seen.states.push(room),
    closed: (reason) => seen.closed.push(reason),
    draining: () => (seen.draining += 1),
    status: (status) => seen.status.push(status),
  }
  const connection = connectToRoomServer(listeners, {
    url,
    connectTimeoutMs: 1_000,
    requestTimeoutMs: 1_000,
  })
  connections.push(connection)
  return { connection, seen }
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10))
  expect(check()).toBe(true)
}

afterEach(async () => {
  for (const connection of connections.splice(0)) connection.close()
  await server?.close()
  server = null
})

describe('phone connection', () => {
  it('connects on the first request and hears what the server pushes', async () => {
    const url = await start()
    const lea = phone(url)
    const tom = phone(url)

    const created = await lea.connection.request('room:create', { pseudo: 'Léa' })
    if (!created.ok) throw new Error(created.error)
    expect(lea.seen.status).toEqual(['online'])

    const joined = await tom.connection.request('room:join', {
      code: created.data.room.code,
      pseudo: 'Tom',
    })
    if (!joined.ok) throw new Error(joined.error)
    await until(() => lea.seen.states.some((room) => room.members.length === 2))

    const kicked = await lea.connection.request('room:kick', {
      memberId: joined.data.credentials.memberId,
      changeCode: false,
    })
    expect(kicked).toEqual({ ok: true, data: null })
    await until(() => tom.seen.closed.length === 1)
    expect(tom.seen.closed).toEqual(['kicked'])
  })

  it("hands the server's refusals over as they are", async () => {
    const url = await start()
    const tom = phone(url)
    expect(await tom.connection.request('room:join', { code: 'ZZZ999', pseudo: 'Tom' })).toEqual({
      ok: false,
      error: 'ROOM_NOT_FOUND',
    })
  })

  it('answers NETWORK when there is no server to reach', async () => {
    const url = await start()
    await server?.close()
    server = null
    const lost = phone(url)

    expect(await lost.connection.request('room:create', { pseudo: 'Léa' })).toEqual({
      ok: false,
      error: 'NETWORK',
    })
  })

  it('answers RATE_LIMITED when the server turns the connection away', async () => {
    const url = await start({ limits: { connectionsPerAddress: 0 } })
    const turnedAway = phone(url)

    expect(await turnedAway.connection.request('room:create', { pseudo: 'Léa' })).toEqual({
      ok: false,
      error: 'RATE_LIMITED',
    })
  })

  it('hears that the server is about to restart', async () => {
    const url = await start({ drainPollMs: 10 })
    const lea = phone(url)
    await lea.connection.request('room:create', { pseudo: 'Léa' })

    void server?.drain()
    await until(() => lea.seen.draining === 1)
  })
})

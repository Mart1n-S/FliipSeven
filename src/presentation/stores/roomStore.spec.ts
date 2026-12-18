import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { browserMultiplayerStorage } from '@/infrastructure/multiplayer/seatStorage'
import { useRoomStore, setRoomStoreDeps } from '@/presentation/stores/roomStore'
import { fakeServer, LEA, roomWith, seatOf, TOM } from '@/presentation/stores/roomStore.fakes'

let server: ReturnType<typeof fakeServer>
const storage = browserMultiplayerStorage()

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  server = fakeServer()
  setRoomStoreDeps({ connect: (listeners) => server.connect(listeners), storage })
  setActivePinia(createPinia())
})

describe('room store: entering a room', () => {
  it('connects only when the player creates a room, then takes the seat', async () => {
    const store = useRoomStore()
    expect(server.listeners).toBeNull()

    const reply = await store.create('Léa')

    expect(reply).toEqual({ ok: true, data: null })
    expect(server.sent).toEqual([{ event: 'room:create', payload: { pseudo: 'Léa' } }])
    expect(store.room?.code).toBe('ABC234')
    expect(store.isHost).toBe(true)
    expect(store.online).toBe(true)
    expect(storage.loadSeat()).toEqual(seatOf(LEA.id))
    expect(storage.loadPseudo()).toBe('Léa')
  })

  it("passes the server's refusal on and stays out", async () => {
    server.answer = () => ({ ok: false, error: 'ROOM_NOT_FOUND' })
    const store = useRoomStore()

    const reply = await store.join('ZZZ999', 'Tom')

    expect(reply).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
    expect(store.room).toBeNull()
    expect(storage.loadSeat()).toBeNull()
  })

  it('mirrors the room the server pushes, and only that room', async () => {
    const store = useRoomStore()
    await store.create('Léa')

    server.push.state(roomWith([LEA, TOM]))
    server.push.state(roomWith([TOM], { id: 'room-2' }))

    expect(store.room?.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])
  })

  it('keeps the saved room current, for the way back from the home screen', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    expect(storage.loadSavedRoom()).toEqual({ code: 'ABC234', phase: 'lobby' })

    server.push.state(roomWith([LEA, TOM], { code: 'XYZ789', phase: 'playing' }))

    expect(storage.loadSavedRoom()).toEqual({ code: 'XYZ789', phase: 'playing' })
  })

  it('lets the host start only with two connected players or more', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    expect(store.canStart).toBe(false)

    server.push.state(roomWith([LEA, TOM]))
    expect(store.canStart).toBe(true)

    server.push.state(roomWith([LEA, { ...TOM, connected: false }]))
    expect(store.canStart).toBe(false)
    expect(store.everyoneConnected).toBe(false)
  })

  it('does not let a guest start', async () => {
    const store = useRoomStore()
    await store.join('ABC234', 'Tom')
    expect(store.me?.pseudo).toBe('Tom')
    expect(store.host?.pseudo).toBe('Léa')
    expect(store.isHost).toBe(false)
    expect(store.canStart).toBe(false)
  })
})

describe('room store: coming back', () => {
  it('claims its seat back once the connection returns', async () => {
    const store = useRoomStore()
    await store.create('Léa')

    server.push.status('offline')
    expect(store.online).toBe(false)
    // Refused at once while offline, rather than sent once the seat is lost.
    expect(await store.start()).toEqual({ ok: false, error: 'NETWORK' })

    server.push.status('online')
    await Promise.resolve()

    expect(server.events()).toEqual(['room:create', 'room:resume'])
    expect(server.sent[1]?.payload).toEqual(seatOf(LEA.id))
  })

  it('finds its seat again after a reload', async () => {
    storage.saveSeat(seatOf(LEA.id))
    const store = useRoomStore()
    expect(store.hasSeat()).toBe(true)

    const reply = await store.resume()

    expect(reply.ok).toBe(true)
    expect(server.sent).toEqual([{ event: 'room:resume', payload: seatOf(LEA.id) }])
    expect(store.room?.members).toHaveLength(2)
  })

  it('forgets a seat that no longer exists', async () => {
    storage.saveSeat(seatOf(LEA.id))
    server.answer = () => ({ ok: false, error: 'ROOM_NOT_FOUND' })
    const store = useRoomStore()

    await store.resume()

    expect(store.exitReason).toBe('gone')
    expect(store.hasSeat()).toBe(false)
    expect(server.closed).toBe(1)
  })

  it('keeps the seat it could not reach, to try again', async () => {
    storage.saveSeat(seatOf(LEA.id))
    server.answer = () => ({ ok: false, error: 'NETWORK' })
    const store = useRoomStore()

    expect(await store.resume()).toEqual({ ok: false, error: 'NETWORK' })
    expect(store.hasSeat()).toBe(true)
    expect(store.exitReason).toBeNull()
  })
})

describe('room store: leaving', () => {
  it('drops the seat when the host excludes this player', async () => {
    const store = useRoomStore()
    await store.join('ABC234', 'Tom')

    server.push.closed('kicked')

    expect(store.room).toBeNull()
    expect(store.exitReason).toBe('kicked')
    expect(storage.loadSeat()).toBeNull()
    expect(server.closed).toBe(1)
  })

  it('keeps the seat saved when another tab takes it over', async () => {
    const store = useRoomStore()
    await store.create('Léa')

    server.push.closed('replaced')

    expect(store.room).toBeNull()
    expect(store.exitReason).toBe('replaced')
    expect(storage.loadSeat()).toEqual(seatOf(LEA.id))
  })

  it('leaves the waiting room on request and forgets the seat', async () => {
    const store = useRoomStore()
    await store.create('Léa')

    await store.leave()

    expect(server.events()).toEqual(['room:create', 'room:leave'])
    expect(store.room).toBeNull()
    expect(store.exitReason).toBeNull()
    expect(storage.loadSeat()).toBeNull()
    expect(server.closed).toBe(1)
  })

  it('keeps the seat when leaving a game in progress, to come back to it', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.state(roomWith([LEA, TOM], { phase: 'playing' }))

    await store.leave()

    expect(store.room).toBeNull()
    expect(storage.loadSeat()).toEqual(seatOf(LEA.id))
  })

  it('gives a game up for good from the room, and forgets the seat', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.state(roomWith([LEA, TOM], { phase: 'playing' }))

    expect(await store.quit()).toEqual({ ok: true, data: null })

    expect(server.sent.at(-1)).toEqual({ event: 'room:quit', payload: seatOf(LEA.id) })
    expect(store.room).toBeNull()
    expect(store.exitReason).toBeNull()
    expect(storage.loadSeat()).toBeNull()
    expect(server.closed).toBe(1)
  })

  it('gives the saved seat up from the home screen, connecting only for that', async () => {
    storage.saveSeat(seatOf(TOM.id), { code: 'ABC234', phase: 'playing' })
    const store = useRoomStore()

    expect(await store.quit()).toEqual({ ok: true, data: null })

    expect(server.sent).toEqual([{ event: 'room:quit', payload: seatOf(TOM.id) }])
    expect(storage.loadSavedRoom()).toBeNull()
    expect(server.closed).toBe(1)
  })

  it('forgets a seat the server no longer knows when giving it up', async () => {
    storage.saveSeat(seatOf(TOM.id))
    server.answer = () => ({ ok: false, error: 'ROOM_NOT_FOUND' })

    expect(await useRoomStore().quit()).toEqual({ ok: true, data: null })
    expect(storage.loadSeat()).toBeNull()
  })

  it('keeps the seat it could not give up, and does not stay connected for nothing', async () => {
    storage.saveSeat(seatOf(TOM.id))
    server.answer = () => ({ ok: false, error: 'NETWORK' })

    expect(await useRoomStore().quit()).toEqual({ ok: false, error: 'NETWORK' })
    expect(storage.loadSeat()).toEqual(seatOf(TOM.id))
    expect(server.closed).toBe(1)
  })

  it('does not try to give the seat up while the connection is lost', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.status('offline')

    expect(await store.quit()).toEqual({ ok: false, error: 'NETWORK' })
    expect(server.events()).toEqual(['room:create'])
    expect(store.room).not.toBeNull()
  })

  it('drops the seat given up from another tab', async () => {
    const store = useRoomStore()
    await store.create('Léa')

    server.push.closed('quit')

    expect(store.exitReason).toBe('quit')
    expect(storage.loadSeat()).toBeNull()
  })

  it('has nothing to give up without a seat', async () => {
    expect(await useRoomStore().quit()).toEqual({ ok: true, data: null })
    expect(server.sent).toEqual([])
  })

  it('sends the host actions about the seat it holds', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.state(roomWith([LEA, TOM]))

    await store.kick(TOM.id, true)
    await store.renewCode()
    await store.start()

    expect(server.sent.slice(1)).toEqual([
      { event: 'room:kick', payload: { memberId: TOM.id, changeCode: true } },
      { event: 'room:new-code', payload: {} },
      { event: 'room:start', payload: {} },
    ])
  })

  it('notes that the server is about to restart', async () => {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.draining()
    expect(store.draining).toBe(true)
  })
})

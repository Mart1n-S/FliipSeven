// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import type { Card } from '@/domain/entities/Card'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type { IdSource } from './ids'
import { RoomRegistry, type Member, type Room } from './RoomRegistry'

/** Predictable ids: codes AAAAA2, AAAAA3..., tokens token-1, token-2... */
function sequentialIds(): IdSource {
  let n = 0
  const next = () => (n += 1)
  return {
    roomCode: () => `AAAAA${'23456789'[next() % 8]}`,
    roomId: () => `room-${next()}`,
    memberId: () => `member-${next()}`,
    token: () => `token-${next()}`,
  }
}

const zero: RandomProvider = { nextInt: () => 0 }

let clock = 0
let registry: RoomRegistry

function make(options: Partial<ConstructorParameters<typeof RoomRegistry>[0]> = {}) {
  return new RoomRegistry({
    maxRooms: 3,
    maxPlayersPerRoom: 4,
    now: () => clock,
    ids: sequentialIds(),
    emptyRoomTtlMs: 10_000,
    hostGraceMs: 1_000,
    ...options,
  })
}

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`expected success, got ${result.error}`)
  return result.value
}

/** A room with a host and the given guests. */
function roomWith(...guests: string[]): { room: Room; host: Member; members: Member[] } {
  const { room, member: host } = value(registry.create('Léa'))
  const members = guests.map((pseudo) => value(registry.join(room.code, pseudo)).member)
  return { room, host, members }
}

beforeEach(() => {
  clock = 0
  registry = make()
})

describe('RoomRegistry: creating and joining', () => {
  it('opens a room whose creator is the host, with a code to share', () => {
    const { room, member } = value(registry.create('  Léa  '))

    expect(room.hostId).toBe(member.id)
    expect(room.code).toMatch(/^[A-Z2-9]{6}$/)
    expect(room.phase).toBe('lobby')
    expect(member.pseudo).toBe('Léa')
    expect(registry.toPublic(room).members).toEqual([
      { id: member.id, pseudo: 'Léa', connected: true },
    ])
  })

  it('never shows a token in what the members see', () => {
    const { room } = roomWith('Tom')
    expect(JSON.stringify(registry.toPublic(room))).not.toMatch(/token/)
  })

  it('lets players join with the code, typed in any case and with spaces', () => {
    const { room } = roomWith()
    const typed = `${room.code.slice(0, 3).toLowerCase()} ${room.code.slice(3)}`

    const { member } = value(registry.join(typed, 'Tom'))

    expect(room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])
    expect(member.connected).toBe(true)
  })

  it('refuses a wrong code, a full room, an empty or duplicate pseudo', () => {
    const { room } = roomWith('Tom', 'Inès', 'Noé')

    expect(registry.join('ZZZZZZ', 'Max')).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
    expect(registry.join('not a code', 'Max')).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
    expect(registry.join(room.code, 'Max')).toEqual({ ok: false, error: 'ROOM_FULL' })

    room.members.pop()
    expect(registry.join(room.code, '   ')).toEqual({ ok: false, error: 'PSEUDO_INVALID' })
    expect(registry.join(room.code, 'x'.repeat(21))).toEqual({ ok: false, error: 'PSEUDO_INVALID' })
    expect(registry.join(room.code, 'TOM')).toEqual({ ok: false, error: 'PSEUDO_TAKEN' })
  })

  it('caps the number of rooms on the server', () => {
    roomWith()
    roomWith()
    roomWith()
    expect(registry.create('Max')).toEqual({ ok: false, error: 'TOO_MANY_ROOMS' })
  })
})

describe('RoomRegistry: coming back', () => {
  it('recognises a player by their token, and only by it', () => {
    const { room, members } = roomWith('Tom')
    const tom = members[0]!

    expect(value(registry.authenticate(room.id, tom.id, tom.token)).member).toBe(tom)
    expect(registry.authenticate(room.id, tom.id, 'token-guess')).toEqual({
      ok: false,
      error: 'UNKNOWN_MEMBER',
    })
    expect(registry.authenticate('room-x', tom.id, tom.token)).toEqual({
      ok: false,
      error: 'ROOM_NOT_FOUND',
    })
  })
})

describe('RoomRegistry: kicking and changing the code', () => {
  it('lets the host exclude a player, whose token then stops working', () => {
    const { room, host, members } = roomWith('Tom', 'Intrus')
    const intruder = members[1]!

    const { kicked } = value(registry.kick(room.id, host.id, intruder.id, false))

    expect(kicked).toBe(intruder)
    expect(room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom'])
    expect(registry.authenticate(room.id, intruder.id, intruder.token).ok).toBe(false)
  })

  it('changes the code when asked: the old one stops working, the players stay', () => {
    const { room, host, members } = roomWith('Tom', 'Intrus')
    const oldCode = room.code

    value(registry.kick(room.id, host.id, members[1]!.id, true))

    expect(room.code).not.toBe(oldCode)
    expect(registry.join(oldCode, 'Intrus 2')).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
    expect(value(registry.join(room.code, 'Inès')).room).toBe(room)
    expect(room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Tom', 'Inès'])
  })

  it('only lets the host kick or change the code, and not kick themselves', () => {
    const { room, host, members } = roomWith('Tom', 'Inès')
    const tom = members[0]!

    expect(registry.kick(room.id, tom.id, members[1]!.id, false)).toEqual({
      ok: false,
      error: 'NOT_HOST',
    })
    expect(registry.renewCode(room.id, tom.id)).toEqual({ ok: false, error: 'NOT_HOST' })
    expect(registry.kick(room.id, host.id, host.id, false)).toEqual({
      ok: false,
      error: 'INVALID_REQUEST',
    })
  })
})

describe('RoomRegistry: starting', () => {
  it('lets the host start with everyone seated in join order', () => {
    const { room, host } = roomWith('Tom', 'Inès')

    value(registry.start(room.id, host.id, { random: zero }))

    expect(room.phase).toBe('playing')
    expect(room.session?.game.players.map((p) => p.pseudo)).toEqual(['Léa', 'Tom', 'Inès'])
    expect(room.session?.game.phase).toBe('in-round')
  })

  it('closes the room to newcomers once the game has started', () => {
    const { room, host } = roomWith('Tom')
    value(registry.start(room.id, host.id, { random: zero }))

    expect(registry.join(room.code, 'Inès')).toEqual({ ok: false, error: 'GAME_STARTED' })
  })

  it('refuses to start alone, with someone disconnected, or when not the host', () => {
    const solo = roomWith()
    expect(registry.start(solo.room.id, solo.host.id, { random: zero })).toEqual({
      ok: false,
      error: 'NOT_ENOUGH_PLAYERS',
    })

    const { room, host, members } = roomWith('Tom')
    expect(registry.start(room.id, members[0]!.id, { random: zero })).toEqual({
      ok: false,
      error: 'NOT_HOST',
    })
    registry.setConnected(room.id, members[0]!.id, false)
    expect(registry.start(room.id, host.id, { random: zero })).toEqual({
      ok: false,
      error: 'PLAYER_DISCONNECTED',
    })
  })
})

describe('RoomRegistry: playing', () => {
  /** A started game, the deal played by the server. */
  function startedGame(...guests: string[]) {
    const table = roomWith(...guests)
    value(registry.start(table.room.id, table.host.id, { random: zero }))
    while (registry.autoStep(table.room.id, { random: zero }) !== null) {
      // the server deals
    }
    return table
  }

  /** The member whose turn it is, from the seat the game names. */
  function activeMember(room: Room): string {
    return room.seats[room.session!.game.round!.activePlayerIndex]!
  }

  /** End the round: everyone still in it stops. */
  function finishRound(room: Room): void {
    while (room.session!.game.phase === 'in-round') {
      if (registry.autoStep(room.id, { random: zero }) !== null) continue
      value(registry.play(room.id, activeMember(room), { kind: 'stay' }, { random: zero }))
    }
  }

  it('seats the players in join order and shows the game without the deck', () => {
    const { room, host, members } = startedGame('Tom')
    expect(room.seats).toEqual([host.id, members[0]!.id])

    const game = registry.toPublicGame(room)!
    expect(game.table.players.map((p) => p.pseudo)).toEqual(['Léa', 'Tom'])
    expect(game.deckSize).toBe(room.session!.game.deck.length)
    expect(game.table).not.toHaveProperty('deck')
    expect(game.table).not.toHaveProperty('discard')
    expect(JSON.stringify(game)).not.toContain(JSON.stringify(room.session!.game.deck[0]))
  })

  it('only lets the player whose turn it is play', () => {
    const { room } = startedGame('Tom')
    const active = activeMember(room)
    const other = room.seats.find((id) => id !== active)!

    expect(registry.play(room.id, other, { kind: 'stay' }, { random: zero })).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    })
    value(registry.play(room.id, active, { kind: 'stay' }, { random: zero }))
    expect(registry.play(room.id, 'member-404', { kind: 'stay' }, { random: zero })).toEqual({
      ok: false,
      error: 'UNKNOWN_MEMBER',
    })
  })

  it('holds every move while the animation of a big moment plays', () => {
    const { room } = startedGame('Tom')
    const active = activeMember(room)

    registry.holdMoves(room.id, 4000)
    clock += 3999
    expect(registry.play(room.id, active, { kind: 'stay' }, { random: zero })).toEqual({
      ok: false,
      error: 'TOO_EARLY',
    })
    clock += 1
    value(registry.play(room.id, active, { kind: 'stay' }, { random: zero }))
  })

  it('starts the next round once every connected player is ready', () => {
    const { room, host, members } = startedGame('Tom', 'Inès')
    finishRound(room)
    expect(room.session!.game.phase).toBe('between-rounds')

    value(registry.ready(room.id, host.id))
    value(registry.ready(room.id, members[0]!.id))
    expect(registry.toPublicGame(room)!.ready).toEqual([host.id, members[0]!.id])
    expect(room.session!.game.phase).toBe('between-rounds')

    // Inès is gone: she no longer holds the others up.
    registry.setConnected(room.id, members[1]!.id, false)
    expect(room.session!.game.phase).toBe('in-round')
    expect(room.session!.game.roundNumber).toBe(2)
    expect(registry.toPublicGame(room)!.ready).toEqual([])
  })

  it('refuses "ready" during a round', () => {
    const { room, host } = startedGame('Tom')
    expect(registry.ready(room.id, host.id)).toEqual({ ok: false, error: 'MOVE_NOT_ALLOWED' })
  })

  it('starts the next round when the last player not ready quits', () => {
    const { room, host, members } = startedGame('Tom', 'Inès')
    finishRound(room)
    value(registry.ready(room.id, host.id))
    value(registry.ready(room.id, members[0]!.id))

    value(registry.quit(room.id, members[1]!.id))

    expect(room.session!.game.phase).toBe('in-round')
    expect(room.seats).toEqual([host.id, members[0]!.id])
  })

  it('brings everyone back to the waiting room once the game is over, on the host only', () => {
    const { room, host, members } = startedGame('Tom')
    expect(registry.replay(room.id, host.id)).toEqual({ ok: false, error: 'MOVE_NOT_ALLOWED' })
    room.session = { ...room.session!, game: { ...room.session!.game, phase: 'finished' } }

    expect(registry.replay(room.id, members[0]!.id)).toEqual({ ok: false, error: 'NOT_HOST' })
    value(registry.replay(room.id, host.id))

    expect(room.phase).toBe('lobby')
    expect(room.session).toBeNull()
    expect(registry.toPublicGame(room)).toBeNull()
    // The same code opens the room again.
    expect(value(registry.join(room.code, 'Inès')).room).toBe(room)
  })

  it('keeps the seat of a player who quits a finished game, without their membership', () => {
    const { room, members } = startedGame('Tom')
    room.session = { ...room.session!, game: { ...room.session!.game, phase: 'finished' } }
    value(registry.quit(room.id, members[0]!.id))
    expect(registry.toPublicGame(room)!.seats).toEqual([room.hostId, null])
  })
})

describe('RoomRegistry: leaving and housekeeping', () => {
  it('passes the host role on when the host leaves the waiting room', () => {
    const { room, host, members } = roomWith('Tom', 'Inès')

    value(registry.leave(room.id, host.id))

    expect(room.hostId).toBe(members[0]!.id)
    expect(room.members.map((m) => m.pseudo)).toEqual(['Tom', 'Inès'])
  })

  it('closes the room when the last player leaves', () => {
    const { room, host } = roomWith()
    expect(value(registry.leave(room.id, host.id)).room).toBeNull()
    expect(registry.get(room.id)).toBeUndefined()
    expect(registry.join(room.code, 'Tom')).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
  })

  it('keeps the seat of a player who leaves during a game', () => {
    const { room, host, members } = roomWith('Tom')
    value(registry.start(room.id, host.id, { random: zero }))

    value(registry.leave(room.id, members[0]!.id))

    expect(room.members).toHaveLength(2)
    expect(room.members[1]!.connected).toBe(false)
  })

  it('frees the seat of a player who quits the waiting room', () => {
    const { room, host, members } = roomWith('Tom', 'Inès')

    expect(value(registry.quit(room.id, host.id)).room).toBe(room)

    expect(room.members.map((m) => m.pseudo)).toEqual(['Tom', 'Inès'])
    expect(room.hostId).toBe(members[0]!.id)
    expect(value(registry.join(room.code, 'Léa')).member.pseudo).toBe('Léa')
  })

  it('takes a player who quits a game out of it, with their score', () => {
    const { room, host, members } = roomWith('Tom', 'Inès')
    value(registry.start(room.id, host.id, { random: zero }))
    clock = Date.UTC(2026, 11, 19, 10)

    value(registry.quit(room.id, members[0]!.id))

    expect(room.members.map((m) => m.pseudo)).toEqual(['Léa', 'Inès'])
    // The game's seats stay in line with the members.
    expect(room.session?.game.players.map((p) => p.pseudo)).toEqual(['Léa', 'Inès'])
    expect(room.session?.game.phase).toBe('in-round')
    expect(room.session?.history.at(-1)).toEqual({
      kind: 'player-left',
      playerPseudo: 'Tom',
      timestamp: '2026-12-19T10:00:00.000Z',
    })
    // Their token died with their seat.
    expect(registry.authenticate(room.id, members[0]!.id, members[0]!.token)).toEqual({
      ok: false,
      error: 'UNKNOWN_MEMBER',
    })
  })

  it('ends the game when a single player is left, and closes the room after the last one', () => {
    const { room, host, members } = roomWith('Tom')
    value(registry.start(room.id, host.id, { random: zero }))

    value(registry.quit(room.id, host.id))
    expect(room.session?.game.phase).toBe('finished')
    expect(room.hostId).toBe(members[0]!.id)
    expect(registry.activeGamesCount).toBe(0)

    // Once the game is over, the results keep everyone's name.
    expect(value(registry.quit(room.id, members[0]!.id)).room).toBeNull()
    expect(registry.get(room.id)).toBeUndefined()
  })

  it('keeps the results of a finished game when a player quits it', () => {
    const { room, host, members } = roomWith('Tom', 'Inès')
    value(registry.start(room.id, host.id, { random: zero }))
    room.session = { ...room.session!, game: { ...room.session!.game, phase: 'finished' } }

    value(registry.quit(room.id, members[0]!.id))

    expect(room.members).toHaveLength(2)
    expect(room.session.game.players).toHaveLength(3)
  })

  it('refuses to quit a room or a seat that does not exist', () => {
    const { room } = roomWith('Tom')
    expect(registry.quit('room-404', 'member-1')).toEqual({ ok: false, error: 'ROOM_NOT_FOUND' })
    expect(registry.quit(room.id, 'member-404')).toEqual({ ok: false, error: 'UNKNOWN_MEMBER' })
  })

  it('hands the host role over when the host stays away too long', () => {
    const { room, host, members } = roomWith('Tom')
    registry.setConnected(room.id, host.id, false)

    clock = 999
    expect(registry.sweep().hostChanged).toEqual([])
    clock = 1_000
    expect(registry.sweep().hostChanged).toEqual([room])
    expect(room.hostId).toBe(members[0]!.id)
  })

  it('deletes a room once nobody has been connected for a while', () => {
    const { room, host, members } = roomWith('Tom')
    registry.setConnected(room.id, host.id, false)
    registry.setConnected(room.id, members[0]!.id, false)

    clock = 9_999
    expect(registry.sweep().deleted).toEqual([])
    registry.setConnected(room.id, members[0]!.id, true)
    registry.setConnected(room.id, members[0]!.id, false)
    clock = 19_998
    expect(registry.sweep().deleted).toEqual([])
    clock = 19_999
    expect(registry.sweep().deleted).toEqual([room])
    expect(registry.size).toBe(0)
  })

  it('counts only the games worth waiting for before shutting down', () => {
    const { room, host, members } = roomWith('Tom')
    roomWith('Noé')
    expect(registry.activeGamesCount).toBe(0)

    value(registry.start(room.id, host.id, { random: zero }))
    expect(registry.activeGamesCount).toBe(1)

    registry.setConnected(room.id, host.id, false)
    registry.setConnected(room.id, members[0]!.id, false)
    expect(registry.activeGamesCount).toBe(0)
  })
})

describe('RoomRegistry: countdowns', () => {
  const deps = { random: zero }

  function startedGame(...guests: string[]) {
    const table = roomWith(...guests)
    value(registry.start(table.room.id, table.host.id, deps))
    while (registry.autoStep(table.room.id, deps) !== null) {
      // the server deals
    }
    return table
  }

  const activeSeat = (room: Room) => room.session!.game.round!.activePlayerIndex

  /** Bring the first card of the deck that `pick` accepts to its top. */
  function onTop(room: Room, pick: (card: Card) => boolean): Card {
    const game = room.session!.game
    const at = game.deck.findIndex(pick)
    const card = game.deck[at]!
    const deck = [card, ...game.deck.filter((_, i) => i !== at)]
    room.session = { ...room.session!, game: { ...game, deck } }
    return card
  }

  /** A number the player at `seat` does not have yet: no doublon, no news. */
  const freshNumber = (room: Room, seat: number) => (card: Card) =>
    card.kind === 'number' &&
    !room.session!.game.round!.playerStates[seat]!.numberCards.some((c) => c.value === card.value)

  /** Everyone stops until the round is over. */
  function finishRound(room: Room): void {
    while (room.session!.game.phase === 'in-round') {
      if (registry.autoStep(room.id, deps) !== null) continue
      const active = room.seats[activeSeat(room)]!
      value(registry.play(room.id, active, { kind: 'stay' }, deps))
    }
  }

  it('gives 30 s to draw or stop, then draws a card for whoever let it run out', () => {
    const { room } = startedGame('Tom', 'Inès')
    const seat = activeSeat(room)
    const card = onTop(room, freshNumber(room, seat))
    expect(registry.clockDelay(room.id)).toBe(30_000)
    expect(registry.toPublicGame(room)!.clock).toEqual({ totalMs: 30_000, leftMs: 30_000 })

    clock += 29_999
    expect(registry.timeout(room.id, deps)).toBeNull()
    clock += 1
    expect(registry.timeout(room.id, deps)).toBe(room)

    const row = room.session!.game.round!.playerStates[seat]!
    expect(row.numberCards.at(-1)).toEqual(card)
    expect(row.status).toBe('active')
    expect(room.session!.lastEvent).toMatchObject({ kind: 'timeout', outcome: 'drew' })
    expect(room.timeouts.get(room.seats[seat]!)).toBe(1)
    // The next player gets their own 30 s.
    expect(activeSeat(room)).toBe((seat + 1) % 3)
    expect(registry.clockDelay(room.id)).toBe(30_000)
  })

  it('stops a player at their second timeout in a row, unless they played in between', () => {
    const { room } = startedGame('Tom', 'Inès')
    const first = room.seats[activeSeat(room)]!
    room.timeouts.set(first, 1)

    clock += 30_000
    registry.timeout(room.id, deps)

    expect(room.session!.game.round!.playerStates[room.seats.indexOf(first)]!.status).toBe('stayed')
    expect(room.timeouts.get(first)).toBe(2)

    // A move of their own clears the count.
    const next = room.seats[activeSeat(room)]!
    room.timeouts.set(next, 1)
    value(registry.play(room.id, next, { kind: 'stay' }, deps))
    expect(room.timeouts.has(next)).toBe(false)
  })

  it('gives 20 s to choose who receives a Stop card, then the card is for the chooser', () => {
    const { room } = startedGame('Tom', 'Inès')
    const seat = activeSeat(room)
    onTop(room, (card) => card.kind === 'action' && card.action === 'freeze')
    value(registry.play(room.id, room.seats[seat]!, { kind: 'draw' }, deps))
    expect(registry.clockDelay(room.id)).toBe(20_000)

    clock += 20_000
    registry.timeout(room.id, deps)

    expect(room.session!.game.round!.playerStates[seat]!.status).toBe('frozen')
    expect(room.session!.history.find((e) => e.kind === 'timeout')).toMatchObject({
      outcome: 'took',
      targetPseudo: room.session!.game.players[seat]!.pseudo,
    })
    // Running out of time to choose counts as well.
    expect(room.timeouts.get(room.seats[seat]!)).toBe(1)
  })

  it('sits out of the next round a player still away after two timeouts in a row', () => {
    const { room, host, members } = startedGame('Tom', 'Inès', 'Léo')
    const [tom, ines, leo] = members as [Member, Member, Member]
    finishRound(room)
    registry.setConnected(room.id, ines.id, false)
    registry.setConnected(room.id, leo.id, false)
    room.timeouts.set(ines.id, 2)
    // Away, but only one timeout: still dealt in.
    room.timeouts.set(leo.id, 1)
    // Two timeouts, but here: still dealt in.
    room.timeouts.set(tom.id, 2)

    value(registry.ready(room.id, host.id))
    clock += 30_000
    registry.timeout(room.id, deps)

    const game = room.session!.game
    const status = (member: Member) =>
      game.round!.playerStates[room.seats.indexOf(member.id)]!.status
    expect(game.roundNumber).toBe(2)
    expect(status(ines)).toBe('paused')
    expect(status(leo)).toBe('active')
    expect(status(tom)).toBe('active')
    expect(room.session!.history.filter((e) => e.kind === 'paused')).toEqual([
      expect.objectContaining({ playerPseudo: 'Inès' }),
    ])
    expect(game.dealQueue).not.toContain(room.seats.indexOf(ines.id))
  })

  it('starts the countdown after the animation of a big moment', () => {
    const { room } = startedGame('Tom')
    registry.holdMoves(room.id, 4_000)

    expect(registry.clockDelay(room.id)).toBe(34_000)
    expect(registry.toPublicGame(room)!.clock).toEqual({ totalMs: 30_000, leftMs: 34_000 })
  })

  it('keeps counting while a player is away, and stops when nobody is connected', () => {
    const { room, host, members } = startedGame('Tom')
    clock += 10_000
    registry.setConnected(room.id, host.id, false)
    expect(registry.clockDelay(room.id)).toBe(20_000)

    registry.setConnected(room.id, members[0]!.id, false)
    expect(registry.clockDelay(room.id)).toBeNull()
    expect(registry.timeout(room.id, deps)).toBeNull()

    // Someone is back: the decision starts over.
    registry.setConnected(room.id, members[0]!.id, true)
    expect(registry.clockDelay(room.id)).toBe(30_000)
  })

  it('starts the next round 30 s after the first player ready, without the others', () => {
    const { room, host, members } = startedGame('Tom', 'Inès')
    finishRound(room)
    expect(registry.clockDelay(room.id)).toBeNull()

    value(registry.ready(room.id, host.id))
    expect(registry.clockDelay(room.id)).toBe(30_000)
    clock += 10_000
    // A second player ready does not give the last one more time.
    value(registry.ready(room.id, members[0]!.id))
    expect(registry.clockDelay(room.id)).toBe(20_000)

    clock += 20_000
    expect(registry.timeout(room.id, deps)).toBe(room)
    expect(room.session!.game.phase).toBe('in-round')
    expect(room.session!.game.roundNumber).toBe(2)
    expect(room.ready.size).toBe(0)
  })

  it('hands the host role over during a game too, so someone can bring everyone back', () => {
    const { room, host, members } = startedGame('Tom')
    registry.setConnected(room.id, host.id, false)

    clock += 1_000
    expect(registry.sweep().hostChanged).toEqual([room])
    expect(room.hostId).toBe(members[0]!.id)
  })

  it('runs no countdown in the waiting room or once the game is over', () => {
    const { room, host } = startedGame('Tom')
    room.session = { ...room.session!, game: { ...room.session!.game, phase: 'finished' } }
    registry.setConnected(room.id, host.id, true)
    expect(registry.clockDelay(room.id)).toBeNull()

    value(registry.replay(room.id, host.id))
    expect(registry.clockDelay(room.id)).toBeNull()
  })
})

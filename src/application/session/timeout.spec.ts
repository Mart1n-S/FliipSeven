import { describe, expect, it } from 'vitest'
import {
  createSession,
  sessionDraw,
  sessionResolve,
  sessionStartNextRound,
  sessionStay,
  sessionTimeout,
  TIMEOUTS_BEFORE_STOP,
  type Session,
} from '@/application/session/GameSession'
import { currentTurn } from '@/application/session/turn'
import type {
  Card,
  FlipThreeCard,
  FreezeCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'

/**
 * Online play: the player the game waits for runs out of time. The game
 * moves on in a way that never helps them (a card drawn for them, the
 * special card for them), and stays a game that can be played to its end.
 */

const DECK_SIZE = 94
const now = () => '2026-12-19T10:00:00.000Z'

class ZeroRandom implements RandomProvider {
  nextInt(): number {
    return 0
  }
}

/** Deterministic PRNG (xorshift32), so a failing seed can be replayed. */
class SeededRandom implements RandomProvider {
  private state: number

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9
  }

  nextInt(maxExclusive: number): number {
    let x = this.state
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    this.state = x >>> 0
    return maxExclusive <= 0 ? 0 : this.state % maxExclusive
  }
}

const deps = { random: new ZeroRandom(), now }

const num = (value: NumberValue, copy = 0): NumberCard => ({
  id: createCardId(`n${value}-${copy}`),
  kind: 'number',
  value,
})
const stop: FreezeCard = { id: createCardId('stop'), kind: 'action', action: 'freeze' }
const three: FlipThreeCard = { id: createCardId('three'), kind: 'action', action: 'flip-three' }
const chance = (copy: number): SecondChanceCard => ({
  id: createCardId(`chance-${copy}`),
  kind: 'action',
  action: 'second-chance',
})

/** The deal skipped, known cards on top of the deck, and the given statuses. */
function table(pseudos: readonly string[], top: readonly Card[] = [], statuses?: PlayerStatus[]) {
  const session = createSession(deps, pseudos)
  const round = session.game.round!
  return {
    ...session,
    game: {
      ...session.game,
      dealQueue: null,
      deck: [...top, ...session.game.deck],
      round: {
        activePlayerIndex: 0,
        playerStates: round.playerStates.map((s, i) => ({
          ...s,
          status: statuses?.[i] ?? s.status,
        })),
      },
    },
  } satisfies Session
}

/** The same session, with the turn at `seat` and some rows changed. */
function withRows(
  session: Session,
  seat: number,
  change: (state: PlayerRoundState, seat: number) => PlayerRoundState = (s) => s,
): Session {
  const round = session.game.round!
  return {
    ...session,
    game: {
      ...session.game,
      round: { activePlayerIndex: seat, playerStates: round.playerStates.map(change) },
    },
  }
}

function countCards(game: GameState): number {
  const rows = (game.round?.playerStates ?? []).reduce(
    (n, s) => n + s.numberCards.length + s.modifiers.length + (s.secondChance === null ? 0 : 1),
    0,
  )
  const inFlight = (game.pendingAction === null ? 0 : 1) + game.actionQueue.length
  return game.deck.length + game.discard.length + rows + inFlight
}

describe('sessionTimeout: drawing or stopping', () => {
  it('draws a card for the player, and the turn moves on as after a draw', () => {
    const next = sessionTimeout(deps, table(['Léa', 'Tom', 'Zoé'], [num(9)]), 0)

    expect(next.game.round!.playerStates[0]!.numberCards).toEqual([num(9)])
    expect(next.game.round!.playerStates[0]!.status).toBe('active')
    expect(next.game.round!.activePlayerIndex).toBe(1)
    expect(next.history.slice(-2)).toEqual([
      {
        kind: 'timeout',
        playerPseudo: 'Léa',
        outcome: 'drew',
        card: null,
        targetPseudo: null,
        timestamp: now(),
      },
      { kind: 'draw', playerPseudo: 'Léa', card: num(9), forced: false, timestamp: now() },
    ])
    expect(next.lastEvent).toEqual({
      kind: 'timeout',
      playerIndex: 0,
      playerPseudo: 'Léa',
      outcome: 'drew',
      card: null,
      targetPseudo: null,
    })
  })

  it('shows what the card did rather than the timeout when it is news (a doublon)', () => {
    const first = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [num(9, 0), num(9, 1)]))

    const next = sessionTimeout(deps, withRows(first, 0), 0)

    expect(next.game.round!.playerStates[0]!.status).toBe('busted')
    expect(next.lastEvent).toMatchObject({ kind: 'bust', playerPseudo: 'Léa' })
    expect(next.history.slice(-3).map((e) => e.kind)).toEqual(['timeout', 'draw', 'bust'])
  })

  it(`stops the player at the ${TIMEOUTS_BEFORE_STOP}nd timeout in a row, with their points`, () => {
    const first = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [num(9)]))

    const next = sessionTimeout(deps, withRows(first, 0), TIMEOUTS_BEFORE_STOP - 1)

    expect(next.game.round!.playerStates[0]!.status).toBe('stayed')
    expect(next.game.round!.playerStates[0]!.numberCards).toEqual([num(9)])
    expect(next.game.round!.activePlayerIndex).toBe(1)
    expect(next.history.slice(-2).map((e) => e.kind)).toEqual(['timeout', 'stay'])
    expect(next.history.at(-1)).toMatchObject({ kind: 'stay', roundScore: 9 })
    expect(next.lastEvent).toMatchObject({ kind: 'timeout', outcome: 'stayed' })
  })

  it('draws for the last player in the round too, then stops them', () => {
    const lastOne = table(['Léa', 'Tom', 'Zoé'], [num(5)], ['active', 'stayed', 'busted'])

    const drew = sessionTimeout(deps, lastOne, 0)
    expect(drew.game.round!.playerStates[0]!.numberCards).toEqual([num(5)])
    expect(currentTurn(drew.game)).toEqual({ kind: 'decide', seat: 0 })

    const stayed = sessionTimeout(deps, drew, 1)
    // The round is over: its own screen says why, not the banner.
    expect(stayed.game.phase).toBe('between-rounds')
    expect(stayed.lastRoundEnd?.players[0]).toMatchObject({ status: 'stayed', delta: 5 })
    expect(stayed.lastEvent).toEqual({ kind: 'round-ended', roundNumber: 1 })
  })
})

describe('sessionTimeout: choosing who receives a special card', () => {
  it('gives the Stop card to the player who did not give it in time', () => {
    const drawn = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [stop]))
    expect(currentTurn(drawn.game)).toMatchObject({ kind: 'choose', seat: 0 })

    const next = sessionTimeout(deps, drawn, 0)

    expect(next.game.pendingAction).toBeNull()
    expect(next.game.round!.playerStates.map((s) => s.status)).toEqual([
      'frozen',
      'active',
      'active',
    ])
    expect(next.history.slice(-3)).toEqual([
      {
        kind: 'timeout',
        playerPseudo: 'Léa',
        outcome: 'took',
        card: stop,
        targetPseudo: 'Léa',
        timestamp: now(),
      },
      expect.objectContaining({ kind: 'action-resolved', card: stop, targetPseudo: 'Léa' }),
      expect.objectContaining({ kind: 'frozen', playerPseudo: 'Léa' }),
    ])
    // The Stop card is the news: its own banner.
    expect(next.lastEvent).toMatchObject({ kind: 'frozen', playerPseudo: 'Léa' })
    expect(countCards(next.game)).toBe(countCards(drawn.game))
  })

  it('makes the player receive the Trois à la suite', () => {
    const drawn = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [three]))

    const next = sessionTimeout(deps, drawn, 0)

    expect(next.game.forcedDraws).toEqual({ targetIndex: 0, remaining: 3 })
    expect(next.lastEvent).toEqual({
      kind: 'timeout',
      playerIndex: 0,
      playerPseudo: 'Léa',
      outcome: 'took',
      card: three,
      targetPseudo: 'Léa',
    })
  })

  it('hands a Seconde Chance the player already has to the next player in seat order who can take it', () => {
    // Tom (seat 1) draws a second one; Zoé (seat 2) has one too: Max (seat 3) gets it.
    const start = withRows(table(['Léa', 'Tom', 'Zoé', 'Max'], [chance(9)]), 1, (s, seat) =>
      seat === 1 || seat === 2 ? { ...s, secondChance: chance(seat) } : s,
    )
    const drawn = sessionDraw(deps, start)
    expect(currentTurn(drawn.game)).toEqual({ kind: 'choose', seat: 1, targets: [0, 3] })

    const next = sessionTimeout(deps, drawn, 0)

    expect(next.game.round!.playerStates[3]!.secondChance).toEqual(chance(9))
    expect(next.game.round!.playerStates[0]!.secondChance).toBeNull()
    expect(next.lastEvent).toMatchObject({
      kind: 'timeout',
      playerPseudo: 'Tom',
      outcome: 'gave',
      card: chance(9),
      targetPseudo: 'Max',
    })
  })

  it('hands the card on, in seat order, when the player is out of the round', () => {
    // Zoé (seat 2) busted on a Trois à la suite and still owes a Stop card.
    const base = table(['Léa', 'Tom', 'Zoé', 'Max'], [], ['active', 'active', 'busted', 'active'])
    const owing: Session = {
      ...base,
      game: { ...base.game, pendingAction: { card: stop, originIndex: 2 } },
    }

    const next = sessionTimeout(deps, owing, 0)

    expect(next.game.round!.playerStates[3]!.status).toBe('frozen')
    expect(next.history.find((e) => e.kind === 'timeout')).toMatchObject({
      outcome: 'gave',
      targetPseudo: 'Max',
    })
  })
})

describe('sessionTimeout and sessionStartNextRound', () => {
  it('does nothing when the game waits for nobody', () => {
    const dealing = createSession(deps, ['Léa', 'Tom'])
    expect(sessionTimeout(deps, dealing, 0)).toBe(dealing)
  })

  it('opens a round without the paused players, and says so in the journal', () => {
    const over = sessionStay(deps, table(['Léa', 'Tom'], [], ['active', 'stayed']))
    expect(over.game.phase).toBe('between-rounds')

    const next = sessionStartNextRound(deps, over, [0])

    expect(next.game.round!.playerStates.map((s) => s.status)).toEqual(['paused', 'active'])
    expect(next.history.slice(-2)).toEqual([
      expect.objectContaining({ kind: 'round-start', roundNumber: 2 }),
      { kind: 'paused', playerPseudo: 'Léa', timestamp: now() },
    ])
  })
})

/** One step of a game where anyone may run out of time, or be away a round. */
function step(session: Session, rng: RandomProvider, timeouts: number[]): Session {
  const game = session.game
  if (game.phase === 'between-rounds') {
    const away = game.players.flatMap((_, seat) =>
      (timeouts[seat] ?? 0) >= TIMEOUTS_BEFORE_STOP && rng.nextInt(2) === 0 ? [seat] : [],
    )
    return sessionStartNextRound({ now }, session, away)
  }
  const turn = currentTurn(game)
  if (turn.kind === 'auto') {
    return turn.step.kind === 'resolve'
      ? sessionResolve({ now }, session, turn.step.target)
      : sessionDraw({ random: rng, now }, session)
  }
  if (turn.kind === 'none') throw new Error('the game is stuck')

  const seat = turn.seat
  if (rng.nextInt(4) === 0) {
    const next = sessionTimeout({ random: rng, now }, session, timeouts[seat] ?? 0)
    timeouts[seat] = (timeouts[seat] ?? 0) + 1
    return next
  }
  timeouts[seat] = 0
  if (turn.kind === 'choose') {
    return sessionResolve({ now }, session, turn.targets[rng.nextInt(turn.targets.length)]!)
  }
  return rng.nextInt(4) === 0
    ? sessionStay({ now }, session)
    : sessionDraw({ random: rng, now }, session)
}

describe('timeouts in a whole game', () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))(
    'keep a game that plays to its end, no card lost (seed %i)',
    (seed) => {
      const rng = new SeededRandom(seed)
      const players = 2 + (seed % 7)
      let session = createSession(
        { random: rng, now },
        Array.from({ length: players }, (_, i) => `J${i + 1}`),
      )
      const timeouts: number[] = []

      for (let i = 0; i < 6000 && session.game.phase !== 'finished'; i += 1) {
        session = step(session, rng, timeouts)
        expect(countCards(session.game)).toBe(DECK_SIZE)
        const states = session.game.round?.playerStates ?? []
        if (session.game.round !== null) {
          expect(states.some((s) => s.status === 'active')).toBe(true)
        }
        for (const state of states.filter((s) => s.status === 'paused')) {
          expect(state.numberCards.length + state.modifiers.length).toBe(0)
          expect(state.secondChance).toBeNull()
        }
      }

      expect(session.game.phase).toBe('finished')
      expect(session.history.some((e) => e.kind === 'timeout')).toBe(true)
    },
  )

  it('sits players out now and then across these games', () => {
    let paused = 0
    for (let seed = 1; seed <= 60; seed += 1) {
      const rng = new SeededRandom(seed)
      let session = createSession({ random: rng, now }, ['J1', 'J2', 'J3', 'J4'])
      const timeouts: number[] = []
      for (let i = 0; i < 6000 && session.game.phase !== 'finished'; i += 1) {
        session = step(session, rng, timeouts)
      }
      paused += session.history.filter((e) => e.kind === 'paused').length
    }
    expect(paused).toBeGreaterThan(0)
  })
})

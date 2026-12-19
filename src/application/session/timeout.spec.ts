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
import type { Card, FreezeCard, NumberCard } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'

/**
 * Online play: the player the game waits for runs out of time. The game
 * must move on as the rules of the app say (turn skipped, player stopped,
 * card discarded) and stay a game that can be played to its end.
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

const num = (value: NumberValue): NumberCard => ({
  id: createCardId(`n${value}`),
  kind: 'number',
  value,
})
const stop: FreezeCard = { id: createCardId('stop'), kind: 'action', action: 'freeze' }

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

function countCards(game: GameState): number {
  const rows = (game.round?.playerStates ?? []).reduce(
    (n, s) => n + s.numberCards.length + s.modifiers.length + (s.secondChance === null ? 0 : 1),
    0,
  )
  const inFlight = (game.pendingAction === null ? 0 : 1) + game.actionQueue.length
  return game.deck.length + game.discard.length + rows + inFlight
}

describe('sessionTimeout', () => {
  it('skips the turn: the next player plays, this one stays in the round', () => {
    const next = sessionTimeout({ now }, table(['Léa', 'Tom', 'Zoé']), 0)

    expect(next.game.round!.activePlayerIndex).toBe(1)
    expect(next.game.round!.playerStates[0]!.status).toBe('active')
    expect(next.history.at(-1)).toEqual({
      kind: 'timeout',
      playerPseudo: 'Léa',
      outcome: 'skipped',
      card: null,
      timestamp: now(),
    })
    expect(next.lastEvent).toEqual({
      kind: 'timeout',
      playerIndex: 0,
      playerPseudo: 'Léa',
      outcome: 'skipped',
      card: null,
    })
  })

  it(`stops the player at the ${TIMEOUTS_BEFORE_STOP}nd timeout in a row, with their points`, () => {
    const session = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [num(9)]))
    // Back to Léa, who now has a 9 on her row.
    const leaTurn = {
      ...session,
      game: { ...session.game, round: { ...session.game.round!, activePlayerIndex: 0 } },
    }

    const next = sessionTimeout({ now }, leaTurn, TIMEOUTS_BEFORE_STOP - 1)

    expect(next.game.round!.playerStates[0]!.status).toBe('stayed')
    expect(next.game.round!.activePlayerIndex).toBe(1)
    expect(next.history.slice(-2).map((e) => e.kind)).toEqual(['timeout', 'stay'])
    expect(next.history.at(-1)).toMatchObject({ kind: 'stay', roundScore: 9 })
    expect(next.lastEvent).toMatchObject({ kind: 'timeout', outcome: 'stayed' })
  })

  it('stops at once the last player in the round: the turn would come straight back', () => {
    const session = table(['Léa', 'Tom', 'Zoé'], [], ['active', 'stayed', 'active'])
    const lastOne = {
      ...session,
      game: {
        ...session.game,
        round: {
          ...session.game.round!,
          playerStates: session.game.round!.playerStates.map((s, i) =>
            i === 2 ? { ...s, status: 'busted' as const } : s,
          ),
        },
      },
    }

    const next = sessionTimeout({ now }, lastOne, 0)

    // The round is over: its own screen says why, not the banner.
    expect(next.game.phase).toBe('between-rounds')
    expect(next.lastRoundEnd?.players[0]?.status).toBe('stayed')
    expect(next.lastEvent).toEqual({ kind: 'round-ended', roundNumber: 1 })
    expect(next.history.map((e) => e.kind)).toContain('timeout')
  })

  it('discards the special card nobody was given in time', () => {
    const drawn = sessionDraw(deps, table(['Léa', 'Tom', 'Zoé'], [stop]))
    expect(currentTurn(drawn.game)).toMatchObject({ kind: 'choose', seat: 0 })

    const next = sessionTimeout({ now }, drawn, 0)

    expect(next.game.pendingAction).toBeNull()
    expect(next.game.discard.at(-1)).toEqual(stop)
    expect(next.game.round!.playerStates.every((s) => s.status === 'active')).toBe(true)
    // The draw already passed the turn on: Tom plays.
    expect(currentTurn(next.game)).toEqual({ kind: 'decide', seat: 1 })
    expect(next.lastEvent).toMatchObject({ kind: 'timeout', outcome: 'discarded', card: stop })
    expect(countCards(next.game)).toBe(countCards(drawn.game))
  })

  it('does nothing when the game waits for nobody', () => {
    const dealing = createSession(deps, ['Léa', 'Tom'])
    expect(sessionTimeout({ now }, dealing, 0)).toBe(dealing)
  })
})

/** One step of a game where anyone may run out of time, now and then. */
function step(session: Session, rng: RandomProvider, timeouts: number[]): Session {
  const game = session.game
  if (game.phase === 'between-rounds') return sessionStartNextRound({ now }, session)
  const turn = currentTurn(game)
  if (turn.kind === 'auto') {
    return turn.step.kind === 'resolve'
      ? sessionResolve({ now }, session, turn.step.target)
      : sessionDraw({ random: rng, now }, session)
  }
  if (turn.kind === 'none') throw new Error('the game is stuck')

  const seat = turn.seat
  if (rng.nextInt(4) === 0) {
    const next = sessionTimeout({ now }, session, timeouts[seat] ?? 0)
    if (turn.kind === 'decide') timeouts[seat] = (timeouts[seat] ?? 0) + 1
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
        if (session.game.round !== null) {
          expect(session.game.round.playerStates.some((s) => s.status === 'active')).toBe(true)
        }
      }

      expect(session.game.phase).toBe('finished')
      expect(session.history.some((e) => e.kind === 'timeout')).toBe(true)
    },
  )
})

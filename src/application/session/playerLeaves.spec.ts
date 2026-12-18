import { describe, expect, it } from 'vitest'
import {
  createSession,
  sessionDraw,
  sessionRemovePlayer,
  sessionResolve,
  sessionStartNextRound,
  sessionStay,
  type Session,
} from '@/application/session/GameSession'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { getValidActionTargets } from '@/domain/rules/actions/targets'

/**
 * Players leaving an online game for good, at any moment. The session
 * must stay a game that can be played to its end: no card lost, every
 * seat number pointing at a player, and the turn never stuck.
 */

const DECK_SIZE = 94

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

const now = () => '2026-12-19T10:00:00.000Z'

function countCards(game: GameState): number {
  const rows = (game.round?.playerStates ?? []).reduce(
    (n, s) => n + s.numberCards.length + s.modifiers.length + (s.secondChance === null ? 0 : 1),
    0,
  )
  const inFlight = (game.pendingAction === null ? 0 : 1) + game.actionQueue.length
  return game.deck.length + game.discard.length + rows + inFlight
}

/** Every seat number in the state names a player. */
function expectSeatsValid(game: GameState): void {
  const n = game.players.length
  const isSeat = (i: number) => Number.isInteger(i) && i >= 0 && i < n
  expect(isSeat(game.dealerIndex)).toBe(true)
  if (game.round !== null) {
    expect(game.round.playerStates.map((s) => s.playerId)).toEqual(game.players.map((p) => p.id))
    expect(isSeat(game.round.activePlayerIndex)).toBe(true)
  }
  if (game.pendingAction !== null) expect(isSeat(game.pendingAction.originIndex)).toBe(true)
  if (game.forcedDraws !== null) expect(isSeat(game.forcedDraws.targetIndex)).toBe(true)
  for (const queued of game.actionQueue) expect(isSeat(queued.originIndex)).toBe(true)
  for (const seat of game.dealQueue ?? []) expect(isSeat(seat)).toBe(true)
}

/** One move, chosen at random among those the table allows. */
function playOnce(session: Session, rng: RandomProvider): Session {
  const game = session.game
  if (game.phase === 'between-rounds') return sessionStartNextRound({ now }, session)
  const pending = game.pendingAction
  if (pending !== null && game.round !== null) {
    const targets = getValidActionTargets(
      pending.card,
      game.round.playerStates,
      pending.originIndex,
    )
    return sessionResolve({ now }, session, targets[rng.nextInt(targets.length)] ?? null)
  }
  // Forced draws and the deal are not a choice; otherwise stop one time in four.
  const choosing = game.forcedDraws === null && game.dealQueue === null
  if (choosing && rng.nextInt(4) === 0) return sessionStay({ now }, session)
  return sessionDraw({ random: rng, now }, session)
}

describe('a player leaving for good', () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))(
    'leaves a game that plays to its end (seed %i)',
    (seed) => {
      const rng = new SeededRandom(seed)
      const players = 2 + (seed % 7)
      let session = createSession(
        { random: rng, now },
        Array.from({ length: players }, (_, i) => `J${i + 1}`),
      )

      for (let step = 0; step < 5000 && session.game.phase !== 'finished'; step += 1) {
        const leaving = rng.nextInt(40) === 0
        session = leaving
          ? sessionRemovePlayer({ now }, session, rng.nextInt(session.game.players.length))
          : playOnce(session, rng)

        expect(countCards(session.game)).toBe(DECK_SIZE)
        expectSeatsValid(session.game)
        if (session.game.round !== null) {
          // A round still open always has someone to play.
          expect(session.game.round.playerStates.some((s) => s.status === 'active')).toBe(true)
        }
      }

      expect(session.game.phase).toBe('finished')
    },
  )

  it('logs who left, and the winner when a single player is left', () => {
    const session = createSession({ random: new SeededRandom(7), now }, ['Léa', 'Tom'])
    const next = sessionRemovePlayer({ now }, session, 1)

    expect(next.game.phase).toBe('finished')
    expect(next.lastEvent).toEqual({ kind: 'game-finished' })
    expect(next.history.slice(-2)).toEqual([
      { kind: 'player-left', playerPseudo: 'Tom', timestamp: now() },
      { kind: 'game-finished', winnerPseudo: 'Léa', timestamp: now() },
    ])
  })

  it('ends the round when the leaver was the last one still in it', () => {
    let session = createSession({ random: new SeededRandom(3), now }, ['Léa', 'Tom', 'Zoé'])
    const game = session.game
    const round = game.round!
    session = {
      ...session,
      game: {
        ...game,
        dealQueue: null,
        round: {
          activePlayerIndex: 2,
          playerStates: round.playerStates.map((s, i) => ({
            ...s,
            status: i === 2 ? 'active' : 'stayed',
          })),
        },
      },
    }
    const next = sessionRemovePlayer({ now }, session, 2)

    expect(next.game.phase).toBe('between-rounds')
    expect(next.lastRoundScores).toHaveLength(2)
    expect(next.lastRoundEnd?.players.map((p) => p.pseudo)).toEqual(['Léa', 'Tom'])
    expect(next.history.at(-1)?.kind).toBe('round-end')
  })

  it('keeps the last round summary in line with the seats', () => {
    let session = createSession({ random: new SeededRandom(5), now }, ['Léa', 'Tom', 'Zoé'])
    for (let i = 0; i < 2000 && session.game.phase !== 'between-rounds'; i += 1) {
      session = playOnce(session, new SeededRandom(i + 11))
    }
    expect(session.game.phase).toBe('between-rounds')
    const scores = session.lastRoundScores!

    const next = sessionRemovePlayer({ now }, session, 0)
    expect(next.lastRoundScores).toEqual(scores.slice(1))
    expect(next.lastRoundEnd?.players.map((p) => p.pseudo)).toEqual(['Tom', 'Zoé'])
  })
})

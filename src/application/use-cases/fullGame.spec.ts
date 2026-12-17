import { describe, expect, it } from 'vitest'
import { drawCard } from '@/application/use-cases/drawCard'
import { endRound } from '@/application/use-cases/endRound'
import { resolveAction } from '@/application/use-cases/resolveAction'
import { startGame } from '@/application/use-cases/startGame'
import { stayPlayer } from '@/application/use-cases/stayPlayer'
import type { GameState } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { shouldEndRound } from '@/domain/entities/RoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { getValidActionTargets } from '@/domain/rules/actions/targets'
import { MAX_PLAYERS } from '@/domain/rules/game'
import { startRound } from '@/domain/rules/round'

/**
 * End-to-end "full game" simulations. These play complete games through
 * the real use-cases (the exact same transitions the Pinia store drives
 * from the UI) and assert two safety properties that are hard to verify
 * by hand because the draw is random:
 *
 *  1. **Card conservation** - the 94-card deck is never gained from nor
 *     lost to. At every step `deck + discard + rows + pendingAction +
 *     actionQueue === 94`. This is the regression guard for action cards
 *     vanishing when a round ends mid-resolution.
 *  2. **Deck sufficiency** - `drawCard` throws if both the deck and the
 *     discard pile are empty. A simulation that never throws across many
 *     seeds and aggressive strategies proves a single deck is enough,
 *     even at the maximum of 18 players.
 */

const DECK_SIZE = 94

/** Deterministic, seedable PRNG (xorshift32) so failures are reproducible. */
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
    if (maxExclusive <= 0) return 0
    return this.state % maxExclusive
  }
}

/** Count every card in the game, wherever it currently lives. */
function countCards(game: GameState): number {
  let n = game.deck.length + game.discard.length
  if (game.pendingAction !== null) n += 1
  n += game.actionQueue.length
  if (game.round !== null) {
    for (const s of game.round.playerStates) {
      n += s.numberCards.length + s.modifiers.length + (s.secondChance !== null ? 1 : 0)
    }
  }
  return n
}

type Decision = 'draw' | 'stay'
type Strategy = (state: PlayerRoundState, rng: RandomProvider) => Decision

/** Draw until the row holds `n` number cards, then stay. */
function drawUntil(n: number): Strategy {
  return (state) => (state.numberCards.length >= n ? 'stay' : 'draw')
}

/** Always draw (rounds only ever end on bust / Flip 7 / freeze). */
const greedy: Strategy = () => 'draw'

interface PlayResult {
  readonly finished: boolean
  readonly rounds: number
  readonly steps: number
  /** Smallest `deck + discard` observed while a draw was still possible. */
  readonly minAvailable: number
}

interface PlayOptions {
  readonly maxSteps?: number
  /** Stop at a round boundary once this many rounds have been played. */
  readonly stopAfterRounds?: number
  /** Called after every transition (the round is already settled). */
  readonly onStep?: (game: GameState) => void
  /** Called with the state right before a round is scored, and right after. */
  readonly onRoundEnd?: (before: GameState, after: GameState) => void
}

/** End the round if the domain says it is over - mirrors the store. */
function settle(game: GameState, options: PlayOptions = {}): GameState {
  if (game.round !== null && shouldEndRound(game.round)) {
    const ended = endRound(game)
    options.onRoundEnd?.(game, ended)
    return ended
  }
  return game
}

/** Pick a valid target for the pending action (or null to discard). */
function pickTarget(game: GameState, rng: RandomProvider): number | null {
  const pending = game.pendingAction
  if (pending === null || game.round === null) return null
  const targets = getValidActionTargets(pending.card, game.round.playerStates, pending.originIndex)
  if (targets.length === 0) return null
  return targets[rng.nextInt(targets.length)] ?? null
}

/**
 * Drive a complete game. Each iteration performs exactly one transition
 * then settles the round, exactly like the store does after every action.
 */
function playGame(
  pseudos: readonly string[],
  rng: RandomProvider,
  strategy: Strategy,
  options: PlayOptions = {},
): PlayResult {
  const maxSteps = options.maxSteps ?? 1_000_000
  const stopAfterRounds = options.stopAfterRounds ?? Number.POSITIVE_INFINITY

  const step = (next: GameState): GameState => {
    const settled = settle(next, options)
    options.onStep?.(settled)
    return settled
  }

  let game = step(startGame({ random: rng }, { pseudos }))
  let steps = 0
  let minAvailable = DECK_SIZE

  while (game.phase !== 'finished') {
    if (countCards(game) !== DECK_SIZE) {
      throw new Error(`card count drifted to ${countCards(game)} at step ${steps}`)
    }

    if (game.phase === 'between-rounds') {
      if (game.roundNumber >= stopAfterRounds) break
      game = startRound(game)
      continue
    }

    // Track deck pressure: how close did we get to running dry?
    if (game.round !== null) {
      minAvailable = Math.min(minAvailable, game.deck.length + game.discard.length)
    }

    if (game.pendingAction !== null) {
      game = step(resolveAction(game, pickTarget(game, rng)))
    } else if (
      game.forcedDraws !== null ||
      (game.dealQueue !== null && game.dealQueue.length > 0)
    ) {
      game = step(drawCard({ random: rng }, game))
    } else if (game.round !== null) {
      const active = game.round.playerStates[game.round.activePlayerIndex]
      const decision = active !== undefined ? strategy(active, rng) : 'stay'
      game = step(decision === 'draw' ? drawCard({ random: rng }, game) : stayPlayer(game))
    }

    steps += 1
    if (steps > maxSteps) throw new Error(`game did not settle within ${maxSteps} steps`)
  }

  if (countCards(game) !== DECK_SIZE) {
    throw new Error(`card count drifted to ${countCards(game)} at the end`)
  }

  return { finished: game.phase === 'finished', rounds: game.roundNumber, steps, minAvailable }
}

function maxPlayers(): string[] {
  return Array.from({ length: MAX_PLAYERS }, (_, i) => `J${i + 1}`)
}

// ---------- full game, max players ----------

describe('full game simulation: 18 players', () => {
  it('plays a complete game to a winner without gaining or losing cards', () => {
    const result = playGame(maxPlayers(), new SeededRandom(1), drawUntil(4))

    expect(result.finished).toBe(true)
    expect(result.rounds).toBeGreaterThan(0)
  })

  it('never crashes when the deck runs dry across many seeds and strategies', () => {
    // A single 94-card deck can be fully laid out on 18 rows. When that
    // happens `drawCard` must NOT crash (it used to throw "deck and
    // discard are both empty"); instead the round settles gracefully.
    // "No throw" across these runs - plus the card-conservation check
    // inside playGame - is the proof. We mix strategies that stress the
    // deck in different ways:
    //  - drawUntil(6): hoarders keep cards on their rows as long as
    //    possible (maximises simultaneous off-deck cards).
    //  - greedy:       everyone always draws (maximises draw volume).
    const strategies: Strategy[] = [drawUntil(2), drawUntil(4), drawUntil(6), greedy]
    let timesDeckEmptied = 0

    for (let seed = 1; seed <= 40; seed += 1) {
      for (const strategy of strategies) {
        // Greedy games rarely cross 200 (most rows bust to 0), so cap
        // them by rounds; not crashing is what matters here.
        const stopAfterRounds = strategy === greedy ? 25 : undefined
        const result = playGame(maxPlayers(), new SeededRandom(seed * 31 + 7), strategy, {
          stopAfterRounds,
        })

        expect(result.rounds).toBeGreaterThan(0)
        if (result.minAvailable === 0) timesDeckEmptied += 1
      }
    }

    // Sanity check that the simulation really did push the deck to empty
    // at least once (otherwise it would not be testing the dry-deck path).
    expect(timesDeckEmptied).toBeGreaterThan(0)
  })

  it('keeps the table consistent during the 18-player initial deal', () => {
    // The deal hands one card to each of the 18 seats in turn; an action
    // card dealt mid-deal (freeze / flip three / second chance) must
    // resolve cleanly without breaking card conservation or the queue.
    // 30 fresh games exercise many different deal sequences.
    for (let seed = 1; seed <= 30; seed += 1) {
      const rng = new SeededRandom(seed * 101 + 3)
      let game = startGame({ random: rng }, { pseudos: maxPlayers() })

      // Run only until the deal phase is over (dealQueue drained to null).
      let guard = 0
      while (game.dealQueue !== null && game.phase === 'in-round') {
        expect(countCards(game)).toBe(DECK_SIZE)
        game = settle(
          game.pendingAction !== null
            ? resolveAction(game, pickTarget(game, rng))
            : drawCard({ random: rng }, game),
        )
        guard += 1
        if (guard > 5_000) throw new Error('deal phase did not complete')
      }

      expect(countCards(game)).toBe(DECK_SIZE)
    }
  })
})

// ---------- conservation across player counts ----------

describe('full game simulation: card conservation by player count', () => {
  it.each([2, 6, 12, 18])('conserves the 94-card deck with %i players', (count) => {
    const pseudos = Array.from({ length: count }, (_, i) => `P${i + 1}`)
    const result = playGame(pseudos, new SeededRandom(count * 17 + 1), drawUntil(4))

    expect(result.finished).toBe(true)
  })
})

// ---------- official rules hold in every random game ----------

/**
 * Independent oracle for the round score, written from the rule book
 * rather than reusing `calculateRoundScore`:
 * numbers summed, doubled by x2, then Bonus added, then +15 for Flip 7;
 * 0 for a player who busted ("sauté").
 */
function expectedRoundScore(state: PlayerRoundState): number {
  if (state.status === 'busted') return 0
  const numbers = state.numberCards.reduce((sum, c) => sum + c.value, 0)
  const doubled = state.modifiers.some((m) => m.modifier === 'fois-2') ? numbers * 2 : numbers
  const bonus = state.modifiers.reduce(
    (sum, m) => sum + (m.modifier === 'fois-2' ? 0 : Number(m.modifier.replace('plus-', ''))),
    0,
  )
  return doubled + bonus + (state.status === 'flip7' ? 15 : 0)
}

/** Rules that must hold after every single transition. */
function assertTableInvariants(game: GameState): void {
  if (game.round === null) return
  const states = game.round.playerStates

  // A Trois à la suite is interrupted on a bust or a Flip 7: an open
  // sequence always targets a player still in the round.
  if (game.forcedDraws !== null) {
    expect(states[game.forcedDraws.targetIndex]?.status).toBe('active')
  }

  for (const state of states) {
    const values = state.numberCards.map((c) => c.value)
    const unique = new Set(values)
    if (state.status === 'busted') {
      // Exactly one duplicate, and it is the card that made them bust
      // (nothing is dealt after the bust).
      expect(unique.size).toBe(values.length - 1)
      expect(values.slice(0, -1)).toContain(values.at(-1))
      // A Second Chance would have saved them.
      expect(state.secondChance).toBeNull()
    } else {
      expect(unique.size).toBe(values.length)
    }
    // 7 different numbers is a Flip 7, and only a Flip 7.
    if (state.status === 'flip7') expect(values).toHaveLength(7)
    else expect(unique.size).toBeLessThan(7)
  }

  // A pending Stop / Trois à la suite always has someone to target.
  const pending = game.pendingAction
  if (pending !== null && pending.card.action !== 'second-chance') {
    expect(getValidActionTargets(pending.card, states, pending.originIndex).length).toBeGreaterThan(
      0,
    )
  }
}

/** Rules that must hold when a round is scored. */
function assertRoundScoring(before: GameState, after: GameState): void {
  const states = before.round!.playerStates
  before.players.forEach((player, i) => {
    const gained = after.players[i]!.totalScore - player.totalScore
    expect(gained).toBe(expectedRoundScore(states[i]!))
  })

  if (after.phase === 'finished') {
    // A single winner, at or above 200.
    const top = Math.max(...after.players.map((p) => p.totalScore))
    expect(top).toBeGreaterThanOrEqual(200)
    expect(after.players.filter((p) => p.totalScore === top)).toHaveLength(1)
    expect(after.dealerIndex).toBe(before.dealerIndex)
  } else {
    // The deck passes to the left: new dealer.
    expect(after.dealerIndex).toBe((before.dealerIndex + 1) % before.players.length)
  }
}

/** Stop with probability 1/4 once at least one card is on the row. */
const cautious: Strategy = (state, rng) =>
  state.numberCards.length > 0 && rng.nextInt(4) === 0 ? 'stay' : 'draw'

/**
 * Each case plays 36 complete games with invariant checks on every step: the
 * 10-player case takes several seconds on a CI runner, hence the larger timeout.
 */
const SIMULATION_TIMEOUT_MS = 30_000

describe('full game simulation: official rules invariants', () => {
  it.each([2, 3, 4, 6, 10])(
    'holds every rule across random games with %i players',
    (count) => {
      const pseudos = Array.from({ length: count }, (_, i) => `P${i + 1}`)
      let roundsChecked = 0

      for (let seed = 1; seed <= 12; seed += 1) {
        for (const strategy of [cautious, drawUntil(3), drawUntil(5)]) {
          const result = playGame(pseudos, new SeededRandom(seed * 7919 + count), strategy, {
            onStep: assertTableInvariants,
            onRoundEnd: (before, after) => {
              assertRoundScoring(before, after)
              roundsChecked += 1
            },
          })
          expect(result.finished).toBe(true)
        }
      }

      expect(roundsChecked).toBeGreaterThan(36)
    },
    SIMULATION_TIMEOUT_MS,
  )
})

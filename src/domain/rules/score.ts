import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { getModifierEffect } from '@/domain/value-objects/ModifierKind'

const FLIP7_BONUS = 15

export interface ScoreBreakdown {
  /** Raw sum of every number card value on the row. */
  readonly numberSum: number
  /** Number sum after applying every multiply modifier (only x2 in V1). */
  readonly multipliedSum: number
  /** Sum of additive modifier amounts (+2, +4, …, +10). */
  readonly additiveBonuses: number
  /** Either 0 or 15 depending on whether the player reached Flip 7. */
  readonly flip7Bonus: number
  /** Final score for the round (0 only if busted). */
  readonly total: number
}

/**
 * Compute the round score for a player.
 *
 * Order, per the rules:
 *   1. Sum all number cards.
 *   2. Apply x2 (only on the number sum, never on additive modifiers
 *      nor on the Flip 7 bonus).
 *   3. Add every additive modifier (+2 .. +10).
 *   4. Add 15 if the player reached Flip 7.
 *
 * Only busted players score 0 ("Les joueurs qui n'ont pas sauté
 * calculent leur score"). Players stopped by a Stop card (`frozen`)
 * keep their points, exactly like players who chose to stop. Active
 * players are scored normally too, so the function doubles as a
 * "what would I score if I stopped now?" preview during play.
 */
export function calculateRoundScore(state: PlayerRoundState): ScoreBreakdown {
  if (state.status === 'busted') {
    return {
      numberSum: 0,
      multipliedSum: 0,
      additiveBonuses: 0,
      flip7Bonus: 0,
      total: 0,
    }
  }

  const numberSum = state.numberCards.reduce((acc, card) => acc + card.value, 0)

  let multipliedSum = numberSum
  let additiveBonuses = 0

  for (const card of state.modifiers) {
    const effect = getModifierEffect(card.modifier)
    if (effect.kind === 'multiply') {
      multipliedSum *= effect.factor
    } else {
      additiveBonuses += effect.amount
    }
  }

  const flip7Bonus = state.status === 'flip7' ? FLIP7_BONUS : 0
  const total = multipliedSum + additiveBonuses + flip7Bonus

  return {
    numberSum,
    multipliedSum,
    additiveBonuses,
    flip7Bonus,
    total,
  }
}

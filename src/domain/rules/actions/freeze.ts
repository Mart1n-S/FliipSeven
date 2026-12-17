import type { Card, FreezeCard } from '@/domain/entities/Card'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'

export interface FreezeOutcome {
  readonly state: PlayerRoundState
  readonly discarded: readonly Card[]
}

/**
 * Apply a **Stop** card (internal name `freeze`) to its target.
 *
 * Per the official rules: "Il sort immédiatement de la manche [...].
 * Il ajoutera ses points à son total en fin de manche." The target
 * leaves the round right away but KEEPS the points on their row - they
 * are scored exactly like a player who chose to stop. Their cards stay
 * on the row (they go to the discard pile at the end of the round).
 *
 * The Stop card itself goes straight to the discard pile.
 *
 * @throws if the target is not active.
 */
export function applyFreeze(target: PlayerRoundState, card: FreezeCard): FreezeOutcome {
  if (target.status !== 'active') {
    throw new Error(
      `Freeze can only target an active player (${target.playerId} is ${target.status}).`,
    )
  }

  return {
    state: { ...target, status: 'frozen' },
    discarded: [card],
  }
}

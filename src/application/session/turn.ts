import { isSecondChanceCard } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { getValidActionTargets } from '@/domain/rules/actions/targets'

/*
 * Who an online game waits for. The server uses it to accept or refuse a
 * move and to play its own steps; each phone uses it to show its player
 * the buttons, or who they are waiting for. Same function on both sides,
 * so they never disagree.
 */

/** What the server plays by itself, as the dealer would, without waiting for anyone. */
export type AutoStep =
  /** A card of the initial deal. */
  | { readonly kind: 'deal' }
  /** A card of a Trois à la suite. */
  | { readonly kind: 'forced-draw' }
  /** A special card with a single possible player (or none: a Seconde Chance is discarded). */
  | { readonly kind: 'resolve'; readonly target: number | null }

/** Who the game is waiting for. */
export type Turn =
  /** This seat draws or stops. */
  | { readonly kind: 'decide'; readonly seat: number }
  /** This seat gives the special card it drew to one of `targets`. */
  | { readonly kind: 'choose'; readonly seat: number; readonly targets: readonly number[] }
  /** The server plays this step. */
  | { readonly kind: 'auto'; readonly step: AutoStep }
  /** Between rounds, or the game is over: no card is played. */
  | { readonly kind: 'none' }

/** What the turn depends on: everything a phone sees of the game is enough. */
export type TurnInput = Pick<
  GameState,
  'phase' | 'round' | 'pendingAction' | 'forcedDraws' | 'dealQueue'
>

export function currentTurn(game: TurnInput): Turn {
  const round = game.round
  if (game.phase !== 'in-round' || round === null) return { kind: 'none' }

  const pending = game.pendingAction
  if (pending !== null) {
    const targets = getValidActionTargets(pending.card, round.playerStates, pending.originIndex)
    if (targets.length >= 2) return { kind: 'choose', seat: pending.originIndex, targets }
    const only = targets[0]
    if (only !== undefined) return { kind: 'auto', step: { kind: 'resolve', target: only } }
    // Nobody can receive it: only a Seconde Chance gets here (discarded).
    // A Stop or a Trois à la suite always has a target while the round is on.
    return isSecondChanceCard(pending.card)
      ? { kind: 'auto', step: { kind: 'resolve', target: null } }
      : { kind: 'none' }
  }
  if (game.forcedDraws !== null) return { kind: 'auto', step: { kind: 'forced-draw' } }
  if (game.dealQueue !== null && game.dealQueue.length > 0) {
    return { kind: 'auto', step: { kind: 'deal' } }
  }
  return { kind: 'decide', seat: round.activePlayerIndex }
}

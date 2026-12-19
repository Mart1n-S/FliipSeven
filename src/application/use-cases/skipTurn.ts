import type { GameState } from '@/domain/entities/GameState'
import { nextActivePlayerIndex } from '@/domain/entities/RoundState'

/**
 * Online play: the time to draw or stop ran out. The turn passes to the
 * next active player; this one stays in the round, row untouched.
 *
 * When nobody else is active the turn would come straight back: the
 * caller stops the player instead (see `sessionTimeout`).
 *
 * Pre-condition: same as {@link stayPlayer}, a plain turn with nothing in
 * progress (no Trois à la suite, no special card to give, no deal).
 */
export function skipTurn(game: GameState): GameState {
  if (game.phase !== 'in-round' || game.round === null) {
    throw new Error(`skipTurn: game is not in a round (phase=${game.phase}).`)
  }
  if (game.forcedDraws !== null) {
    throw new Error('skipTurn: a Trois à la suite sequence is in progress.')
  }
  if (game.pendingAction !== null) {
    throw new Error('skipTurn: a pending action must be resolved first.')
  }
  if (game.dealQueue !== null && game.dealQueue.length > 0) {
    throw new Error('skipTurn: the initial deal is still in progress.')
  }

  const round = game.round
  const activeIdx = round.activePlayerIndex
  if (round.playerStates[activeIdx]?.status !== 'active') {
    throw new Error(`skipTurn: the player at seat ${activeIdx} is not in the round anymore.`)
  }
  const next = nextActivePlayerIndex(round, activeIdx)
  return { ...game, round: { ...round, activePlayerIndex: next ?? activeIdx } }
}

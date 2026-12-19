import { onBeforeUnmount, watch, type Ref } from 'vue'
import { botMove, type BotMove } from '@/application/bots/botPlayer'
import type { GameState, VisibleGame } from '@/domain/entities/GameState'
import { useGameStore } from '@/presentation/stores/gameStore'

/** How long a robot thinks before it plays: long enough to follow the table. */
export const BOT_THINK_MS = 1200

/**
 * The table, without the deck nor the discard pile: all a robot may see.
 * Copied field by field, so a new field of the game is only shown to the
 * robots on purpose.
 */
export function tableOnly(game: GameState): VisibleGame {
  return {
    players: game.players,
    dealerIndex: game.dealerIndex,
    round: game.round,
    phase: game.phase,
    roundNumber: game.roundNumber,
    pendingAction: game.pendingAction,
    forcedDraws: game.forcedDraws,
    actionQueue: game.actionQueue,
    dealQueue: game.dealQueue,
  }
}

/**
 * Play the robots' moves in the game on this phone: whenever the game
 * waits for a robot, it plays after a moment, never while an animation
 * is on screen (`paused`).
 */
export function useBots(paused: Ref<boolean>, thinkMs: number = BOT_THINK_MS): void {
  const store = useGameStore()
  let timer: ReturnType<typeof setTimeout> | null = null

  function nextMove(): BotMove | null {
    const game = store.game
    if (game === null || paused.value) return null
    const table = tableOnly(game)
    for (const seat of store.botSeats) {
      const move = botMove(table, seat)
      if (move !== null) return move
    }
    return null
  }

  function cancel(): void {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  function schedule(): void {
    cancel()
    if (nextMove() === null) return
    timer = setTimeout(() => {
      timer = null
      // The table may have changed meanwhile (an animation started...).
      const move = nextMove()
      if (move === null) return
      if (move.kind === 'draw') store.draw()
      else if (move.kind === 'stay') store.stay()
      else store.resolve(move.target)
    }, thinkMs)
  }

  watch(() => [store.game, store.botSeats, paused.value], schedule, { immediate: true })
  onBeforeUnmount(cancel)
}

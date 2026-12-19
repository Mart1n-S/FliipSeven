import type { VisibleGame } from '@/domain/entities/GameState'
import type { Player } from '@/domain/entities/Player'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import type { GameEvent, RoundEndSummary } from '@/presentation/stores/gameStore'

/**
 * Screen-only hints describing the round that just ended plus the last
 * transient banner event. They are NOT part of the GameState, so without
 * persisting them a reload (F5 / PWA relaunch) on the round-end screen
 * would drop the per-player "+pts", the final hands and the reason
 * banner. Saving them alongside the game keeps that screen fully intact.
 *
 * Stored under its own versioned key, mirroring the history journal.
 */
export interface RoundSummarySnapshot {
  readonly lastRoundScores: readonly number[] | null
  readonly lastRoundEnd: RoundEndSummary | null
  readonly lastEvent: GameEvent | null
}

export const ROUND_SUMMARY_STORAGE_KEY = 'flip7:round-summary-v1'

/** Read the snapshot from storage. Returns null on miss or corruption. */
export function loadRoundSummary(
  storage: Storage = window.localStorage,
): RoundSummarySnapshot | null {
  let raw: string | null
  try {
    raw = storage.getItem(ROUND_SUMMARY_STORAGE_KEY)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    return JSON.parse(raw) as RoundSummarySnapshot
  } catch {
    return null
  }
}

export function saveRoundSummary(
  snapshot: RoundSummarySnapshot,
  storage: Storage = window.localStorage,
): void {
  storage.setItem(ROUND_SUMMARY_STORAGE_KEY, JSON.stringify(snapshot))
}

export function clearRoundSummary(storage: Storage = window.localStorage): void {
  storage.removeItem(ROUND_SUMMARY_STORAGE_KEY)
}

/** One seat of the table as it stood the instant its round ended. */
export interface RoundEndSeat {
  /** The player, with their game total as it was before the round. */
  readonly player: Player
  /** Final cards and status (null only if the summary misses the seat). */
  readonly state: PlayerRoundState | null
  readonly isDealer: boolean
}

/**
 * The table the instant the round ended, rebuilt from its summary once the
 * game has moved on: final cards and statuses, each total as it was before
 * the round (a row adds the round on top of it) and that round's dealer
 * (the deal only passes on when the game goes on).
 */
export function roundEndTable(game: VisibleGame, summary: RoundEndSummary): RoundEndSeat[] {
  const count = game.players.length
  const dealer =
    game.phase === 'finished' ? game.dealerIndex : (game.dealerIndex - 1 + count) % count
  return game.players.map((player, index) => {
    const line = summary.players[index]
    return {
      player: line ? { ...player, totalScore: player.totalScore - line.delta } : player,
      state: line ? { playerId: player.id, ...line.hand, status: line.status } : null,
      isDealer: index === dealer,
    }
  })
}

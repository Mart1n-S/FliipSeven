import { defineStore } from 'pinia'
import { computed, ref, type Ref } from 'vue'
import type { GameRepository } from '@/application/ports/GameRepository'
import {
  createSession,
  sessionDraw,
  sessionResolve,
  sessionStartNextRound,
  sessionStay,
  type GameEvent,
  type RoundEndSummary,
  type Session,
} from '@/application/session/GameSession'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import type { CardId } from '@/domain/value-objects/CardId'
import { LocalStorageGameRepository } from '@/infrastructure/persistence/LocalStorageGameRepository'
import { CryptoRandomProvider } from '@/infrastructure/random/CryptoRandomProvider'
import { clearBotSeats, loadBotSeats, saveBotSeats } from '@/presentation/stores/bots'
import {
  clearHistory,
  loadHistory,
  saveHistory,
  type HistoryEntry,
} from '@/presentation/stores/history'
import {
  clearRoundSummary,
  loadRoundSummary,
  saveRoundSummary,
} from '@/presentation/stores/roundSummary'

// The game flow (events, journal, round end) lives in the application
// layer so the multiplayer server plays exactly the same game. These
// types are re-exported for the components that already import them here.
export type {
  GameEvent,
  RoundEndPlayer,
  RoundEndReason,
  RoundEndSummary,
} from '@/application/session/GameSession'

interface StoreDeps {
  random: RandomProvider
  repository: GameRepository
}

/**
 * Default dependencies used by every store instance. Tests can call
 * {@link setGameStoreDeps} **before** creating the store to swap them
 * for fakes (eg. an in-memory repository, a seeded RandomProvider).
 */
let activeDeps: StoreDeps = {
  random: new CryptoRandomProvider(),
  repository: new LocalStorageGameRepository(),
}

export function setGameStoreDeps(deps: Partial<StoreDeps>): void {
  activeDeps = { ...activeDeps, ...deps }
}

/**
 * Single source of truth for the current solo game.
 *
 * The store is a thin layer over the game session
 * (`@/application/session/GameSession`):
 *  - state    : the session, split into refs the UI picks up via
 *               `storeToRefs` (or the `useGame` composable).
 *  - actions  : apply a session transition, then persist it to the
 *               browser so a reload resumes the game.
 *  - getters  : a few computed helpers.
 */
export const useGameStore = defineStore('game', () => {
  const game: Ref<GameState | null> = ref(null)
  const lastDrawnCardId: Ref<CardId | null> = ref(null)
  const lastEvent: Ref<GameEvent | null> = ref(null)
  /** Per-player score earned in the round that just ended. Aligned on `game.players`. */
  const lastRoundScores: Ref<readonly number[] | null> = ref(null)
  /** Snapshot of every player's final row + the reason the round ended. */
  const lastRoundEnd: Ref<RoundEndSummary | null> = ref(null)
  /**
   * Append-only journal of every meaningful transition. Survives
   * reloads via localStorage and is intended for dispute resolution.
   */
  const history: Ref<readonly HistoryEntry[]> = ref([])
  /** Seats played by robots (a game against the phone); empty otherwise. */
  const botSeats: Ref<readonly number[]> = ref([])

  function persist(): void {
    if (game.value !== null) activeDeps.repository.save(game.value)
    saveHistory(history.value)
    // Round-end screen hints live outside the GameState; persist them so
    // an F5 / PWA relaunch on the round-end screen keeps all the detail.
    saveRoundSummary({
      lastRoundScores: lastRoundScores.value,
      lastRoundEnd: lastRoundEnd.value,
      lastEvent: lastEvent.value,
    })
  }

  function currentSession(): Session {
    if (game.value === null) {
      throw new Error('gameStore: no game in progress.')
    }
    return {
      game: game.value,
      history: history.value,
      lastEvent: lastEvent.value,
      lastDrawnCardId: lastDrawnCardId.value,
      lastRoundScores: lastRoundScores.value,
      lastRoundEnd: lastRoundEnd.value,
    }
  }

  /** Show a new session and save it. */
  function commit(session: Session): void {
    game.value = session.game
    history.value = session.history
    lastEvent.value = session.lastEvent
    lastDrawnCardId.value = session.lastDrawnCardId
    lastRoundScores.value = session.lastRoundScores
    lastRoundEnd.value = session.lastRoundEnd
    persist()
  }

  // ----- actions ---------------------------------------------------

  /** Hydrate from the persistence layer. Returns whether a game was found. */
  function loadFromStorage(): boolean {
    const saved = activeDeps.repository.load()
    if (saved === null) return false
    game.value = saved
    history.value = loadHistory()
    botSeats.value = loadBotSeats()
    // Restore the round-end screen hints so a reload keeps the +pts,
    // the final hands and the reason banner intact.
    const summary = loadRoundSummary()
    lastRoundScores.value = summary?.lastRoundScores ?? null
    lastRoundEnd.value = summary?.lastRoundEnd ?? null
    lastEvent.value = summary?.lastEvent ?? null
    return true
  }

  /** A new game; `bots` are the seats the robots play (none by default). */
  function newGame(pseudos: readonly string[], bots: readonly number[] = []): void {
    botSeats.value = [...bots]
    saveBotSeats(bots)
    commit(createSession({ random: activeDeps.random }, pseudos))
  }

  function draw(): void {
    commit(sessionDraw({ random: activeDeps.random }, currentSession()))
  }

  function stay(): void {
    commit(sessionStay({}, currentSession()))
  }

  function resolve(targetIndex: number | null): void {
    commit(sessionResolve({}, currentSession(), targetIndex))
  }

  function startNextRound(): void {
    commit(sessionStartNextRound({}, currentSession()))
  }

  function reset(): void {
    activeDeps.repository.clear()
    clearHistory()
    clearRoundSummary()
    clearBotSeats()
    botSeats.value = []
    game.value = null
    lastDrawnCardId.value = null
    lastEvent.value = null
    lastRoundScores.value = null
    lastRoundEnd.value = null
    history.value = []
  }

  function dismissEvent(): void {
    lastEvent.value = null
    // Persist the dismissal so the banner does not reappear on reload.
    persist()
  }

  // ----- getters ---------------------------------------------------

  const phase = computed(() => game.value?.phase ?? null)
  const isInRound = computed(() => game.value?.phase === 'in-round')
  const isBetweenRounds = computed(() => game.value?.phase === 'between-rounds')
  const isFinished = computed(() => game.value?.phase === 'finished')
  const pendingAction = computed(() => game.value?.pendingAction ?? null)

  return {
    game,
    lastDrawnCardId,
    lastEvent,
    lastRoundScores,
    lastRoundEnd,
    history,
    botSeats,
    phase,
    isInRound,
    isBetweenRounds,
    isFinished,
    pendingAction,
    loadFromStorage,
    newGame,
    draw,
    stay,
    resolve,
    startNextRound,
    reset,
    dismissEvent,
  }
})

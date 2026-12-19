import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { VisibleGame } from '@/domain/entities/GameState'
import {
  isFlipThreeCard,
  isSecondChanceCard,
  type NumberCard,
  type SecondChanceCard,
} from '@/domain/entities/Card'
import { calculateRoundScore } from '@/domain/rules/score'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { createPlayerId } from '@/domain/value-objects/PlayerId'
import { useGameStore } from '@/presentation/stores/gameStore'
import type { HistoryEntry, PlayerHandSnapshot } from '@/presentation/stores/history'

/**
 * A full-screen animation played over the table for the big moments of a
 * round: the Stop card, a Seconde Chance drawn or used, the start of a
 * Trois à la suite, an elimination and a Flip 7.
 */
export type Splash =
  | { readonly kind: 'stop'; readonly pseudo: string; readonly points: number }
  | {
      readonly kind: 'second-chance'
      readonly pseudo: string
      /** The duplicate that was drawn (and discarded with the Seconde Chance). */
      readonly card: NumberCard
    }
  | {
      readonly kind: 'second-chance-gained'
      /** The player who drew the card. */
      readonly origin: string
      /** Who keeps it: the origin, another player, or nobody (discarded). */
      readonly target: string | null
      /**
       * The origin is no longer in the round (eg. eliminated during a Trois
       * à la suite, the Seconde Chance having been set aside): that is why
       * it goes to someone else, not because they already have one.
       */
      readonly originOut: boolean
      readonly card: SecondChanceCard
    }
  | { readonly kind: 'three'; readonly pseudo: string }
  | {
      readonly kind: 'bust'
      readonly pseudo: string
      /** The two identical number cards: the one on the row and the one drawn. */
      readonly cards: readonly [NumberCard, NumberCard]
    }
  | { readonly kind: 'flip7'; readonly pseudo: string; readonly cards: readonly NumberCard[] }

export type SplashKind = Splash['kind']

/**
 * How long each animation stays on screen: long enough to read the
 * caption calmly, the Seconde Chance ones (longer captions) the longest.
 * A countdown bar shows the time left and any tap (or Escape) skips it.
 */
export const SPLASH_DURATION_MS: Record<SplashKind, number> = {
  stop: 8000,
  'second-chance': 10000,
  'second-chance-gained': 10000,
  three: 8000,
  bust: 8000,
  flip7: 9000,
}

/**
 * When one action produces several of these moments (eg. a Stop card that
 * ends the round right after a Seconde Chance), only the strongest is shown.
 */
const PRIORITY: Record<SplashKind, number> = {
  flip7: 5,
  bust: 4,
  stop: 3,
  'second-chance': 2,
  three: 1,
  'second-chance-gained': 0,
}

/** A number card built from its value alone (the image only depends on it). */
function numberCard(value: NumberValue, key: string): NumberCard {
  return { id: createCardId(`splash-${key}-${value}`), kind: 'number', value }
}

/** Round score of a frozen player, from the snapshot taken when the Stop hit. */
function frozenPoints(hand: PlayerHandSnapshot): number {
  return calculateRoundScore({
    playerId: createPlayerId('splash'),
    numberCards: hand.numberCards,
    modifiers: hand.modifiers,
    secondChance: hand.secondChance,
    status: 'frozen',
  }).total
}

function bustCards(hand: PlayerHandSnapshot, value: NumberValue): [NumberCard, NumberCard] {
  const same = hand.numberCards.filter((card) => card.value === value)
  return [same[0] ?? numberCard(value, 'a'), same[1] ?? numberCard(value, 'b')]
}

/** Whether a player (by pseudo) is no longer in the current round. */
export type OutOfRound = (pseudo: string) => boolean

/** Map one journal entry to the animation it deserves, if any. */
function splashFromEntry(entry: HistoryEntry, isOutOfRound: OutOfRound): Splash | null {
  switch (entry.kind) {
    case 'flip7':
      return { kind: 'flip7', pseudo: entry.playerPseudo, cards: entry.hand.numberCards }
    case 'bust':
      return {
        kind: 'bust',
        pseudo: entry.playerPseudo,
        cards: bustCards(entry.hand, entry.duplicateValue),
      }
    case 'frozen':
      return { kind: 'stop', pseudo: entry.playerPseudo, points: frozenPoints(entry.hand) }
    case 'sc-save':
      return {
        kind: 'second-chance',
        pseudo: entry.playerPseudo,
        card: numberCard(entry.duplicateValue, 'drawn'),
      }
    case 'action-resolved':
      if (isFlipThreeCard(entry.card) && entry.targetPseudo !== null) {
        return { kind: 'three', pseudo: entry.targetPseudo }
      }
      if (isSecondChanceCard(entry.card)) {
        return {
          kind: 'second-chance-gained',
          origin: entry.originPseudo,
          target: entry.targetPseudo,
          originOut: isOutOfRound(entry.originPseudo),
          card: entry.card,
        }
      }
      return null
    default:
      return null
  }
}

/**
 * Pick the animation to play for a batch of new journal entries (everything
 * one user action appended), or `null` when nothing deserves one.
 */
export function splashFromEntries(
  entries: readonly HistoryEntry[],
  isOutOfRound: OutOfRound = () => false,
): Splash | null {
  let best: Splash | null = null
  for (const entry of entries) {
    const candidate = splashFromEntry(entry, isOutOfRound)
    if (candidate === null) continue
    if (best === null || PRIORITY[candidate.kind] > PRIORITY[best.kind]) best = candidate
  }
  return best
}

export interface EventSplashControls {
  readonly splash: Ref<Splash | null>
  readonly isPlaying: ComputedRef<boolean>
  readonly dismiss: () => void
}

/** The game whose journal is watched: the solo game, or an online one. */
export interface SplashSource {
  readonly game: () => Pick<VisibleGame, 'players' | 'round'> | null
  readonly history: () => readonly HistoryEntry[]
}

/** The solo game of this phone. */
function soloSource(): SplashSource {
  const store = useGameStore()
  return { game: () => store.game, history: () => store.history }
}

/**
 * Watch the game journal and expose the animation to play. Only entries
 * appended while the view is mounted trigger one: reloading the page does
 * not replay the last moment.
 */
export function useEventSplash(source: SplashSource = soloSource()): EventSplashControls {
  const splash = ref<Splash | null>(null)
  let seen = source.history().length

  const isOutOfRound: OutOfRound = (pseudo) => {
    const game = source.game()
    const index = game?.players.findIndex((p) => p.pseudo === pseudo) ?? -1
    const status = game?.round?.playerStates[index]?.status
    return status !== undefined && status !== 'active'
  }

  watch(
    () => source.history().length,
    (length) => {
      // The journal shrinks only when a new game starts: nothing to play.
      if (length < seen) {
        seen = length
        return
      }
      const fresh = source.history().slice(seen)
      seen = length
      const next = splashFromEntries(fresh, isOutOfRound)
      if (next !== null) splash.value = next
    },
  )

  return {
    splash,
    isPlaying: computed(() => splash.value !== null),
    dismiss: () => {
      splash.value = null
    },
  }
}

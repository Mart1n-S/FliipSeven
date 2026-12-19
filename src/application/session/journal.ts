/**
 * The game journal: what happened, in order, with a snapshot of the rows
 * involved. Pure data, shared by the solo store (persisted in the browser)
 * and the multiplayer server (sent to every phone).
 */
import type {
  ActionCard,
  Card,
  ModifierCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import type { NumberValue } from '@/domain/value-objects/NumberValue'

/** Snapshot of a player's row at the moment a status change happened. */
export interface PlayerHandSnapshot {
  readonly numberCards: readonly NumberCard[]
  readonly modifiers: readonly ModifierCard[]
  readonly secondChance: SecondChanceCard | null
}

export function snapshotHand(state: PlayerRoundState): PlayerHandSnapshot {
  return {
    numberCards: [...state.numberCards],
    modifiers: [...state.modifiers],
    secondChance: state.secondChance,
  }
}

/**
 * Single entry of the game journal.
 *
 * The journal is append-only and grows across rounds until the user
 * starts a new game (or explicitly clears it). It is meant for
 * dispute resolution: every transition that changes the visible
 * state of the table is captured here with a UTC ISO timestamp.
 *
 * Status-change entries (bust / stay / flip7 / frozen = hit by a Stop card) carry a
 * {@link PlayerHandSnapshot} so the panel can show the player's full
 * row exactly as it was at that moment - useful when the user wants
 * to double-check why a player was eliminated.
 */
export type HistoryEntry =
  | {
      readonly kind: 'round-start'
      readonly roundNumber: number
      readonly dealerPseudo: string
      readonly timestamp: string
    }
  | {
      readonly kind: 'deal'
      readonly playerPseudo: string
      readonly card: Card
      readonly timestamp: string
    }
  | {
      readonly kind: 'draw'
      readonly playerPseudo: string
      readonly card: Card
      readonly forced: boolean
      readonly timestamp: string
    }
  | {
      readonly kind: 'bust'
      readonly playerPseudo: string
      readonly duplicateValue: NumberValue
      readonly hand: PlayerHandSnapshot
      readonly timestamp: string
    }
  | {
      readonly kind: 'flip7'
      readonly playerPseudo: string
      readonly hand: PlayerHandSnapshot
      readonly roundScore: number
      readonly timestamp: string
    }
  | {
      readonly kind: 'sc-save'
      readonly playerPseudo: string
      readonly duplicateValue: NumberValue
      readonly timestamp: string
    }
  | {
      readonly kind: 'stay'
      readonly playerPseudo: string
      readonly roundScore: number
      readonly hand: PlayerHandSnapshot
      readonly timestamp: string
    }
  | {
      readonly kind: 'frozen'
      readonly playerPseudo: string
      readonly hand: PlayerHandSnapshot
      readonly timestamp: string
    }
  | {
      readonly kind: 'action-resolved'
      readonly card: ActionCard
      readonly originPseudo: string
      readonly targetPseudo: string | null
      readonly timestamp: string
    }
  | {
      readonly kind: 'round-end'
      readonly roundNumber: number
      readonly scores: ReadonlyArray<{
        readonly pseudo: string
        readonly delta: number
        readonly total: number
      }>
      readonly timestamp: string
    }
  | {
      readonly kind: 'game-finished'
      readonly winnerPseudo: string
      readonly timestamp: string
    }
  | {
      // Leaders tied at or above the win threshold: one more round is
      // played with every player to break the tie.
      readonly kind: 'tie-break'
      readonly pseudos: readonly string[]
      readonly score: number
      readonly timestamp: string
    }
  | {
      // Deck and discard both empty (all cards on rows): the round was
      // force-ended with every active player keeping their points.
      readonly kind: 'deck-empty'
      readonly timestamp: string
    }
  | {
      // Online play: a player left the game for good, with their cards
      // and their score.
      readonly kind: 'player-left'
      readonly playerPseudo: string
      readonly timestamp: string
    }
  | {
      // Online play: the player the game waited for ran out of time.
      readonly kind: 'timeout'
      readonly playerPseudo: string
      readonly outcome: TimeoutOutcome
      /** The special card the player had to give (`took` and `gave`). */
      readonly card: ActionCard | null
      /** Who received it (`took`: the player; `gave`: someone else). */
      readonly targetPseudo: string | null
      readonly timestamp: string
    }
  | {
      // Online play: away since running out of time twice in a row, the
      // player sits this round out.
      readonly kind: 'paused'
      readonly playerPseudo: string
      readonly timestamp: string
    }

/**
 * What a timeout did. On their turn the player draws a card for them
 * (`drew`), or stops with their points after running out of time twice
 * in a row (`stayed`). The special card they had to give goes to them
 * (`took`), or to the next player who can receive it when they cannot
 * (`gave`).
 */
export type TimeoutOutcome = 'drew' | 'stayed' | 'took' | 'gave'

export function nowIso(): string {
  return new Date().toISOString()
}

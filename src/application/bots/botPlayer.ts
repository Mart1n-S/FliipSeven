import { isNumberCard, type Card } from '@/domain/entities/Card'
import type { VisibleGame } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { createDeck } from '@/domain/deck/createDeck'
import { WIN_THRESHOLD } from '@/domain/rules/game'
import { calculateRoundScore } from '@/domain/rules/score'
import { getModifierEffect } from '@/domain/value-objects/ModifierKind'
import { currentTurn } from '@/application/session/turn'

/*
 * A robot player, for a game against the phone.
 *
 * It plays fair: it is only given the table (`VisibleGame`, the game
 * without its deck nor its discard pile), what any player sees. It never
 * knows the next card. It counts, as an attentive player would: the cards
 * it has not seen are the whole deck minus those on the table, and from
 * them it reckons its chances of drawing a number it already has.
 */

/** What a robot does on its move. */
export type BotMove =
  | { readonly kind: 'draw' }
  | { readonly kind: 'stay' }
  /** Give the special card it drew to this seat. */
  | { readonly kind: 'resolve'; readonly target: number }

/** What a spare Seconde Chance is worth to its owner, in points: losing it to a duplicate costs that much. */
const SECOND_CHANCE_VALUE = 5
const FLIP7_BONUS = 15
const FLIP7_CARDS = 7
/** Stopping yourself makes sense once there is this much at stake... */
const SELF_FREEZE_POINTS = 15
/** ...and this much risk on the next card. */
const SELF_FREEZE_RISK = 0.3

const FULL_DECK: readonly Card[] = createDeck()

/**
 * The move of the robot at `seat`, or `null` when the game does not wait
 * for it (another player's turn, the deal, between rounds...).
 */
export function botMove(game: VisibleGame, seat: number): BotMove | null {
  const turn = currentTurn(game)
  switch (turn.kind) {
    case 'decide':
      if (turn.seat !== seat) return null
      return { kind: wantsToDraw(game, seat) ? 'draw' : 'stay' }
    case 'choose':
      if (turn.seat !== seat) return null
      return { kind: 'resolve', target: chooseTarget(game, seat, turn.targets) }
    case 'auto':
      // A Trois à la suite: its target takes every card, by pressing
      // « Piocher ». During the deal, the dealer hands them out by itself.
      return turn.step.kind === 'forced-draw' &&
        game.forcedDraws?.targetIndex === seat &&
        (game.dealQueue === null || game.dealQueue.length === 0)
        ? { kind: 'draw' }
        : null
    case 'none':
      return null
  }
}

/** The cards this robot has not seen: the whole deck minus the table. */
export function unseenCards(game: VisibleGame): readonly Card[] {
  const seen = new Set<string>()
  for (const state of game.round?.playerStates ?? []) {
    for (const card of [...state.numberCards, ...state.modifiers]) seen.add(card.id)
    if (state.secondChance !== null) seen.add(state.secondChance.id)
  }
  if (game.pendingAction !== null) seen.add(game.pendingAction.card.id)
  for (const queued of game.actionQueue) seen.add(queued.card.id)
  return FULL_DECK.filter((card) => !seen.has(card.id))
}

/**
 * How likely the next card is a number this player already has. A
 * player holding a Seconde Chance does not bust on it, but loses it.
 */
export function bustChance(state: PlayerRoundState, unseen: readonly Card[]): number {
  if (unseen.length === 0) return 0
  const held = new Set(state.numberCards.map((card) => card.value))
  const duplicates = unseen.filter((card) => isNumberCard(card) && held.has(card.value)).length
  return duplicates / unseen.length
}

/** Draw when a card is worth more, on average, than what it risks. */
function wantsToDraw(game: VisibleGame, seat: number): boolean {
  const state = game.round?.playerStates[seat]
  const player = game.players[seat]
  if (state === undefined || player === undefined) return false
  if (state.numberCards.length === 0) return true

  const unseen = unseenCards(game)
  const banked = calculateRoundScore(state).total
  // Already the winner with what is on the table: no reason to risk it.
  const mine = player.totalScore + banked
  const best = Math.max(
    ...game.players.map((other, index) =>
      index === seat ? 0 : other.totalScore + roundPoints(game, index),
    ),
  )
  if (mine >= WIN_THRESHOLD && mine > best) return false

  const risk = bustChance(state, unseen)
  const loss = state.secondChance === null ? banked : SECOND_CHANCE_VALUE
  return (1 - risk) * expectedGain(state, unseen) > risk * loss
}

/** What a card that does not bust adds, on average. */
function expectedGain(state: PlayerRoundState, unseen: readonly Card[]): number {
  const held = new Set(state.numberCards.map((card) => card.value))
  const safe = unseen.filter((card) => !(isNumberCard(card) && held.has(card.value)))
  if (safe.length === 0) return 0
  const numberSum = state.numberCards.reduce((sum, card) => sum + card.value, 0)
  const completesFlip7 = state.numberCards.length === FLIP7_CARDS - 1
  const total = safe.reduce((sum, card) => {
    if (card.kind === 'number') return sum + card.value + (completesFlip7 ? FLIP7_BONUS : 0)
    if (card.kind === 'modifier') {
      const effect = getModifierEffect(card.modifier)
      return sum + (effect.kind === 'add' ? effect.amount : numberSum * (effect.factor - 1))
    }
    // A special card: as often good as bad for whoever draws it.
    return sum
  }, 0)
  return total / safe.length
}

function roundPoints(game: VisibleGame, seat: number): number {
  const state = game.round?.playerStates[seat]
  return state === undefined ? 0 : calculateRoundScore(state).total
}

/** Who gets the special card: the choice a careful player would make. */
function chooseTarget(game: VisibleGame, seat: number, targets: readonly number[]): number {
  const card = game.pendingAction?.card
  const others = targets.filter((target) => target !== seat)
  const fallback = targets[0] ?? seat
  if (card === undefined || card.kind !== 'action') return fallback
  const unseen = unseenCards(game)
  const total = (index: number) => game.players[index]?.totalScore ?? 0
  const state = (index: number) => game.round?.playerStates[index]

  switch (card.action) {
    case 'freeze': {
      // Stop yourself to keep a good round that is getting risky...
      const mine = state(seat)
      if (
        targets.includes(seat) &&
        mine !== undefined &&
        roundPoints(game, seat) >= SELF_FREEZE_POINTS &&
        mine.secondChance === null &&
        bustChance(mine, unseen) >= SELF_FREEZE_RISK
      ) {
        return seat
      }
      // ...or cut short the leader who has banked the least this round.
      return best(others, (index) => total(index) - 3 * roundPoints(game, index)) ?? fallback
    }
    case 'flip-three':
      // Three cards hurt most whoever has the most to lose.
      return (
        best(others, (index) => {
          const other = state(index)
          const risk = other === undefined ? 0 : bustChance(other, unseen)
          return risk * roundPoints(game, index) + 0.1 * total(index)
        }) ?? fallback
      )
    case 'second-chance':
      // A gift: to whoever is furthest from winning.
      return best(others, (index) => -total(index)) ?? fallback
  }
}

/** The candidate with the highest score; the first one on a tie. */
function best(candidates: readonly number[], score: (index: number) => number): number | null {
  let chosen: number | null = null
  let top = Number.NEGATIVE_INFINITY
  for (const candidate of candidates) {
    const value = score(candidate)
    if (value > top) {
      top = value
      chosen = candidate
    }
  }
  return chosen
}

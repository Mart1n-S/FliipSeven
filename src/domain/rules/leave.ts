import type { Card } from '@/domain/entities/Card'
import type { GameState, PendingActionContext, QueuedAction } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { nextActivePlayerIndex, type RoundState } from '@/domain/entities/RoundState'
import { advanceDealQueueIfIdle } from '@/domain/rules/deal'
import { hasSingleWinner, MIN_PLAYERS } from '@/domain/rules/game'

/**
 * A player leaves the game for good (online play: they quit the room).
 *
 * The rule book has no rule for this, so the app sets its own:
 * - their cards go to the discard pile, and their total score leaves
 *   with them;
 * - if it was their turn, the next player still in the round plays;
 * - a special card they still had to give (Stop, Trois à la suite,
 *   Seconde Chance) is discarded, as when their time runs out; a Trois à
 *   la suite they were receiving stops there;
 * - if they were the dealer, the next seat deals the next round;
 * - when a single player is left, the game ends and that player wins.
 *   Between rounds, a tie-break that only waited for them ends too.
 *
 * Every card stays in the game: deck + discard + table is unchanged.
 * Ending the round when nobody is left in it is the caller's job, as
 * after a draw.
 *
 * @throws if the game is over or the index is not a seat.
 */
export function removePlayer(game: GameState, index: number): GameState {
  if (game.phase === 'finished') {
    throw new Error('removePlayer: the game is already over.')
  }
  if (!Number.isInteger(index) || index < 0 || index >= game.players.length) {
    throw new Error(`removePlayer: invalid player index ${index}.`)
  }

  const players = without(game.players, index)
  const base: GameState = {
    ...game,
    players,
    dealerIndex: nextDealerIndex(game, index, players.length),
  }
  const after = game.round === null ? base : leaveRound(base, game, game.round, index)

  if (players.length < MIN_PLAYERS) return finish(after)
  if (after.phase === 'between-rounds' && hasSingleWinner(players)) {
    return { ...after, phase: 'finished' }
  }
  return after
}

/**
 * Who deals once the player at `index` is gone. During a round the
 * dealer slot is kept on the seat before them, so that the usual rotation
 * at the end of the round hands the deck to the seat after them, and the
 * deal still starts from that seat. Between rounds the dealer index
 * already names the next dealer: the seat after them takes over.
 */
function nextDealerIndex(game: GameState, index: number, count: number): number {
  if (index < game.dealerIndex) return game.dealerIndex - 1
  if (index === game.dealerIndex && game.round !== null) return (index - 1 + count) % count
  return game.dealerIndex % count
}

/** Take the player at `index` out of the round in progress. */
function leaveRound(base: GameState, game: GameState, round: RoundState, index: number): GameState {
  const shift = (i: number): number => (i > index ? i - 1 : i)
  const discarded: Card[] = [...cardsOnRow(round.playerStates[index] as PlayerRoundState)]

  let pendingAction: PendingActionContext | null = null
  if (game.pendingAction !== null) {
    if (game.pendingAction.originIndex === index) discarded.push(game.pendingAction.card)
    else
      pendingAction = { ...game.pendingAction, originIndex: shift(game.pendingAction.originIndex) }
  }

  const actionQueue: QueuedAction[] = []
  for (const queued of game.actionQueue) {
    if (queued.originIndex === index) discarded.push(queued.card)
    else actionQueue.push({ ...queued, originIndex: shift(queued.originIndex) })
  }

  const forced = game.forcedDraws
  const forcedDraws =
    forced === null || forced.targetIndex === index
      ? null
      : { ...forced, targetIndex: shift(forced.targetIndex) }

  // With nothing left in flight, the next queued special card comes up,
  // as after a resolved action.
  const head = actionQueue[0]
  if (pendingAction === null && forcedDraws === null && head !== undefined) {
    pendingAction = { card: head.card, originIndex: head.originIndex }
    actionQueue.shift()
  }

  const playerStates = without(round.playerStates, index)
  const idle = pendingAction === null && forcedDraws === null
  const activePlayerIndex =
    round.activePlayerIndex === index
      ? firstActiveFrom(playerStates, index % playerStates.length)
      : shift(round.activePlayerIndex)
  const newRound = { playerStates, activePlayerIndex }

  const deal = nextDealQueue(game, index, shift, { pendingAction, forcedDraws })

  const left: GameState = {
    ...base,
    discard: [...game.discard, ...discarded],
    round: idle ? withActiveSeat(newRound) : newRound,
    pendingAction,
    forcedDraws,
    actionQueue,
    dealQueue: deal.queue,
  }
  return deal.advance ? advanceDealQueueIfIdle(left) : left
}

/**
 * The deal queue without the player at `index`.
 *
 * Its head is the player being dealt to: while the chain of special
 * cards started by their card is in flight it stays, then
 * `advanceDealQueueIfIdle` pops it. When the leaver is that head, a
 * stand-in takes the slot (the player still acting, if any) so that the
 * next pop does not skip a player who has not been dealt to yet.
 */
function nextDealQueue(
  game: GameState,
  index: number,
  shift: (i: number) => number,
  inFlight: Pick<GameState, 'pendingAction' | 'forcedDraws'>,
): { queue: readonly number[] | null; advance: boolean } {
  if (game.dealQueue === null) return { queue: null, advance: false }

  const rest = game.dealQueue.filter((i) => i !== index).map(shift)
  const idle = inFlight.pendingAction === null && inFlight.forcedDraws === null
  if (game.dealQueue[0] === index) {
    const standIn = inFlight.forcedDraws?.targetIndex ?? inFlight.pendingAction?.originIndex ?? 0
    return { queue: [standIn, ...rest], advance: true }
  }
  const wasBusy = game.pendingAction !== null || game.forcedDraws !== null
  return { queue: rest, advance: wasBusy && idle }
}

/** A single player is left: the game ends and every card goes to the discard pile. */
function finish(game: GameState): GameState {
  const onTable: Card[] = (game.round?.playerStates ?? []).flatMap(cardsOnRow)
  if (game.pendingAction !== null) onTable.push(game.pendingAction.card)
  for (const queued of game.actionQueue) onTable.push(queued.card)
  return {
    ...game,
    discard: [...game.discard, ...onTable],
    round: null,
    phase: 'finished',
    pendingAction: null,
    forcedDraws: null,
    actionQueue: [],
    dealQueue: null,
  }
}

function cardsOnRow(state: PlayerRoundState): Card[] {
  const cards: Card[] = [...state.numberCards, ...state.modifiers]
  if (state.secondChance !== null) cards.push(state.secondChance)
  return cards
}

/** The first seat still in the round, from `start` included. */
function firstActiveFrom(states: readonly PlayerRoundState[], start: number): number {
  for (let offset = 0; offset < states.length; offset += 1) {
    const idx = (start + offset) % states.length
    if (states[idx]?.status === 'active') return idx
  }
  return start
}

/** Nothing in flight: the turn must sit with a player still in the round. */
function withActiveSeat(round: RoundState): RoundState {
  if (round.playerStates[round.activePlayerIndex]?.status === 'active') return round
  const next = nextActivePlayerIndex(round, round.activePlayerIndex)
  return next === null ? round : { ...round, activePlayerIndex: next }
}

function without<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, i) => i !== index)
}

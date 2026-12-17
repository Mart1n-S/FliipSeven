import { shuffle } from '@/domain/deck/shuffle'
import { isModifierCard, isNumberCard, type Card } from '@/domain/entities/Card'
import type {
  ForcedDrawsContext,
  GameState,
  PendingActionContext,
  QueuedAction,
} from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { nextActivePlayerIndex, type RoundState } from '@/domain/entities/RoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { advanceDealQueueIfIdle } from '@/domain/rules/deal'
import { drawModifier, drawNumberCard } from '@/domain/rules/draw'

export interface DrawCardDeps {
  readonly random: RandomProvider
}

/** Intermediate result of applying a single drawn card to a target. */
interface CardApplication {
  readonly updatedTargetState: PlayerRoundState
  readonly discardAdditions: readonly Card[]
  readonly queueAddition: QueuedAction | null
  readonly immediatePendingAction: PendingActionContext | null
}

/** Result of advancing the forced-draws progression after one draw. */
interface ForcedProgression {
  readonly newForcedDraws: ForcedDrawsContext | null
  readonly newPendingAction: PendingActionContext | null
  readonly newActionQueue: readonly QueuedAction[]
}

/** Result of {@link drawCardWithResult}: the new state + the card that was drawn. */
export interface DrawOutcome {
  readonly game: GameState
  /**
   * The card that was flipped, or `null` when no card was drawn (deck
   * and discard both empty, or a stale Flip Three sequence was closed).
   * Exposed so callers do not have to guess it from `deck[0]`, which is
   * wrong whenever the discard pile gets reshuffled during the draw.
   */
  readonly drawnCard: Card | null
}

/**
 * Apply a single card draw. Same as {@link drawCardWithResult} but only
 * returns the new state.
 */
export function drawCard(deps: DrawCardDeps, game: GameState): GameState {
  return drawCardWithResult(deps, game).game
}

/**
 * Apply a single card draw.
 *
 * Target priority:
 *  1. `forcedDraws.targetIndex` (Trois à la suite sequence in progress)
 *  2. `dealQueue[0]` (initial deal phase at round start)
 *  3. `round.activePlayerIndex` (normal play)
 *
 * Behaviour by card kind:
 *  - Number  -> applied via the domain `drawNumberCard` rule (may bust,
 *               may trigger Second Chance, may reach Flip 7).
 *  - Modifier-> appended to the row.
 *  - Action  -> resolution is deferred:
 *      * during a Trois à la suite sequence: queued in `actionQueue`
 *        (it counts among the 3 cards but is applied afterwards).
 *      * otherwise: stored in `pendingAction` for the UI to ask the
 *        origin player to pick a target.
 *
 * Trois à la suite (Flip Three) sequence, per the official rules:
 * "Interrompez la distribution s'il saute ou réalise un Flip 7." The
 * sequence ends after the 3rd card, or as soon as the target busts or
 * reaches Flip 7. Special cards revealed during the sequence are then
 * resolved one by one; if the target busted, they still choose the
 * target ("ce joueur doit cibler un autre joueur encore dans la manche").
 *
 * Turn rotation: after a **normal-play** draw (i.e. not part of a
 * forced-draws sequence and not part of the initial deal), the active
 * player rotates to the next active seat. Forced draws and the
 * initial deal don't consume a play-phase turn. When a forced sequence
 * just ended and the active seat is no longer active (typical when
 * the active player drew on themselves and busted), we rotate so the
 * UI doesn't park on a busted player.
 *
 * After the draw + rotation logic, {@link advanceDealQueueIfIdle} is
 * called so the deal queue progresses to the next dealee as soon as
 * the current dealee's action chain settles.
 *
 * When the deck runs dry the discard pile is reshuffled in place
 * (Fisher-Yates via the injected `RandomProvider`); the cards on the
 * players' rows stay where they are.
 *
 * @throws if the game is not `in-round`, if `pendingAction` is already
 *         set, or if the target is not active.
 */
export function drawCardWithResult(deps: DrawCardDeps, game: GameState): DrawOutcome {
  if (game.phase !== 'in-round' || game.round === null) {
    throw new Error(`drawCard: game is not in a round (phase=${game.phase}).`)
  }
  if (game.pendingAction !== null) {
    throw new Error('drawCard: a pending action must be resolved first.')
  }

  const round = game.round

  // Safety net for games saved before the "interrupt on bust" fix: a
  // Trois à la suite sequence may still be open on a target that already
  // left the round. Close it (resolving any queued special card) instead
  // of dealing them more cards.
  if (game.forcedDraws !== null) {
    const forcedTarget = round.playerStates[game.forcedDraws.targetIndex]
    if (forcedTarget !== undefined && forcedTarget.status !== 'active') {
      return { game: closeForcedSequence(game, round), drawnCard: null }
    }
  }

  const wasInForcedDraws = game.forcedDraws !== null
  const wasInDealPhase = !wasInForcedDraws && game.dealQueue !== null && game.dealQueue.length > 0

  // No cards left anywhere (all 94 are on the rows): nobody can draw, so
  // the round is over. This is reachable at high player counts when many
  // rows hoard cards. Rather than crash, force every still-active player
  // to stay - they keep the points already in front of them.
  if (game.deck.length === 0 && game.discard.length === 0) {
    return { game: forceStayAllActive(game, round), drawnCard: null }
  }

  const targetIndex = pickTargetIndex(game, round)
  const targetState = resolveDrawTarget(round, targetIndex)

  const { deck: workingDeck, discard: workingDiscard } = ensureDeck(
    game.deck,
    game.discard,
    deps.random,
  )

  const card = workingDeck[0] as Card
  const newDeck = workingDeck.slice(1)

  const application = applyCardToTarget(card, targetState, targetIndex, wasInForcedDraws)

  const newPlayerStates = round.playerStates.map((s, i) =>
    i === targetIndex ? application.updatedTargetState : s,
  )

  const progression = advanceForcedDraws(game.forcedDraws, game.actionQueue, application)

  const intermediateRound: RoundState = { ...round, playerStates: newPlayerStates }
  const newRound = computeNewRound({
    round: intermediateRound,
    originalActiveIndex: round.activePlayerIndex,
    wasInForcedDraws,
    wasInDealPhase,
    forcedJustEnded: wasInForcedDraws && progression.newForcedDraws === null,
    hasPendingAction: progression.newPendingAction !== null,
  })

  const intermediateGame: GameState = {
    ...game,
    deck: newDeck,
    discard: [...workingDiscard, ...application.discardAdditions],
    round: newRound,
    pendingAction: progression.newPendingAction,
    actionQueue: progression.newActionQueue,
    forcedDraws: progression.newForcedDraws,
  }

  return { game: advanceDealQueueIfIdle(intermediateGame), drawnCard: card }
}

/**
 * Close a Trois à la suite sequence without drawing: promote the next
 * queued special card (if any) to `pendingAction`, otherwise hand the
 * turn to an active seat, then let the deal queue progress.
 */
function closeForcedSequence(game: GameState, round: RoundState): GameState {
  const head = game.actionQueue[0]
  const pendingAction: PendingActionContext | null =
    head === undefined ? null : { card: head.card, originIndex: head.originIndex }
  return advanceDealQueueIfIdle({
    ...game,
    forcedDraws: null,
    pendingAction,
    actionQueue: head === undefined ? game.actionQueue : game.actionQueue.slice(1),
    round: pendingAction === null ? ensureActiveSeat(round) : round,
  })
}

function resolveDrawTarget(round: RoundState, targetIndex: number): PlayerRoundState {
  const targetState = round.playerStates[targetIndex]
  if (targetState === undefined) {
    throw new Error(`drawCard: invalid target index ${targetIndex}.`)
  }
  if (targetState.status !== 'active') {
    throw new Error(
      `drawCard: target (${targetState.playerId}) is not active (status=${targetState.status}).`,
    )
  }
  return targetState
}

function ensureDeck(
  deck: readonly Card[],
  discard: readonly Card[],
  random: RandomProvider,
): { deck: readonly Card[]; discard: readonly Card[] } {
  if (deck.length > 0) return { deck, discard }
  if (discard.length === 0) {
    // Guarded against by the empty-deck check in `drawCard`; kept as a
    // defensive invariant so a future caller cannot silently misbehave.
    throw new Error('drawCard: deck and discard are both empty.')
  }
  return { deck: shuffle(discard, random), discard: [] }
}

/**
 * No card can be drawn (deck and discard both empty - every card is on a
 * row). Force every active player to stay so the round can settle via
 * `shouldEndRound`. Active players keep the points already on their row
 * (they did not bust); busted / frozen / stayed players are untouched.
 *
 * `forcedDraws` and `dealQueue` are cleared (no card can satisfy them).
 * `actionQueue` is intentionally left for `endRound` to discard so no
 * card is lost.
 */
function forceStayAllActive(game: GameState, round: RoundState): GameState {
  const playerStates = round.playerStates.map((s) =>
    s.status === 'active' ? { ...s, status: 'stayed' as const } : s,
  )
  return {
    ...game,
    round: { ...round, playerStates },
    forcedDraws: null,
    dealQueue: null,
  }
}

/**
 * Decide what happens to {@link card} given the (active) target:
 * Number / Modifier cards go through the domain rules, Action cards are
 * queued (Trois à la suite in progress) or set as pending.
 */
function applyCardToTarget(
  card: Card,
  targetState: PlayerRoundState,
  targetIndex: number,
  wasInForcedDraws: boolean,
): CardApplication {
  if (isNumberCard(card)) {
    const outcome = drawNumberCard(targetState, card)
    return {
      updatedTargetState: outcome.state,
      discardAdditions: outcome.discarded,
      queueAddition: null,
      immediatePendingAction: null,
    }
  }

  if (isModifierCard(card)) {
    const outcome = drawModifier(targetState, card)
    return {
      updatedTargetState: outcome.state,
      discardAdditions: outcome.discarded,
      queueAddition: null,
      immediatePendingAction: null,
    }
  }

  // Action card: defer resolution.
  return {
    updatedTargetState: targetState,
    discardAdditions: [],
    queueAddition: wasInForcedDraws ? { card, originIndex: targetIndex } : null,
    immediatePendingAction: wasInForcedDraws ? null : { card, originIndex: targetIndex },
  }
}

/**
 * Update the forced-draws progression after one card has been drawn.
 *
 * The sequence ends when ("Interrompez la distribution s'il saute ou
 * réalise un Flip 7"):
 *  - `remaining` falls to 0 (three cards have been drawn), or
 *  - the target busts (the remaining cards stay in the deck), or
 *  - the target reaches Flip 7 (the round is about to end).
 *
 * Once over, queued special cards are resolved one at a time, the busted
 * target (if any) still choosing who they apply to.
 */
function advanceForcedDraws(
  forced: ForcedDrawsContext | null,
  queue: readonly QueuedAction[],
  application: CardApplication,
): ForcedProgression {
  const baseQueue: readonly QueuedAction[] =
    application.queueAddition === null ? queue : [...queue, application.queueAddition]

  if (forced === null) {
    return {
      newForcedDraws: null,
      newPendingAction: application.immediatePendingAction,
      newActionQueue: baseQueue,
    }
  }

  const newRemaining = forced.remaining - 1
  const targetLeftRound = application.updatedTargetState.status !== 'active'
  const sequenceOver = newRemaining <= 0 || targetLeftRound

  if (!sequenceOver) {
    return {
      newForcedDraws: { ...forced, remaining: newRemaining },
      newPendingAction: application.immediatePendingAction,
      newActionQueue: baseQueue,
    }
  }

  // Sequence over - drain one queued action if any. Each queued
  // action carries its own `originIndex` (= the player whose sequence
  // produced it), so a Freeze queued during P2's sequence is still
  // resolved by P2 even after a sub-sequence has run.
  if (application.immediatePendingAction === null && baseQueue.length > 0) {
    const head = baseQueue[0] as QueuedAction
    return {
      newForcedDraws: null,
      newPendingAction: { card: head.card, originIndex: head.originIndex },
      newActionQueue: baseQueue.slice(1),
    }
  }

  return {
    newForcedDraws: null,
    newPendingAction: application.immediatePendingAction,
    newActionQueue: baseQueue,
  }
}

interface NewRoundInput {
  readonly round: RoundState
  readonly originalActiveIndex: number
  readonly wasInForcedDraws: boolean
  readonly wasInDealPhase: boolean
  readonly forcedJustEnded: boolean
  readonly hasPendingAction: boolean
}

/**
 * Pick the active-player rotation rule for the new round state.
 *
 * - Forced draws / deal phase: keep the active seat as-is, UNLESS the
 *   forced sequence just ended with no queued action AND the active
 *   seat is no longer active (rotate to the next active seat).
 * - Normal play: rotate to the next active seat.
 */
function computeNewRound(input: NewRoundInput): RoundState {
  if (input.wasInDealPhase) return input.round
  if (input.wasInForcedDraws) {
    if (input.forcedJustEnded && !input.hasPendingAction) {
      return ensureActiveSeat(input.round)
    }
    return input.round
  }
  return withAdvancedActive(input.round, input.originalActiveIndex)
}

/**
 * Hand the turn to the next active seat after a normal-play draw.
 * Returns the same round when no other active player exists (the sole
 * remaining active keeps playing alone, per the rule book).
 */
function withAdvancedActive(round: RoundState, fromIndex: number): RoundState {
  const next = nextActivePlayerIndex(round, fromIndex)
  return { ...round, activePlayerIndex: next ?? fromIndex }
}

/**
 * If the current active seat is no longer active (typically because
 * they busted during a Flip Three they were the target of), rotate
 * to the next active seat.
 */
function ensureActiveSeat(round: RoundState): RoundState {
  const activeState = round.playerStates[round.activePlayerIndex]
  if (activeState === undefined || activeState.status === 'active') return round
  const next = nextActivePlayerIndex(round, round.activePlayerIndex)
  return { ...round, activePlayerIndex: next ?? round.activePlayerIndex }
}

/**
 * Pick the draw target according to priority: forced draws > deal
 * queue > active player.
 */
function pickTargetIndex(game: GameState, round: RoundState): number {
  if (game.forcedDraws !== null) return game.forcedDraws.targetIndex
  if (game.dealQueue !== null && game.dealQueue.length > 0) {
    return game.dealQueue[0] as number
  }
  return round.activePlayerIndex
}

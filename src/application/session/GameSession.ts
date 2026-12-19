import { drawCardWithResult } from '@/application/use-cases/drawCard'
import { endRound } from '@/application/use-cases/endRound'
import { resolveAction } from '@/application/use-cases/resolveAction'
import { startGame } from '@/application/use-cases/startGame'
import { stayPlayer } from '@/application/use-cases/stayPlayer'
import {
  nowIso,
  snapshotHand,
  type HistoryEntry,
  type PlayerHandSnapshot,
  type TimeoutOutcome,
} from '@/application/session/journal'
import { currentTurn } from '@/application/session/turn'
import {
  isActionCard,
  isNumberCard,
  isSecondChanceCard,
  type ActionCard,
  type Card,
  type NumberCard,
  type SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { shouldEndRound } from '@/domain/entities/RoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { getLeaders, getWinner, isTieBreakRound } from '@/domain/rules/game'
import { removePlayer } from '@/domain/rules/leave'
import { startRound } from '@/domain/rules/round'
import { calculateRoundScore } from '@/domain/rules/score'
import type { CardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

/**
 * Transient UI event surfaced after a transition (banner, round-end
 * reason). Cleared by the next action.
 */
export type GameEvent =
  | {
      kind: 'bust'
      playerIndex: number
      playerPseudo: string
      /** The number card that triggered the bust (= the drawn duplicate). */
      duplicateCard: NumberCard
    }
  | {
      kind: 'flip7'
      playerIndex: number
      playerPseudo: string
      /** The 7th unique number card that completed the row. */
      finalCard: NumberCard
    }
  | { kind: 'frozen'; playerIndex: number; playerPseudo: string }
  | {
      kind: 'second-chance-save'
      playerIndex: number
      playerPseudo: string
      /** The duplicate number card that the SC neutralised. */
      duplicateCard: NumberCard
      /** The Second Chance card that was consumed. */
      secondChanceCard: SecondChanceCard
    }
  | {
      kind: 'action-drawn'
      /** Index of the player who pulled the card from the deck. */
      playerIndex: number
      playerPseudo: string
      card: ActionCard
    }
  | { kind: 'round-ended'; roundNumber: number }
  | { kind: 'game-finished' }
  // Deck AND discard were both empty (all 94 cards are on rows): nobody
  // could draw, so the round was force-ended with everyone keeping their
  // points. Surfaced so this rare situation is not silent.
  | { kind: 'deck-empty' }
  // Online play: the player the game waited for ran out of time.
  | {
      kind: 'timeout'
      playerIndex: number
      playerPseudo: string
      outcome: TimeoutOutcome
      /** The special card the player had to give (`took` and `gave`). */
      card: ActionCard | null
      /** Who received it (`took`: the player; `gave`: someone else). */
      targetPseudo: string | null
    }

/**
 * Why the round that just ended came to a close. Surfaced at the top of
 * the round-end screen so the reason is not missed when the table churns
 * quickly (eg. the last active player busting). Flip 7 always wins as the
 * headline; otherwise we report the transition that emptied the table.
 */
export type RoundEndReason =
  | { kind: 'flip7'; pseudo: string }
  | { kind: 'bust'; pseudo: string; duplicateValue: NumberValue }
  | { kind: 'frozen'; pseudo: string }
  | { kind: 'deck-empty' }
  | { kind: 'all-stopped' }

/** One player's final row + outcome, captured the instant a round ends. */
export interface RoundEndPlayer {
  readonly pseudo: string
  readonly status: PlayerStatus
  readonly hand: PlayerHandSnapshot
  /** Points earned this round (0 when busted; a Stop card keeps the points). */
  readonly delta: number
}

export interface RoundEndSummary {
  readonly reason: RoundEndReason
  readonly players: readonly RoundEndPlayer[]
}

/**
 * A game plus everything the table shows about it: the journal, the
 * last event, the card just drawn and the round-end summary.
 *
 * Every function below takes a session and returns a new one, without
 * touching the previous one. The solo store keeps it in Pinia and the
 * browser; the multiplayer server keeps it in memory and sends it to
 * every phone. Both therefore play exactly the same game.
 */
export interface Session {
  readonly game: GameState
  /** Append-only journal, for dispute resolution and the animations. */
  readonly history: readonly HistoryEntry[]
  readonly lastEvent: GameEvent | null
  readonly lastDrawnCardId: CardId | null
  /** Per-player score earned in the round that just ended. Aligned on `game.players`. */
  readonly lastRoundScores: readonly number[] | null
  /** Snapshot of every player's final row + the reason the round ended. */
  readonly lastRoundEnd: RoundEndSummary | null
}

export interface SessionDeps {
  readonly random: RandomProvider
  /** Timestamp of journal entries (ISO 8601). Defaults to the clock. */
  readonly now?: () => string
}

/** Start a game: the first round is opened and logged. */
export function createSession(deps: SessionDeps, pseudos: readonly string[]): Session {
  const now = deps.now ?? nowIso
  const game = startGame({ random: deps.random }, { pseudos })
  const history: HistoryEntry[] = []
  if (game.round !== null) {
    history.push({
      kind: 'round-start',
      roundNumber: game.roundNumber,
      dealerPseudo: game.players[game.dealerIndex]?.pseudo ?? '',
      timestamp: now(),
    })
  }
  return {
    game,
    history,
    lastEvent: null,
    lastDrawnCardId: null,
    lastRoundScores: null,
    lastRoundEnd: null,
  }
}

/** Draw one card for whoever must receive it (Trois à la suite, deal, or turn). */
export function sessionDraw(deps: SessionDeps, session: Session): Session {
  const now = deps.now ?? nowIso
  const before = session.game
  // The use-case reports the card it actually flipped - reading
  // `before.deck[0]` would miss it whenever the discard pile gets
  // reshuffled during the draw (empty deck).
  const { game: after, drawnCard } = drawCardWithResult({ random: deps.random }, before)
  // Deck AND discard empty: drawCard force-ends the round instead of
  // dealing a card. Surface it explicitly (banner + journal) so it is
  // not a silent "everyone stopped".
  const deckExhausted =
    drawnCard === null && before.deck.length === 0 && before.discard.length === 0

  const next: Session = deckExhausted
    ? {
        ...session,
        game: after,
        lastDrawnCardId: null,
        lastEvent: { kind: 'deck-empty' },
        history: append(session.history, [{ kind: 'deck-empty', timestamp: now() }]),
      }
    : {
        ...session,
        game: after,
        lastDrawnCardId: drawnCard?.id ?? null,
        lastEvent: detectEventAfterDraw(before, after, drawnCard),
        history: append(session.history, buildDrawHistoryEntries(before, after, drawnCard, now)),
      }
  return endRoundIfReady(next, now)
}

/** The player whose turn it is stops and keeps the points on their row. */
export function sessionStay(deps: Pick<SessionDeps, 'now'>, session: Session): Session {
  const now = deps.now ?? nowIso
  const before = session.game
  const activeIdx = before.round?.activePlayerIndex ?? 0
  const activeState = before.round?.playerStates[activeIdx]
  const playerPseudo = before.players[activeIdx]?.pseudo ?? ''
  const roundScore = activeState !== undefined ? calculateRoundScore(activeState).total : 0

  const game = stayPlayer(before)
  const entries: HistoryEntry[] =
    activeState === undefined
      ? []
      : [
          {
            kind: 'stay',
            playerPseudo,
            roundScore,
            hand: snapshotHand(activeState),
            timestamp: now(),
          },
        ]
  return endRoundIfReady(
    {
      ...session,
      game,
      lastDrawnCardId: null,
      lastEvent: null,
      history: append(session.history, entries),
    },
    now,
  )
}

/** Apply the pending special card to the chosen target (`null` discards a Seconde Chance). */
export function sessionResolve(
  deps: Pick<SessionDeps, 'now'>,
  session: Session,
  targetIndex: number | null,
): Session {
  const now = deps.now ?? nowIso
  const before = session.game
  const pending = before.pendingAction

  const after = resolveAction(before, targetIndex)

  const entries: HistoryEntry[] = []
  if (pending !== null) {
    const originPseudo = before.players[pending.originIndex]?.pseudo ?? ''
    const targetPseudo = targetIndex !== null ? (before.players[targetIndex]?.pseudo ?? null) : null
    entries.push({
      kind: 'action-resolved',
      card: pending.card,
      originPseudo,
      targetPseudo,
      timestamp: now(),
    })

    // Surface a `frozen` snapshot when a Freeze just locked someone,
    // so the panel shows the row exactly as it was at the moment of
    // the freeze (useful for litige resolution).
    const frozenState = targetIndex !== null ? after.round?.playerStates[targetIndex] : undefined
    if (
      targetIndex !== null &&
      before.round?.playerStates[targetIndex]?.status === 'active' &&
      frozenState?.status === 'frozen'
    ) {
      entries.push({
        kind: 'frozen',
        playerPseudo: after.players[targetIndex]?.pseudo ?? '',
        hand: snapshotHand(frozenState),
        timestamp: now(),
      })
    }
  }

  return endRoundIfReady(
    {
      ...session,
      game: after,
      lastDrawnCardId: null,
      // Keep the banner (and round-end reason) on a Freeze that just locked
      // a player; clear it otherwise.
      lastEvent: detectFreezeEvent(before, after, targetIndex),
      history: append(session.history, entries),
    },
    now,
  )
}

/**
 * Open the next round (between rounds only). `paused` (online play): the
 * seats that sit it out, see {@link startRound}.
 */
export function sessionStartNextRound(
  deps: Pick<SessionDeps, 'now'>,
  session: Session,
  paused: readonly number[] = [],
): Session {
  const now = deps.now ?? nowIso
  const game = startRound(session.game, paused)
  const entries: HistoryEntry[] =
    game.round === null
      ? []
      : [
          {
            kind: 'round-start',
            roundNumber: game.roundNumber,
            dealerPseudo: game.players[game.dealerIndex]?.pseudo ?? '',
            timestamp: now(),
          },
          ...game.round.playerStates.flatMap((state, i): HistoryEntry[] =>
            state.status === 'paused'
              ? [{ kind: 'paused', playerPseudo: game.players[i]?.pseudo ?? '', timestamp: now() }]
              : [],
          ),
        ]
  return {
    ...session,
    game,
    lastDrawnCardId: null,
    lastEvent: null,
    lastRoundScores: null,
    lastRoundEnd: null,
    history: append(session.history, entries),
  }
}

/**
 * A player leaves the game for good (online play). The rules for it are
 * on {@link removePlayer}. Everything indexed by seat follows, and the
 * round ends if nobody is left in it.
 */
export function sessionRemovePlayer(
  deps: Pick<SessionDeps, 'now'>,
  session: Session,
  index: number,
): Session {
  const now = deps.now ?? nowIso
  const before = session.game
  const game = removePlayer(before, index)

  const entries: HistoryEntry[] = [
    { kind: 'player-left', playerPseudo: before.players[index]?.pseudo ?? '', timestamp: now() },
  ]
  const winner = getWinner(game)
  if (winner !== null) {
    entries.push({ kind: 'game-finished', winnerPseudo: winner.pseudo, timestamp: now() })
  }

  const roundEnd = session.lastRoundEnd
  return endRoundIfReady(
    {
      ...session,
      game,
      lastDrawnCardId: null,
      // Events name players by seat, and the seats just moved.
      lastEvent: game.phase === 'finished' ? { kind: 'game-finished' } : null,
      lastRoundScores: session.lastRoundScores?.filter((_, i) => i !== index) ?? null,
      lastRoundEnd:
        roundEnd === null
          ? null
          : { ...roundEnd, players: roundEnd.players.filter((_, i) => i !== index) },
      history: append(session.history, entries),
    },
    now,
  )
}

/**
 * Online play: timeouts in a row after which the player stops on their
 * turn, and sits the next rounds out while still away.
 */
export const TIMEOUTS_BEFORE_STOP = 2

/**
 * Online play: the player the game waits for ran out of time. Never to
 * their advantage, so that leaving and coming back dodges nothing:
 *
 *  - Drawing or stopping: a card is drawn for them. At their
 *    {@link TIMEOUTS_BEFORE_STOP}th timeout in a row they stop instead,
 *    keeping their points.
 *  - Choosing who receives a special card: it goes to them. When they
 *    cannot receive it (a Seconde Chance they already have, or they are
 *    out of the round), it goes to the next player in seat order who can.
 *
 * `timeoutsInARow`: the player's earlier timeouts, with no move of theirs
 * since. The session is returned as is when the game waits for nobody
 * (the server deals, or the round is over).
 */
export function sessionTimeout(
  deps: SessionDeps,
  session: Session,
  timeoutsInARow: number,
): Session {
  const now = deps.now ?? nowIso
  const game = session.game
  const turn = currentTurn(game)
  if (turn.kind !== 'decide' && turn.kind !== 'choose') return session

  const playerIndex = turn.seat
  const playerPseudo = game.players[playerIndex]?.pseudo ?? ''
  const target = turn.kind === 'choose' ? timeoutTarget(turn.targets, playerIndex, game) : null
  const outcome: TimeoutOutcome =
    turn.kind === 'choose'
      ? target === playerIndex
        ? 'took'
        : 'gave'
      : timeoutsInARow + 1 >= TIMEOUTS_BEFORE_STOP
        ? 'stayed'
        : 'drew'

  const card = turn.kind === 'choose' ? (game.pendingAction?.card ?? null) : null
  const targetPseudo = target === null ? null : (game.players[target]?.pseudo ?? null)
  const event: GameEvent = {
    kind: 'timeout',
    playerIndex,
    playerPseudo,
    outcome,
    card,
    targetPseudo,
  }
  const marked: Session = {
    ...session,
    history: append(session.history, [
      { kind: 'timeout', playerPseudo, outcome, card, targetPseudo, timestamp: now() },
    ]),
  }

  const next =
    outcome === 'drew'
      ? sessionDraw(deps, marked)
      : outcome === 'stayed'
        ? sessionStay(deps, marked)
        : sessionResolve(deps, marked, target)
  // The banner says why, unless the move brought its own news (a doublon,
  // a Stop card...) or ended the round (its own screen says it).
  return next.game.phase === 'in-round' && next.lastEvent === null
    ? { ...next, lastEvent: event }
    : next
}

// ----- internals -----------------------------------------------------

/**
 * Who receives the special card of a player out of time: the player, or
 * else the first player after them in seat order who can.
 */
function timeoutTarget(targets: readonly number[], origin: number, game: GameState): number {
  const n = game.players.length
  for (let step = 0; step < n; step += 1) {
    const seat = (origin + step) % n
    if (targets.includes(seat)) return seat
  }
  // `choose` always comes with at least two possible players.
  return targets[0] as number
}

/** Same array when nothing is added, so watchers on the journal stay quiet. */
function append(
  history: readonly HistoryEntry[],
  entries: readonly HistoryEntry[],
): readonly HistoryEntry[] {
  return entries.length === 0 ? history : [...history, ...entries]
}

/**
 * Close the round as soon as it is over (Flip 7, or nobody active):
 * fold the scores into the totals, snapshot the final rows and the reason,
 * and log the end of round, the winner or a tie-break.
 */
function endRoundIfReady(session: Session, now: () => string): Session {
  const current = session.game
  if (current.round === null || !shouldEndRound(current.round)) return session

  // Snapshot per-player round scores BEFORE they get folded into totals
  // so the RoundEndView can show the delta for each player.
  const deltas = current.round.playerStates.map((state) => calculateRoundScore(state).total)

  // Snapshot every final row + why the round ended, so the round-end
  // screen can show each player's cards and the headline reason without
  // forcing the user into the history panel.
  const pseudos = current.players.map((p) => p.pseudo)
  const lastRoundEnd: RoundEndSummary = {
    reason: computeRoundEndReason(current.round.playerStates, pseudos, session.lastEvent),
    players: current.round.playerStates.map((state, i) => ({
      pseudo: pseudos[i] ?? '',
      status: state.status,
      hand: snapshotHand(state),
      delta: deltas[i] ?? 0,
    })),
  }

  const scoresForHistory = current.players.map((player, i) => {
    const delta = deltas[i] ?? 0
    return { pseudo: player.pseudo, delta, total: player.totalScore + delta }
  })

  const next = endRound(current)
  const entries: HistoryEntry[] = [
    {
      kind: 'round-end',
      roundNumber: current.roundNumber,
      scores: scoresForHistory,
      timestamp: now(),
    },
  ]

  const winner = getWinner(next)
  if (winner !== null) {
    entries.push({ kind: 'game-finished', winnerPseudo: winner.pseudo, timestamp: now() })
  } else if (isTieBreakRound(next)) {
    // Leaders tied at or above the threshold: the rules require one more
    // round with every player ("Il ne peut y avoir qu'un seul vainqueur").
    const leaders = getLeaders(next.players)
    entries.push({
      kind: 'tie-break',
      pseudos: leaders.map((p) => p.pseudo),
      score: leaders[0]?.totalScore ?? 0,
      timestamp: now(),
    })
  }

  // Only set a generic round-ended / game-finished event if no more
  // specific draw event (bust / flip7 / action-drawn / sc-save) was
  // just emitted. The phase transition is driven by the game phase
  // anyway, the banner here is purely informational.
  const lastEvent: GameEvent | null =
    session.lastEvent ??
    (next.phase === 'finished'
      ? { kind: 'game-finished' }
      : { kind: 'round-ended', roundNumber: current.roundNumber })

  return {
    ...session,
    game: next,
    lastRoundScores: deltas,
    lastRoundEnd,
    lastEvent,
    history: append(session.history, entries),
  }
}

/**
 * Derive the round-end reason from the final player states, preferring
 * the transition that triggered the end (`triggeringEvent`) for the
 * "no active player left" cases.
 */
function computeRoundEndReason(
  states: readonly PlayerRoundState[],
  pseudos: readonly string[],
  triggeringEvent: GameEvent | null,
): RoundEndReason {
  if (triggeringEvent?.kind === 'deck-empty') return { kind: 'deck-empty' }

  const flip7Index = states.findIndex((s) => s.status === 'flip7')
  if (flip7Index >= 0) return { kind: 'flip7', pseudo: pseudos[flip7Index] ?? '' }

  if (triggeringEvent?.kind === 'bust') {
    return {
      kind: 'bust',
      pseudo: triggeringEvent.playerPseudo,
      duplicateValue: triggeringEvent.duplicateCard.value,
    }
  }
  if (triggeringEvent?.kind === 'frozen') {
    return { kind: 'frozen', pseudo: triggeringEvent.playerPseudo }
  }
  return { kind: 'all-stopped' }
}

/** Resolve the index of the player who just drew (priority forced > deal > active). */
function drawerIndex(before: GameState): number {
  if (before.forcedDraws !== null) return before.forcedDraws.targetIndex
  if (before.dealQueue !== null && before.dealQueue.length > 0) {
    return before.dealQueue[0] as number
  }
  return before.round?.activePlayerIndex ?? 0
}

/** Diff active player statuses to detect the most significant transition. */
function detectEventAfterDraw(
  before: GameState,
  after: GameState,
  drawnCard: Card | null,
): GameEvent | null {
  if (!before.round || !after.round) return null

  // Priority 1: Second Chance save (player would have busted otherwise).
  // Detected by a SC slot transitioning from filled to empty during a draw.
  for (let i = 0; i < after.round.playerStates.length; i += 1) {
    const prevSC = before.round.playerStates[i]?.secondChance ?? null
    const currSC = after.round.playerStates[i]?.secondChance ?? null
    if (prevSC !== null && currSC === null) {
      const newDiscards = after.discard.slice(before.discard.length)
      const duplicate = newDiscards.find(isNumberCard)
      const sc = newDiscards.find(isSecondChanceCard)
      if (duplicate && sc) {
        return {
          kind: 'second-chance-save',
          playerIndex: i,
          playerPseudo: after.players[i]?.pseudo ?? '',
          duplicateCard: duplicate,
          secondChanceCard: sc,
        }
      }
    }
  }

  // Priority 2: an Action card was drawn (with or without modal). Surfacing
  // it makes the sole-active-player auto-resolve path visible to the user.
  if (drawnCard !== null && isActionCard(drawnCard)) {
    const idx = drawerIndex(before)
    return {
      kind: 'action-drawn',
      playerIndex: idx,
      playerPseudo: after.players[idx]?.pseudo ?? '',
      card: drawnCard,
    }
  }

  // Priority 3: bust / flip7 status transitions.
  for (let i = 0; i < after.round.playerStates.length; i += 1) {
    const prev = before.round.playerStates[i]?.status
    const curr = after.round.playerStates[i]?.status
    if (prev === 'active' && curr === 'busted' && drawnCard !== null && isNumberCard(drawnCard)) {
      return {
        kind: 'bust',
        playerIndex: i,
        playerPseudo: after.players[i]?.pseudo ?? '',
        duplicateCard: drawnCard,
      }
    }
    if (prev === 'active' && curr === 'flip7' && drawnCard !== null && isNumberCard(drawnCard)) {
      return {
        kind: 'flip7',
        playerIndex: i,
        playerPseudo: after.players[i]?.pseudo ?? '',
        finalCard: drawnCard,
      }
    }
  }
  return null
}

/** Convert a draw transition into 1+ history entries (draw + outcome details). */
function buildDrawHistoryEntries(
  before: GameState,
  after: GameState,
  drawnCard: Card | null,
  now: () => string,
): HistoryEntry[] {
  if (drawnCard === null || !before.round || !after.round) return []

  const idx = drawerIndex(before)
  const drawerPseudo = after.players[idx]?.pseudo ?? ''
  const wasInForcedDraws = before.forcedDraws !== null
  const wasInDealPhase =
    !wasInForcedDraws && before.dealQueue !== null && before.dealQueue.length > 0

  const entries: HistoryEntry[] = []
  entries.push(
    wasInDealPhase
      ? { kind: 'deal', playerPseudo: drawerPseudo, card: drawnCard, timestamp: now() }
      : {
          kind: 'draw',
          playerPseudo: drawerPseudo,
          card: drawnCard,
          forced: wasInForcedDraws,
          timestamp: now(),
        },
  )

  for (let i = 0; i < after.round.playerStates.length; i += 1) {
    const prev = before.round.playerStates[i]
    const curr = after.round.playerStates[i]
    if (prev === undefined || curr === undefined) continue
    const pseudo = after.players[i]?.pseudo ?? ''

    if (prev.secondChance !== null && curr.secondChance === null && isNumberCard(drawnCard)) {
      entries.push({
        kind: 'sc-save',
        playerPseudo: pseudo,
        duplicateValue: drawnCard.value,
        timestamp: now(),
      })
      continue
    }
    if (prev.status === 'active' && curr.status === 'busted' && isNumberCard(drawnCard)) {
      entries.push({
        kind: 'bust',
        playerPseudo: pseudo,
        duplicateValue: drawnCard.value,
        hand: snapshotHand(curr),
        timestamp: now(),
      })
      continue
    }
    if (prev.status === 'active' && curr.status === 'flip7') {
      entries.push({
        kind: 'flip7',
        playerPseudo: pseudo,
        hand: snapshotHand(curr),
        roundScore: calculateRoundScore(curr).total,
        timestamp: now(),
      })
    }
  }

  return entries
}

/** A `frozen` event when a just-resolved Freeze locked the target, else null. */
function detectFreezeEvent(
  before: GameState,
  after: GameState,
  targetIndex: number | null,
): GameEvent | null {
  if (targetIndex === null || before.round === null || after.round === null) return null
  if (
    before.round.playerStates[targetIndex]?.status === 'active' &&
    after.round.playerStates[targetIndex]?.status === 'frozen'
  ) {
    return {
      kind: 'frozen',
      playerIndex: targetIndex,
      playerPseudo: after.players[targetIndex]?.pseudo ?? '',
    }
  }
  return null
}

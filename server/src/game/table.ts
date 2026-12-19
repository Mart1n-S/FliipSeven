import {
  sessionDraw,
  sessionResolve,
  sessionStay,
  type Session,
  type SessionDeps,
} from '@/application/session/GameSession'
import type { HistoryEntry } from '@/application/session/journal'
import { currentTurn, type Turn } from '@/application/session/turn'
import { isFlipThreeCard, isSecondChanceCard } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { HIGHLIGHT_MS, type ErrorCode } from '@/infrastructure/multiplayer/protocol'

/*
 * The table of an online game: what each player may do, and what the
 * server plays by itself, as the dealer would (who must play now is
 * `currentTurn`, shared with the phones).
 *
 * Plain functions over a session, without network nor timers, so every
 * rule is tested on its own. The players' phones only send intents
 * (draw, stop, give this card to that player); the server checks them here.
 */

/** What a player asks for. */
export type Move =
  | { readonly kind: 'draw' }
  | { readonly kind: 'stay' }
  | { readonly kind: 'resolve'; readonly target: number }

export type MoveResult =
  | { readonly ok: true; readonly session: Session }
  | { readonly ok: false; readonly error: ErrorCode }

/** The player at `seat` asks for `move`: applied if it is theirs to play and allowed. */
export function playMove(
  deps: SessionDeps,
  session: Session,
  seat: number,
  move: Move,
): MoveResult {
  const turn = currentTurn(session.game)
  const expected = move.kind === 'resolve' ? 'choose' : 'decide'
  if (turn.kind !== expected) {
    // Someone is playing something else: was it this player's to play at all?
    const theirs = (turn.kind === 'decide' || turn.kind === 'choose') && turn.seat === seat
    return { ok: false, error: theirs ? 'MOVE_NOT_ALLOWED' : turnError(turn) }
  }
  if (turn.seat !== seat) return { ok: false, error: 'NOT_YOUR_TURN' }

  switch (move.kind) {
    case 'draw':
      return { ok: true, session: sessionDraw(deps, session) }
    case 'stay':
      return { ok: true, session: sessionStay(deps, session) }
    case 'resolve':
      if (turn.kind !== 'choose' || !turn.targets.includes(move.target)) {
        return { ok: false, error: 'MOVE_NOT_ALLOWED' }
      }
      return { ok: true, session: sessionResolve(deps, session, move.target) }
  }
}

function turnError(turn: Turn): ErrorCode {
  return turn.kind === 'decide' || turn.kind === 'choose' ? 'NOT_YOUR_TURN' : 'MOVE_NOT_ALLOWED'
}

/** Play the step the server owes, if any. `null`: the game waits for a player. */
export function playAutoStep(deps: SessionDeps, session: Session): Session | null {
  const turn = currentTurn(session.game)
  if (turn.kind !== 'auto') return null
  const step = turn.step
  return step.kind === 'resolve'
    ? sessionResolve(deps, session, step.target)
    : sessionDraw(deps, session)
}

/** How long the server waits before each of its own steps (ms). */
export interface Pacing {
  /** Between two cards of the initial deal. */
  readonly dealMs: number
  /** Between two cards of a Trois à la suite. */
  readonly forcedDrawMs: number
  /** Before giving a card that has a single possible player. */
  readonly resolveMs: number
  /**
   * Added after a big moment (elimination, Flip 7, Stop, Seconde Chance,
   * Trois à la suite), so the animation it plays on every phone is seen
   * before the next card comes.
   */
  readonly highlightMs: number
}

export const DEFAULT_PACING: Pacing = {
  dealMs: 600,
  forcedDrawMs: 900,
  resolveMs: 900,
  highlightMs: HIGHLIGHT_MS,
}

/**
 * How long to wait before the server's next step, given the journal
 * entries the last change wrote. `null`: nothing for the server to play.
 */
export function autoStepDelay(
  game: GameState,
  fresh: readonly HistoryEntry[],
  pacing: Pacing,
): number | null {
  const turn = currentTurn(game)
  if (turn.kind !== 'auto') return null
  const base =
    turn.step.kind === 'deal'
      ? pacing.dealMs
      : turn.step.kind === 'forced-draw'
        ? pacing.forcedDrawMs
        : pacing.resolveMs
  return fresh.some(isBigMoment) ? base + pacing.highlightMs : base
}

/** The journal entries the phones play a full-screen animation for. */
export function isBigMoment(entry: HistoryEntry): boolean {
  switch (entry.kind) {
    case 'bust':
    case 'flip7':
    case 'frozen':
    case 'sc-save':
      return true
    case 'action-resolved':
      return isFlipThreeCard(entry.card) || isSecondChanceCard(entry.card)
    default:
      return false
  }
}

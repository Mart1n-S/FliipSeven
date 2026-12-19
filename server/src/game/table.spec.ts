// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createSession, type Session } from '@/application/session/GameSession'
import type { HistoryEntry } from '@/application/session/journal'
import type { Card, FlipThreeCard, FreezeCard, NumberCard } from '@/domain/entities/Card'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { currentTurn } from '@/application/session/turn'
import {
  autoStepDelay,
  DEFAULT_PACING,
  isBigMoment,
  playAutoStep,
  playMove,
  type Pacing,
} from './table'

const zero: RandomProvider = { nextInt: () => 0 }
const deps = { random: zero, now: () => '2026-12-19T10:00:00.000Z' }

const num = (value: NumberValue, id = `n${value}`): NumberCard => ({
  id: createCardId(id),
  kind: 'number',
  value,
})
const stop: FreezeCard = { id: createCardId('stop'), kind: 'action', action: 'freeze' }
const three: FlipThreeCard = { id: createCardId('three'), kind: 'action', action: 'flip-three' }

/** Léa, Tom and Zoé, the deal skipped, with known cards on top of the deck. */
function table(top: readonly Card[] = [], players = ['Léa', 'Tom', 'Zoé']): Session {
  const session = createSession(deps, players)
  const game = session.game
  return {
    ...session,
    game: {
      ...game,
      dealQueue: null,
      deck: [...top, ...game.deck],
      round: { ...game.round!, activePlayerIndex: 0 },
    },
  }
}

function moved(session: Session, seat: number, move: Parameters<typeof playMove>[3]): Session {
  const result = playMove(deps, session, seat, move)
  if (!result.ok) throw new Error(`move refused: ${result.error}`)
  return result.session
}

describe('online table: whose turn it is', () => {
  it('lets the server deal the first cards, one by one', () => {
    let session = createSession(deps, ['Léa', 'Tom'])
    expect(currentTurn(session.game)).toEqual({ kind: 'auto', step: { kind: 'deal' } })

    session = playAutoStep(deps, session)!
    session = playAutoStep(deps, session)!

    expect(session.history.filter((e) => e.kind === 'deal')).toHaveLength(2)
    expect(currentTurn(session.game).kind).not.toBe('auto')
  })

  it('waits for the active player to draw or stop', () => {
    const session = table()
    expect(currentTurn(session.game)).toEqual({ kind: 'decide', seat: 0 })
    expect(playAutoStep(deps, session)).toBeNull()
  })

  it('only lets the active player play, and the turn moves on after their card', () => {
    const session = table([num(5)])
    expect(playMove(deps, session, 1, { kind: 'draw' })).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    })

    const after = moved(session, 0, { kind: 'draw' })
    expect(after.game.round!.playerStates[0]!.numberCards.map((c) => c.value)).toEqual([5])
    expect(currentTurn(after.game)).toEqual({ kind: 'decide', seat: 1 })
    expect(moved(after, 1, { kind: 'stay' }).game.round!.playerStates[1]!.status).toBe('stayed')
  })

  it('asks the player who drew a special card to choose who gets it', () => {
    const drawn = moved(table([stop]), 0, { kind: 'draw' })
    expect(currentTurn(drawn.game)).toEqual({ kind: 'choose', seat: 0, targets: [0, 1, 2] })

    // Nobody else may choose, nor draw meanwhile.
    expect(playMove(deps, drawn, 1, { kind: 'resolve', target: 2 })).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    })
    expect(playMove(deps, drawn, 0, { kind: 'draw' })).toEqual({
      ok: false,
      error: 'MOVE_NOT_ALLOWED',
    })
    expect(playMove(deps, drawn, 1, { kind: 'draw' })).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    })

    const resolved = moved(drawn, 0, { kind: 'resolve', target: 2 })
    expect(resolved.game.round!.playerStates[2]!.status).toBe('frozen')
  })

  it('refuses a player who cannot receive the card', () => {
    let session = table([stop])
    session = {
      ...session,
      game: {
        ...session.game,
        round: {
          ...session.game.round!,
          playerStates: session.game.round!.playerStates.map((s, i) =>
            i === 2 ? { ...s, status: 'stayed' as const } : s,
          ),
        },
      },
    }
    const drawn = moved(session, 0, { kind: 'draw' })
    expect(playMove(deps, drawn, 0, { kind: 'resolve', target: 2 })).toEqual({
      ok: false,
      error: 'MOVE_NOT_ALLOWED',
    })
  })

  it('gives a card with a single possible player by itself', () => {
    // Two players, Tom has stopped: Léa's Stop can only be for her.
    let session = table([num(4), stop], ['Léa', 'Tom'])
    session = moved(session, 0, { kind: 'draw' })
    session = moved(session, 1, { kind: 'stay' })
    session = moved(session, 0, { kind: 'draw' })

    expect(currentTurn(session.game)).toEqual({
      kind: 'auto',
      step: { kind: 'resolve', target: 0 },
    })
    expect(playMove(deps, session, 0, { kind: 'resolve', target: 0 })).toEqual({
      ok: false,
      error: 'MOVE_NOT_ALLOWED',
    })
    const after = playAutoStep(deps, session)!
    expect(after.game.phase).toBe('between-rounds')
  })

  it('deals the three cards of a Trois à la suite by itself', () => {
    let session = moved(table([three, num(1), num(2), num(3)]), 0, { kind: 'draw' })
    session = moved(session, 0, { kind: 'resolve', target: 1 })
    expect(currentTurn(session.game)).toEqual({ kind: 'auto', step: { kind: 'forced-draw' } })
    // Nobody may draw or stop during it.
    expect(playMove(deps, session, 1, { kind: 'stay' })).toEqual({
      ok: false,
      error: 'MOVE_NOT_ALLOWED',
    })

    for (let i = 0; i < 3; i += 1) session = playAutoStep(deps, session)!

    expect(session.game.round!.playerStates[1]!.numberCards.map((c) => c.value)).toEqual([1, 2, 3])
    expect(currentTurn(session.game)).toEqual({ kind: 'decide', seat: 1 })
  })

  it('plays nothing between rounds or once the game is over', () => {
    const session = table()
    expect(currentTurn({ ...session.game, phase: 'between-rounds', round: null })).toEqual({
      kind: 'none',
    })
    expect(currentTurn({ ...session.game, phase: 'finished', round: null })).toEqual({
      kind: 'none',
    })
  })
})

describe('online table: pace of the server', () => {
  const pacing: Pacing = { dealMs: 1, forcedDrawMs: 2, resolveMs: 3, highlightMs: 100 }
  const bust: HistoryEntry = {
    kind: 'bust',
    playerPseudo: 'Tom',
    duplicateValue: 5,
    hand: { numberCards: [], modifiers: [], secondChance: null },
    timestamp: '',
  }

  it('waits for each step the time it is given, longer after a big moment', () => {
    const deal = createSession(deps, ['Léa', 'Tom']).game
    expect(autoStepDelay(deal, [], pacing)).toBe(1)
    expect(autoStepDelay(deal, [bust], pacing)).toBe(101)
    expect(autoStepDelay(table().game, [], pacing)).toBeNull()
  })

  it('plays an animation-length pause after the moments the phones animate', () => {
    expect(isBigMoment(bust)).toBe(true)
    expect(
      isBigMoment({
        kind: 'draw',
        playerPseudo: 'Léa',
        card: num(3),
        forced: false,
        timestamp: '',
      }),
    ).toBe(false)
    expect(
      isBigMoment({
        kind: 'action-resolved',
        card: three,
        originPseudo: 'Léa',
        targetPseudo: 'Tom',
        timestamp: '',
      }),
    ).toBe(true)
    // A Stop shows through the `frozen` entry that follows it.
    expect(
      isBigMoment({
        kind: 'action-resolved',
        card: stop,
        originPseudo: 'Léa',
        targetPseudo: 'Tom',
        timestamp: '',
      }),
    ).toBe(false)
    expect(DEFAULT_PACING.highlightMs).toBeGreaterThan(DEFAULT_PACING.dealMs)
  })
})

import { describe, expect, it } from 'vitest'
import {
  createSession,
  sessionDraw,
  sessionResolve,
  sessionStartNextRound,
  sessionStay,
  type Session,
} from '@/application/session/GameSession'
import type { Card, FreezeCard, NumberCard } from '@/domain/entities/Card'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'

/**
 * The session is what the multiplayer server will run: plain data in,
 * plain data out, no Vue, no browser. These tests drive it the way the
 * server will, with a fixed clock and a fixed random source.
 */

class ZeroRandom implements RandomProvider {
  nextInt(): number {
    return 0
  }
}

const deps = { random: new ZeroRandom(), now: () => '2026-12-19T10:00:00.000Z' }

const num = (value: NumberValue, id = `n${value}`): NumberCard => ({
  id: createCardId(id),
  kind: 'number',
  value,
})
const stop: FreezeCard = { id: createCardId('stop'), kind: 'action', action: 'freeze' }

/** Skip the automatic deal and stack known cards on top of the deck. */
function inPlay(session: Session, top: readonly Card[]): Session {
  return {
    ...session,
    game: { ...session.game, dealQueue: null, deck: [...top, ...session.game.deck] },
  }
}

describe('GameSession', () => {
  it('starts a game and logs the first round with its dealer', () => {
    const session = createSession(deps, ['Léa', 'Tom'])

    expect(session.game.phase).toBe('in-round')
    expect(session.game.players.map((p) => p.pseudo)).toEqual(['Léa', 'Tom'])
    expect(session.history).toEqual([
      {
        kind: 'round-start',
        roundNumber: 1,
        dealerPseudo: 'Léa',
        timestamp: '2026-12-19T10:00:00.000Z',
      },
    ])
    expect(session.lastEvent).toBeNull()
  })

  it('never changes the session it was given', () => {
    const start = inPlay(createSession(deps, ['Léa', 'Tom']), [num(5)])
    const frozen = JSON.stringify(start)

    const after = sessionDraw(deps, start)

    expect(JSON.stringify(start)).toBe(frozen)
    expect(after.history.length).toBe(start.history.length + 1)
  })

  it('draws a card, logs it and marks it as the card just drawn', () => {
    const start = inPlay(createSession(deps, ['Léa', 'Tom']), [num(5)])
    const active = start.game.round!.activePlayerIndex

    const after = sessionDraw(deps, start)

    expect(after.lastDrawnCardId).toBe('n5')
    expect(after.history.at(-1)).toMatchObject({ kind: 'draw', card: { value: 5 }, forced: false })
    expect(after.game.round!.playerStates[active]!.numberCards.map((c) => c.value)).toEqual([5])
  })

  it('reports the special card drawn, then logs who it was played on', () => {
    const start = inPlay(createSession(deps, ['Léa', 'Tom']), [stop])
    const drawer = start.game.round!.activePlayerIndex
    const other = 1 - drawer

    const drawn = sessionDraw(deps, start)
    expect(drawn.lastEvent).toMatchObject({ kind: 'action-drawn', card: { action: 'freeze' } })
    expect(drawn.game.pendingAction?.originIndex).toBe(drawer)

    const resolved = sessionResolve(deps, drawn, other)
    expect(resolved.lastEvent).toMatchObject({ kind: 'frozen', playerIndex: other })
    expect(resolved.history.slice(-2).map((e) => e.kind)).toEqual(['action-resolved', 'frozen'])
  })

  it('ends the round on its own once nobody is left, and opens the next one on request', () => {
    const start = inPlay(createSession(deps, ['Léa', 'Tom']), [num(8), num(3)])
    let session = sessionDraw(deps, start)
    session = sessionDraw(deps, session)
    session = sessionStay(deps, session)
    session = sessionStay(deps, session)

    expect(session.game.phase).toBe('between-rounds')
    expect(session.lastRoundEnd?.reason).toEqual({ kind: 'all-stopped' })
    expect([...(session.lastRoundScores ?? [])].sort()).toEqual([3, 8])
    expect(session.history.at(-1)).toMatchObject({ kind: 'round-end', roundNumber: 1 })

    const next = sessionStartNextRound(deps, session)
    expect(next.game.phase).toBe('in-round')
    expect(next.game.roundNumber).toBe(2)
    expect(next.lastRoundEnd).toBeNull()
    expect(next.history.at(-1)).toMatchObject({ kind: 'round-start', roundNumber: 2 })
  })

  it('refuses an action that the rules forbid, leaving the session as it was', () => {
    const start = createSession(deps, ['Léa', 'Tom'])
    // Stopping is not allowed while the initial deal is in progress.
    expect(() => sessionStay(deps, start)).toThrow(/initial deal/)
  })
})

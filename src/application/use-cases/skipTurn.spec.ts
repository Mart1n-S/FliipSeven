import { describe, expect, it } from 'vitest'
import { skipTurn } from '@/application/use-cases/skipTurn'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayerRoundState, type PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { createGame } from '@/domain/rules/game'
import { createCardId } from '@/domain/value-objects/CardId'
import { createPlayerId } from '@/domain/value-objects/PlayerId'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

function inProgressGame(statuses: readonly PlayerStatus[], activePlayerIndex = 0): GameState {
  const base = createGame(
    statuses.map((_, i) => `P${i + 1}`),
    [],
  )
  const playerStates: PlayerRoundState[] = statuses.map((status, i) => ({
    ...createPlayerRoundState(createPlayerId(`p${i + 1}`)),
    status,
  }))
  const players = base.players.map((p, i) => ({ ...p, id: playerStates[i]!.playerId }))
  return {
    ...base,
    players,
    phase: 'in-round',
    roundNumber: 1,
    round: { playerStates, activePlayerIndex },
  }
}

describe('skipTurn use case', () => {
  it('passes the turn to the next active player, the skipped one staying in', () => {
    const game = skipTurn(inProgressGame(['active', 'stayed', 'active'], 0))

    expect(game.round?.activePlayerIndex).toBe(2)
    expect(game.round?.playerStates.map((s) => s.status)).toEqual(['active', 'stayed', 'active'])
  })

  it('keeps the turn on a player alone in the round', () => {
    const game = skipTurn(inProgressGame(['stayed', 'active', 'busted'], 1))

    expect(game.round?.activePlayerIndex).toBe(1)
  })

  it('refuses while something is in progress, or outside a plain turn', () => {
    const game = inProgressGame(['active', 'active'])
    const stop = { id: createCardId('stop'), kind: 'action', action: 'freeze' } as const

    expect(() => skipTurn({ ...game, forcedDraws: { targetIndex: 1, remaining: 2 } })).toThrow()
    expect(() => skipTurn({ ...game, pendingAction: { card: stop, originIndex: 0 } })).toThrow()
    expect(() => skipTurn({ ...game, dealQueue: [1] })).toThrow()
    expect(() => skipTurn({ ...game, phase: 'between-rounds', round: null })).toThrow()
    expect(() => skipTurn(inProgressGame(['stayed', 'active'], 0))).toThrow()
  })
})

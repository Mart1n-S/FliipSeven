import { describe, expect, it } from 'vitest'
import type { GameState } from '@/domain/entities/GameState'
import { createGame } from '@/domain/rules/game'
import { createCardId } from '@/domain/value-objects/CardId'
import type { RoundEndSummary } from '@/presentation/stores/gameStore'
import { roundEndTable } from '@/presentation/stores/roundSummary'

const nine = { id: createCardId('number-9-0'), kind: 'number', value: 9 } as const
const twelve = { id: createCardId('number-12-0'), kind: 'number', value: 12 } as const

/** Round 3 just ended: Bob went over 200 with a Flip 7, Alice was eliminated. */
const summary: RoundEndSummary = {
  reason: { kind: 'flip7', pseudo: 'Bob' },
  players: [
    {
      pseudo: 'Alice',
      status: 'busted',
      hand: { numberCards: [nine, nine], modifiers: [], secondChance: null },
      delta: 0,
    },
    {
      pseudo: 'Bob',
      status: 'flip7',
      hand: { numberCards: [twelve], modifiers: [], secondChance: null },
      delta: 40,
    },
  ],
}

function afterRound(phase: GameState['phase'], dealerIndex: number): GameState {
  const base = createGame(['Alice', 'Bob'], [])
  const totals = [120, 210]
  return {
    ...base,
    phase,
    dealerIndex,
    round: null,
    players: base.players.map((p, i) => ({ ...p, totalScore: totals[i] ?? 0 })),
  }
}

describe('roundEndTable', () => {
  it('rebuilds every row as it was when the round ended, totals before the round', () => {
    const table = roundEndTable(afterRound('finished', 0), summary)

    expect(table.map((seat) => seat.player.totalScore)).toEqual([120, 170])
    expect(table.map((seat) => seat.state?.status)).toEqual(['busted', 'flip7'])
    expect(table[0]!.state?.numberCards).toEqual([nine, nine])
    expect(table[1]!.state?.playerId).toBe(table[1]!.player.id)
  })

  it('keeps the dealer of that round: the deal only passes on when the game goes on', () => {
    expect(roundEndTable(afterRound('finished', 1), summary).map((s) => s.isDealer)).toEqual([
      false,
      true,
    ])
    expect(roundEndTable(afterRound('between-rounds', 1), summary).map((s) => s.isDealer)).toEqual([
      true,
      false,
    ])
  })
})

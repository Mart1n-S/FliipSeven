import { describe, expect, it } from 'vitest'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { startGame } from '@/application/use-cases/startGame'

class ZeroRandom implements RandomProvider {
  nextInt(maxExclusive: number): number {
    return 0 % maxExclusive
  }
}

class FixedRandom implements RandomProvider {
  private readonly value: number
  constructor(value = 0) {
    this.value = value
  }
  nextInt(maxExclusive: number): number {
    return this.value % maxExclusive
  }
}

describe('startGame use case', () => {
  it('returns a game in `in-round` with a fresh round set up', () => {
    const game = startGame({ random: new ZeroRandom() }, { pseudos: ['Alice', 'Bob'] })

    expect(game.phase).toBe('in-round')
    expect(game.roundNumber).toBe(1)
    expect(game.round).not.toBeNull()
    expect(game.round?.playerStates).toHaveLength(2)
    expect(game.round?.playerStates.every((s) => s.status === 'active')).toBe(true)
  })

  it('shuffles the full 94-card deck before starting', () => {
    const game = startGame({ random: new ZeroRandom() }, { pseudos: ['Alice', 'Bob'] })

    expect(game.deck).toHaveLength(94)
    expect(game.discard).toEqual([])
  })

  it('rejects invalid pseudos (delegates to createGame validation)', () => {
    expect(() => startGame({ random: new ZeroRandom() }, { pseudos: ['solo'] })).toThrow(/between/)
    expect(() => startGame({ random: new ZeroRandom() }, { pseudos: ['Alice', 'alice'] })).toThrow(
      /Duplicate/,
    )
  })

  it('places the first turn at the seat left of the dealer', () => {
    const game = startGame({ random: new ZeroRandom() }, { pseudos: ['Alice', 'Bob', 'Charlie'] })

    // ZeroRandom draws seat 0 as dealer -> first player to act is seat 1.
    expect(game.dealerIndex).toBe(0)
    expect(game.round?.activePlayerIndex).toBe(1)
  })

  it('draws the first dealer at random ("Désignez aléatoirement un joueur")', () => {
    const pseudos = ['Alice', 'Bob', 'Charlie']
    for (const seat of [0, 1, 2]) {
      const game = startGame({ random: new FixedRandom(seat) }, { pseudos })
      expect(game.dealerIndex).toBe(seat)
      expect(game.round?.activePlayerIndex).toBe((seat + 1) % pseudos.length)
      expect(game.dealQueue?.at(-1)).toBe(seat) // the dealer is dealt to last
    }
  })
})

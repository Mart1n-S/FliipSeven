import { describe, expect, it } from 'vitest'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { shuffle } from '@/domain/deck/shuffle'

class FixedSequenceRandomProvider implements RandomProvider {
  private cursor = 0
  private readonly sequence: readonly number[]

  constructor(sequence: readonly number[]) {
    this.sequence = sequence
  }

  nextInt(maxExclusive: number): number {
    const raw = this.sequence[this.cursor]
    if (raw === undefined) {
      throw new Error('FixedSequenceRandomProvider: sequence exhausted')
    }
    this.cursor += 1
    return raw % maxExclusive
  }
}

class ConstantRandomProvider implements RandomProvider {
  private readonly value: number

  constructor(value: number) {
    this.value = value
  }

  nextInt(maxExclusive: number): number {
    return this.value % maxExclusive
  }
}

describe('shuffle (Fisher-Yates)', () => {
  it('returns an array with the same length', () => {
    const input = [1, 2, 3, 4, 5]
    const result = shuffle(input, new ConstantRandomProvider(0))

    expect(result).toHaveLength(input.length)
  })

  it('preserves the multiset of elements', () => {
    const input = [1, 2, 3, 4, 5]
    const result = shuffle(input, new ConstantRandomProvider(0))

    expect([...result].sort()).toEqual([...input].sort())
  })

  it('does not mutate the input array', () => {
    const input = [1, 2, 3, 4, 5]
    const snapshot = [...input]

    shuffle(input, new ConstantRandomProvider(0))

    expect(input).toEqual(snapshot)
  })

  it('returns the empty array when input is empty', () => {
    expect(shuffle([], new ConstantRandomProvider(0))).toEqual([])
  })

  it('returns the single element unchanged for a length-1 input', () => {
    expect(shuffle(['only'], new ConstantRandomProvider(0))).toEqual(['only'])
  })

  it('is deterministic for a given RandomProvider sequence', () => {
    const input = [0, 1, 2, 3, 4]
    // For length 5, Fisher-Yates calls nextInt(5), nextInt(4), nextInt(3), nextInt(2).
    const rngA = new FixedSequenceRandomProvider([2, 1, 0, 1])
    const rngB = new FixedSequenceRandomProvider([2, 1, 0, 1])

    expect(shuffle(input, rngA)).toEqual(shuffle(input, rngB))
  })

  it('picks each swap among the cards not placed yet: n, then n-1, ... down to 2 choices', () => {
    const asked: number[] = []
    const recorder: RandomProvider = {
      nextInt(maxExclusive) {
        asked.push(maxExclusive)
        return 0
      },
    }
    shuffle([0, 1, 2, 3, 4], recorder)
    expect(asked).toEqual([5, 4, 3, 2])
  })

  it('gives every order exactly once over all possible draws: no order is favoured', () => {
    // 5 × 4 × 3 × 2 = 120 equally likely draw sequences for 5 cards, and
    // there are exactly 120 orders of 5 cards. Each sequence giving its own
    // order means every order has the same chance (1 in 120): with an
    // unbiased random source, the shuffle is perfectly uniform.
    const orders = new Set<string>()
    for (let a = 0; a < 5; a += 1)
      for (let b = 0; b < 4; b += 1)
        for (let c = 0; c < 3; c += 1)
          for (let d = 0; d < 2; d += 1) {
            const rng = new FixedSequenceRandomProvider([a, b, c, d])
            orders.add(shuffle(['a', 'b', 'c', 'd', 'e'], rng).join(''))
          }
    expect(orders.size).toBe(120)
  })

  it('produces a known permutation when rng always returns 0', () => {
    // With nextInt always 0, each iteration swaps result[i] with result[0],
    // which rotates the array.
    const result = shuffle([0, 1, 2, 3, 4], new ConstantRandomProvider(0))
    expect(result).toEqual([1, 2, 3, 4, 0])
  })
})

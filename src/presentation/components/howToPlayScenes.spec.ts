import { describe, expect, it } from 'vitest'
import {
  HOW_TO_PLAY_SCENES,
  rowScore,
  type Face,
  type Frame,
  type MiniRow,
  type Scene,
} from '@/presentation/components/howToPlayScenes'

function scene(id: string): Scene {
  const found = HOW_TO_PLAY_SCENES.find((s) => s.id === id)
  if (found === undefined) throw new Error(`no scene ${id}`)
  return found
}

function last(s: Scene): Frame {
  return s.frames[s.frames.length - 1]!
}

function faces(row: MiniRow | undefined): Face[] {
  return row?.cards.map((card) => card.face) ?? []
}

const scores = (s: Scene) => last(s).rows.map(rowScore)

describe('Comment jouer: the examples', () => {
  it('covers every situation of the game, from the first card to the winner', () => {
    expect(HOW_TO_PLAY_SCENES.map((s) => s.title)).toEqual([
      'Piocher ou s’arrêter',
      'Doublon',
      'Flip 7',
      'Cartes bonus',
      'Seconde Chance',
      'Carte Stop',
      'Trois à la suite',
      'Fin de partie',
    ])
  })

  it('starts each example at once, then waits a moment between steps', () => {
    for (const s of HOW_TO_PLAY_SCENES) {
      expect(s.frames[0]!.delay).toBe(0)
      expect(s.frames.slice(1).every((frame) => frame.delay >= 500)).toBe(true)
      expect(last(s).outcome).not.toBeNull()
    }
  })

  it('ends each one-player example on the score its outcome announces', () => {
    const expected: Record<string, [number, string]> = {
      draw: [16, 'Points gardés : 16'],
      bust: [0, 'Éliminé : 0 point'],
      flip7: [52, 'Flip 7 : 37 + 15 = 52'],
      bonus: [36, 'Points gardés : 16 × 2 + 4 = 36'],
      'second-chance': [14, 'Sauvé : reste en jeu avec 14 points'],
    }
    for (const [id, [score, text]] of Object.entries(expected)) {
      expect(scores(scene(id))).toEqual([score])
      expect(last(scene(id)).outcome?.text).toBe(text)
    }
  })

  it('discards only the duplicate and the Seconde Chance', () => {
    const row = last(scene('second-chance')).rows[0]!
    expect(row.cards.map((c) => [c.face, c.mark])).toEqual([
      [5, null],
      [9, null],
      ['sc', 'gone'],
      [9, 'gone'],
    ])
    expect(row.status).toBe('turn')
  })

  it('gives the Stop card to Tom, who keeps his points', () => {
    const [lea, tom] = last(scene('stop')).rows
    expect(faces(lea)).toEqual([6, 3])
    expect(faces(tom)).toEqual([10, 8, 'stop'])
    expect(tom?.status).toBe('frozen')
    expect(scores(scene('stop'))).toEqual([9, 18])
  })

  it('deals the 3 cards of a Trois à la suite to Tom, the last one a duplicate', () => {
    const [lea, tom] = last(scene('three')).rows
    expect(faces(lea)).toEqual([4, 7])
    expect(faces(tom)).toEqual([8, 5, 'three', 2, 10, 8])
    expect(tom?.cards.map((c) => c.badge)).toEqual([null, null, null, 1, 2, 3])
    expect(tom?.status).toBe('busted')
    expect(scores(scene('three'))).toEqual([11, 0])
  })

  it('ends the game on the highest total once someone reaches 200', () => {
    const end = scene('end')
    expect(end.frames[0]!.rows.map(rowScore)).toEqual([186, 178, 152])
    expect(scores(end)).toEqual([207, 194, 175])
    expect(last(end).rows.map((row) => row.status)).toEqual(['winner', 'idle', 'idle'])
  })
})

describe('rowScore', () => {
  const row = (cards: Face[], status: MiniRow['status'] = 'turn'): MiniRow => ({
    name: null,
    seat: 0,
    status,
    total: null,
    cards: cards.map((face, i) => ({ key: String(i), face, mark: null, badge: null })),
  })

  it('never counts a duplicate twice, and an eliminated row scores nothing', () => {
    expect(rowScore(row([5, 9, 9]))).toBe(14)
    expect(rowScore(row([5, 9, 9], 'busted'))).toBe(0)
  })

  it('doubles the numbers before adding the bonuses, and adds 15 for a Flip 7', () => {
    expect(rowScore(row([5, 9, '×2', '+4']))).toBe(32)
    expect(rowScore(row([0, 1, 2, 3, 4, 5, 6], 'flip7'))).toBe(36)
  })
})

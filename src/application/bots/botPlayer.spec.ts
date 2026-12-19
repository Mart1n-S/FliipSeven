import { describe, expect, it } from 'vitest'
import { botMove, bustChance, unseenCards } from '@/application/bots/botPlayer'
import type {
  ActionCard,
  Card,
  ModifierCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState, VisibleGame } from '@/domain/entities/GameState'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { createDeck } from '@/domain/deck/createDeck'
import type { ActionKind } from '@/domain/value-objects/ActionKind'
import type { ModifierKind } from '@/domain/value-objects/ModifierKind'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import type { PlayerId } from '@/domain/value-objects/PlayerId'

const DECK = createDeck()
const byId = (id: string): Card => {
  const card = DECK.find((c) => c.id === id)
  if (card === undefined) throw new Error(`no card ${id}`)
  return card
}
const n = (value: NumberValue, copy = 0) => byId(`number-${value}-${copy}`) as NumberCard
const action = (kind: ActionKind, copy = 0) => byId(`action-${kind}-${copy}`) as ActionCard
const modifier = (kind: ModifierKind) => byId(`modifier-${kind}`) as ModifierCard
const chance = (copy = 0) => byId(`action-second-chance-${copy}`) as SecondChanceCard

type Row = Partial<Omit<PlayerRoundState, 'playerId'>>

/** A table in the middle of a round: seat 0 plays unless told otherwise. */
function table(
  rows: readonly Row[],
  options: {
    active?: number
    totals?: readonly number[]
    pending?: VisibleGame['pendingAction']
    forced?: VisibleGame['forcedDraws']
  } = {},
): VisibleGame {
  return {
    players: rows.map((_, i) => ({
      id: `p${i}` as PlayerId,
      pseudo: `Joueur ${i + 1}`,
      totalScore: options.totals?.[i] ?? 0,
    })),
    dealerIndex: 0,
    round: {
      activePlayerIndex: options.active ?? 0,
      playerStates: rows.map((row, i) => ({
        playerId: `p${i}` as PlayerId,
        numberCards: [],
        modifiers: [],
        secondChance: null,
        status: 'active',
        ...row,
      })),
    },
    phase: 'in-round',
    roundNumber: 1,
    pendingAction: options.pending ?? null,
    forcedDraws: options.forced ?? null,
    actionQueue: [],
    dealQueue: null,
  }
}

const RISKY = [n(12), n(11), n(10), n(9)] // 42 points, many copies of each left

describe('botMove: a fair robot', () => {
  it('never knows the next card: the same table gives the same move, whatever the deck', () => {
    const visible = table([{ numberCards: [n(12), n(8)] }, {}])
    const rest = DECK.filter((c) => c.id !== 'number-12-0' && c.id !== 'number-8-0')
    const duplicateOnTop: GameState = { ...visible, deck: rest, discard: [] }
    const safeOnTop: GameState = { ...visible, deck: [...rest].reverse(), discard: [] }

    expect(duplicateOnTop.deck[0]).toMatchObject({ value: 0 })
    expect(botMove(duplicateOnTop, 0)).toEqual(botMove(safeOnTop, 0))
  })

  it('counts the cards it has not seen: the whole deck minus the table', () => {
    const visible = table([
      { numberCards: [n(12), n(8)], modifiers: [modifier('plus-4')] },
      {
        secondChance: chance(),
      },
    ])

    const unseen = unseenCards(visible)

    expect(unseen).toHaveLength(DECK.length - 4)
    expect(unseen.map((c) => c.id)).not.toContain('number-12-0')
    expect(unseen.map((c) => c.id)).not.toContain('action-second-chance-0')
  })

  it('reckons its chance of drawing a number it already has', () => {
    const state = table([{ numberCards: [n(12), n(1)] }]).round!.playerStates[0]!
    // 11 twelves and no one left, among 92 cards.
    expect(bustChance(state, unseenCards(table([{ numberCards: [n(12), n(1)] }])))).toBeCloseTo(
      11 / 92,
    )
  })
})

describe('botMove: drawing or stopping', () => {
  it('draws on an empty row: nothing to lose', () => {
    expect(botMove(table([{}, {}]), 0)).toEqual({ kind: 'draw' })
  })

  it('stops when a duplicate is too likely for what it would lose', () => {
    expect(botMove(table([{ numberCards: RISKY }, {}]), 0)).toEqual({ kind: 'stay' })
  })

  it('keeps drawing on a small, safe row', () => {
    expect(botMove(table([{ numberCards: [n(1), n(0)] }, {}]), 0)).toEqual({ kind: 'draw' })
  })

  it('dares more with a Seconde Chance, which only costs the card', () => {
    const row = { numberCards: RISKY, secondChance: chance() }
    expect(botMove(table([row, {}]), 0)).toEqual({ kind: 'draw' })
  })

  it('goes for the Flip 7 bonus one number away', () => {
    const six = [n(0), n(1), n(2), n(3), n(4), n(5)]
    expect(botMove(table([{ numberCards: six }, {}]), 0)).toEqual({ kind: 'draw' })
  })

  it('stops once what is on the table already wins the game', () => {
    const game = table([{ numberCards: [n(12)] }, { numberCards: [n(3)] }], { totals: [190, 120] })
    expect(botMove(game, 0)).toEqual({ kind: 'stay' })
  })

  it('takes every card of a Trois à la suite, however risky', () => {
    const game = table([{ numberCards: RISKY }, {}], { forced: { targetIndex: 0, remaining: 2 } })
    expect(botMove(game, 0)).toEqual({ kind: 'draw' })
  })

  it('leaves a Trois à la suite of the deal to the dealer, who hands the cards out', () => {
    const game = table([{}, {}], { forced: { targetIndex: 0, remaining: 3 } })
    expect(botMove({ ...game, dealQueue: [1, 0] }, 0)).toBeNull()
  })

  it('waits when the game does not wait for it', () => {
    expect(botMove(table([{}, {}], { active: 1 }), 0)).toBeNull()
    expect(botMove({ ...table([{}, {}]), phase: 'between-rounds', round: null }, 0)).toBeNull()
    expect(botMove({ ...table([{}, {}]), dealQueue: [0, 1] }, 0)).toBeNull()
  })
})

describe('botMove: who gets a special card', () => {
  const drew = (kind: ActionKind) => ({ card: action(kind), originIndex: 0 })

  it('stops itself to keep a big round that is getting risky', () => {
    const game = table([{ numberCards: RISKY }, { numberCards: [n(2)] }], {
      pending: drew('freeze'),
    })
    expect(botMove(game, 0)).toEqual({ kind: 'resolve', target: 0 })
  })

  it('otherwise stops the leader, the one who banked the least this round', () => {
    const leader = table(
      [{ numberCards: [n(3)] }, { numberCards: [n(2)] }, { numberCards: [n(2, 1)] }],
      {
        pending: drew('freeze'),
        totals: [0, 80, 150],
      },
    )
    const smallestRound = table(
      [{ numberCards: [n(3)] }, { numberCards: [n(12), n(11)] }, { numberCards: [n(2)] }],
      { pending: drew('freeze'), totals: [0, 100, 100] },
    )

    expect(botMove(leader, 0)).toEqual({ kind: 'resolve', target: 2 })
    expect(botMove(smallestRound, 0)).toEqual({ kind: 'resolve', target: 2 })
  })

  it('gives a Trois à la suite to whoever has the most to lose', () => {
    const game = table([{ numberCards: [n(3)] }, { numberCards: [n(2)] }, { numberCards: RISKY }], {
      pending: drew('flip-three'),
    })
    expect(botMove(game, 0)).toEqual({ kind: 'resolve', target: 2 })
  })

  it('gives a spare Seconde Chance to whoever is furthest from winning', () => {
    const game = table([{ secondChance: chance(1) }, {}, {}], {
      pending: drew('second-chance'),
      totals: [50, 120, 40],
    })
    expect(botMove(game, 0)).toEqual({ kind: 'resolve', target: 2 })
  })

  it('only chooses for itself', () => {
    const game = table([{}, {}, {}], { pending: { card: action('freeze'), originIndex: 1 } })
    expect(botMove(game, 0)).toBeNull()
    expect(botMove(game, 1)).toMatchObject({ kind: 'resolve' })
  })
})

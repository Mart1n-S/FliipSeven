import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type {
  FlipThreeCard,
  FreezeCard,
  ModifierCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { splashFromEntries, useEventSplash } from '@/presentation/composables/useEventSplash'
import { useGameStore } from '@/presentation/stores/gameStore'
import type { HistoryEntry, PlayerHandSnapshot } from '@/presentation/stores/history'

const at = '2026-12-17T20:00:00.000Z'

function n(value: NumberValue, copy = 0): NumberCard {
  return { id: createCardId(`n-${value}-${copy}`), kind: 'number', value }
}

function hand(numbers: readonly NumberCard[], modifiers: readonly ModifierCard[] = []) {
  return { numberCards: numbers, modifiers, secondChance: null } satisfies PlayerHandSnapshot
}

const stopCard: FreezeCard = { id: createCardId('stop'), kind: 'action', action: 'freeze' }
const threeCard: FlipThreeCard = { id: createCardId('three'), kind: 'action', action: 'flip-three' }
const secondChanceCard: SecondChanceCard = {
  id: createCardId('sc'),
  kind: 'action',
  action: 'second-chance',
}

const frozen = (pseudo: string, h: PlayerHandSnapshot): HistoryEntry => ({
  kind: 'frozen',
  playerPseudo: pseudo,
  hand: h,
  timestamp: at,
})

describe('splashFromEntries', () => {
  it('plays the Stop sign with the points the target keeps', () => {
    const times2: ModifierCard = { id: createCardId('x2'), kind: 'modifier', modifier: 'fois-2' }
    const splash = splashFromEntries([frozen('Mo', hand([n(5), n(7)], [times2]))])

    expect(splash).toEqual({ kind: 'stop', pseudo: 'Mo', points: 24 })
  })

  it('tears the duplicate drawn when a Seconde Chance saves a player', () => {
    const splash = splashFromEntries([
      { kind: 'sc-save', playerPseudo: 'Lou', duplicateValue: 12, timestamp: at },
    ])

    expect(splash?.kind).toBe('second-chance')
    if (splash?.kind !== 'second-chance') return
    expect(splash.pseudo).toBe('Lou')
    expect(splash.card.value).toBe(12)
  })

  it('announces Trois à la suite for the chosen target only', () => {
    const resolved = (card: FlipThreeCard | FreezeCard | SecondChanceCard): HistoryEntry => ({
      kind: 'action-resolved',
      card,
      originPseudo: 'Alice',
      targetPseudo: 'Bob',
      timestamp: at,
    })

    expect(splashFromEntries([resolved(threeCard)])).toEqual({ kind: 'three', pseudo: 'Bob' })
    // The Stop card is announced by its `frozen` entry.
    expect(splashFromEntries([resolved(stopCard)])).toBeNull()
  })

  it('announces a freshly drawn Seconde Chance: kept, given away or discarded', () => {
    const resolved = (target: string | null): HistoryEntry => ({
      kind: 'action-resolved',
      card: secondChanceCard,
      originPseudo: 'Alice',
      targetPseudo: target,
      timestamp: at,
    })
    const gained = (target: string | null, originOut = false) => ({
      kind: 'second-chance-gained',
      origin: 'Alice',
      target,
      originOut,
      card: secondChanceCard,
    })

    expect(splashFromEntries([resolved('Alice')])).toEqual(gained('Alice'))
    expect(splashFromEntries([resolved('Bob')])).toEqual(gained('Bob'))
    expect(splashFromEntries([resolved(null)])).toEqual(gained(null))
  })

  it('tells when the Seconde Chance leaves a player who is out of the round', () => {
    const entry: HistoryEntry = {
      kind: 'action-resolved',
      card: secondChanceCard,
      originPseudo: 'Alice',
      targetPseudo: 'Bob',
      timestamp: at,
    }
    const aliceIsOut = (pseudo: string) => pseudo === 'Alice'

    expect(splashFromEntries([entry], aliceIsOut)).toMatchObject({ originOut: true })
  })

  it('crashes the two identical cards of an elimination', () => {
    const first = n(10, 0)
    const second = n(10, 1)
    const splash = splashFromEntries([
      {
        kind: 'bust',
        playerPseudo: 'Alexandrine',
        duplicateValue: 10,
        hand: hand([first, n(2), second]),
        timestamp: at,
      },
    ])

    expect(splash).toEqual({ kind: 'bust', pseudo: 'Alexandrine', cards: [first, second] })
  })

  it('fans out the seven cards of a Flip 7', () => {
    const cards = ([0, 1, 2, 3, 4, 5, 6] as const).map((v) => n(v))
    const splash = splashFromEntries([
      { kind: 'flip7', playerPseudo: 'Sam', hand: hand(cards), roundScore: 36, timestamp: at },
    ])

    expect(splash).toEqual({ kind: 'flip7', pseudo: 'Sam', cards })
  })

  it('keeps the strongest moment when one action produces several', () => {
    const splash = splashFromEntries([
      { kind: 'sc-save', playerPseudo: 'Lou', duplicateValue: 3, timestamp: at },
      frozen('Mo', hand([n(5)])),
      { kind: 'round-end', roundNumber: 2, scores: [], timestamp: at },
    ])

    expect(splash?.kind).toBe('stop')
  })

  it('plays nothing for ordinary draws, stops and round changes', () => {
    expect(
      splashFromEntries([
        { kind: 'draw', playerPseudo: 'Mo', card: n(4), forced: false, timestamp: at },
        { kind: 'stay', playerPseudo: 'Mo', roundScore: 4, hand: hand([n(4)]), timestamp: at },
        { kind: 'round-start', roundNumber: 3, dealerPseudo: 'Mo', timestamp: at },
      ]),
    ).toBeNull()
  })
})

describe('useEventSplash', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('plays only what happens after the table is shown, not the past journal', async () => {
    const store = useGameStore()
    store.history = [frozen('Old', hand([n(1)]))]

    const { splash, isPlaying, dismiss } = useEventSplash()
    expect(splash.value).toBeNull()

    store.history = [...store.history, frozen('Mo', hand([n(5)]))]
    await nextTick()
    expect(splash.value).toEqual({ kind: 'stop', pseudo: 'Mo', points: 5 })
    expect(isPlaying.value).toBe(true)

    dismiss()
    expect(isPlaying.value).toBe(false)
  })

  it('does not replay anything when a new game resets the journal', async () => {
    const store = useGameStore()
    store.history = [frozen('Mo', hand([n(5)]))]
    const { splash } = useEventSplash()

    store.history = []
    await nextTick()
    store.history = [{ kind: 'round-start', roundNumber: 1, dealerPseudo: 'Mo', timestamp: at }]
    await nextTick()

    expect(splash.value).toBeNull()
  })
})

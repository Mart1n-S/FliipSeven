import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GameRepository } from '@/application/ports/GameRepository'
import type { Card, FreezeCard, NumberCard, SecondChanceCard } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createCardId } from '@/domain/value-objects/CardId'
import { setGameStoreDeps, useGameStore } from '@/presentation/stores/gameStore'

class ZeroRandom implements RandomProvider {
  nextInt(maxExclusive: number): number {
    return 0 % maxExclusive
  }
}

class InMemoryRepository implements GameRepository {
  private snapshot: GameState | null = null

  load(): GameState | null {
    return this.snapshot
  }

  save(game: GameState): void {
    this.snapshot = game
  }

  clear(): void {
    this.snapshot = null
  }
}

let repository: InMemoryRepository

/**
 * Skip the automatic initial deal (driven by the UI composable, not by
 * the store) and jump straight to the play phase, optionally stacking
 * known cards on top of the deck. Stopping is not allowed while the
 * initial deal is in progress, hence this helper for "stay" scenarios.
 */
function skipDeal(store: ReturnType<typeof useGameStore>, top: readonly Card[] = []): void {
  const g = store.game!
  store.game = { ...g, dealQueue: null, deck: [...top, ...g.deck] }
}

beforeEach(() => {
  setActivePinia(createPinia())
  repository = new InMemoryRepository()
  setGameStoreDeps({ random: new ZeroRandom(), repository })
})

describe('gameStore: new game', () => {
  it('starts a fresh game in `in-round` and persists it', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])

    expect(store.game?.phase).toBe('in-round')
    expect(store.game?.players).toHaveLength(2)
    expect(store.isInRound).toBe(true)
    expect(repository.load()?.players).toHaveLength(2)
  })

  it('exposes the correct phase flags', () => {
    const store = useGameStore()
    expect(store.phase).toBeNull()
    expect(store.isInRound).toBe(false)
    expect(store.isFinished).toBe(false)

    store.newGame(['Alice', 'Bob'])
    expect(store.isInRound).toBe(true)
    expect(store.isFinished).toBe(false)
  })
})

describe('gameStore: actions', () => {
  it('draw advances state and persists', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const deckBefore = store.game?.deck.length ?? 0

    store.draw()

    expect(store.game?.deck.length).toBe(deckBefore - 1)
    expect(repository.load()?.deck.length).toBe(deckBefore - 1)
  })

  it('stay marks the active player as stayed and advances the turn', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob', 'Charlie'])
    skipDeal(store)
    const activeBefore = store.game?.round?.activePlayerIndex
    expect(activeBefore).not.toBeUndefined()

    store.stay()

    expect(store.game?.round?.playerStates[activeBefore as number]?.status).toBe('stayed')
    expect(store.game?.round?.activePlayerIndex).not.toBe(activeBefore)
  })

  it('auto-ends the round when nobody is active anymore', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)

    // Two players, both stay -> nobody active -> round ends automatically.
    store.stay()
    store.stay()

    expect(store.game?.phase).toBe('between-rounds')
    expect(store.game?.round).toBeNull()
  })

  it('reset wipes the in-memory state and the persisted state', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])

    store.reset()

    expect(store.game).toBeNull()
    expect(repository.load()).toBeNull()
  })

  it('throws when actions are called without an active game', () => {
    const store = useGameStore()
    expect(() => store.draw()).toThrow(/no game/)
    expect(() => store.stay()).toThrow(/no game/)
    expect(() => store.resolve(0)).toThrow(/no game/)
    expect(() => store.startNextRound()).toThrow(/no game/)
  })
})

describe('gameStore: UI hints (lastDrawnCardId, lastEvent)', () => {
  it('draw sets lastDrawnCardId to the card that was on top of the deck', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const expectedId = store.game?.deck[0]?.id

    store.draw()

    expect(store.lastDrawnCardId).toBe(expectedId)
  })

  it('stay clears lastDrawnCardId', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store, [{ id: createCardId('number-3-0'), kind: 'number', value: 3 }])
    store.draw()
    expect(store.lastDrawnCardId).not.toBeNull()

    store.stay()

    expect(store.lastDrawnCardId).toBeNull()
  })

  it('auto-end of round sets lastEvent to round-ended', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)

    store.stay()
    store.stay() // both stayed -> round auto-ends

    expect(store.lastEvent).toEqual({ kind: 'round-ended', roundNumber: 1 })
  })

  it('dismissEvent clears the last event', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)
    store.stay()
    store.stay()
    expect(store.lastEvent).not.toBeNull()

    store.dismissEvent()

    expect(store.lastEvent).toBeNull()
  })

  it('newGame and reset clear both UI hints', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    store.draw()
    expect(store.lastDrawnCardId).not.toBeNull()

    store.reset()
    expect(store.lastDrawnCardId).toBeNull()
    expect(store.lastEvent).toBeNull()

    store.newGame(['Alice', 'Bob'])
    expect(store.lastDrawnCardId).toBeNull()
    expect(store.lastEvent).toBeNull()
  })

  it('lastRoundScores snapshots per-player round totals when a round ends', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)
    store.stay()
    store.stay() // both stayed -> round auto-ends

    expect(store.lastRoundScores).not.toBeNull()
    expect(store.lastRoundScores).toHaveLength(2)
    // Both players stayed without drawing, so their round score is 0.
    expect(store.lastRoundScores).toEqual([0, 0])
  })

  it('startNextRound clears lastRoundScores', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)
    store.stay()
    store.stay()
    expect(store.lastRoundScores).not.toBeNull()

    store.startNextRound()

    expect(store.lastRoundScores).toBeNull()
  })

  it('emits an enriched bust event carrying the duplicate card that caused the loss', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const duplicate: NumberCard = {
      id: createCardId('number-7-1'),
      kind: 'number',
      value: 7,
    }
    const existing: NumberCard = {
      id: createCardId('number-7-0'),
      kind: 'number',
      value: 7,
    }

    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [duplicate, ...baseGame.deck],
        dealQueue: null,
        round: {
          ...round,
          activePlayerIndex: 0,
          playerStates: round.playerStates.map((s, i) =>
            i === 0 ? { ...s, numberCards: [existing] } : s,
          ),
        },
      },
    })

    store.draw()

    expect(store.lastEvent).toMatchObject({
      kind: 'bust',
      playerIndex: 0,
      duplicateCard: { id: duplicate.id, value: 7 },
    })
    expect(store.game?.round?.playerStates[0]?.status).toBe('busted')
  })

  it('emits an enriched flip7 event carrying the 7th card that completed the row', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const seventh: NumberCard = {
      id: createCardId('number-7-final'),
      kind: 'number',
      value: 7,
    }
    const sixCards: NumberCard[] = [1, 2, 3, 4, 5, 6].map((v) => ({
      id: createCardId(`number-${v}-0`),
      kind: 'number',
      value: v as NumberCard['value'],
    }))

    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [seventh, ...baseGame.deck],
        dealQueue: null,
        round: {
          ...round,
          activePlayerIndex: 0,
          playerStates: round.playerStates.map((s, i) =>
            i === 0 ? { ...s, numberCards: sixCards } : s,
          ),
        },
      },
    })

    store.draw()

    // The flip7 event must survive the immediate round-end (specific
    // draw events take priority over the generic round-ended banner).
    expect(store.lastEvent).toMatchObject({
      kind: 'flip7',
      playerIndex: 0,
      finalCard: { id: seventh.id, value: 7 },
    })
    expect(store.game?.players[0]?.totalScore).toBeGreaterThanOrEqual(15)
  })

  it('emits an action-drawn event when an Action card is pulled (visible even on auto-resolve)', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const freeze: FreezeCard = {
      id: createCardId('action-freeze-test'),
      kind: 'action',
      action: 'freeze',
    }

    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [freeze, ...baseGame.deck],
        dealQueue: null,
        round: { ...round, activePlayerIndex: 0 },
      },
    })

    store.draw()

    expect(store.lastEvent).toMatchObject({
      kind: 'action-drawn',
      playerIndex: 0,
      card: { id: freeze.id, action: 'freeze' },
    })
  })

  it('emits a second-chance-save event with both cards when SC neutralises a duplicate', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const duplicate: NumberCard = {
      id: createCardId('number-5-1'),
      kind: 'number',
      value: 5,
    }
    const existing: NumberCard = {
      id: createCardId('number-5-0'),
      kind: 'number',
      value: 5,
    }
    const sc: SecondChanceCard = {
      id: createCardId('action-second-chance-test'),
      kind: 'action',
      action: 'second-chance',
    }

    // Patch the game directly: P1 holds SC and a 5; the top of the deck
    // is another 5; deal phase is done; P1 is active.
    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [duplicate, ...baseGame.deck],
        dealQueue: null,
        round: {
          ...round,
          activePlayerIndex: 0,
          playerStates: round.playerStates.map((s, i) =>
            i === 0 ? { ...s, numberCards: [existing], secondChance: sc } : s,
          ),
        },
      },
    })

    store.draw()

    expect(store.lastEvent).toMatchObject({
      kind: 'second-chance-save',
      playerIndex: 0,
      duplicateCard: { id: duplicate.id, value: 5 },
      secondChanceCard: { id: sc.id },
    })
    // P1's row stays with 1 number card (the duplicate goes to the discard
    // alongside the SC).
    expect(store.game?.round?.playerStates[0]?.numberCards).toHaveLength(1)
    expect(store.game?.round?.playerStates[0]?.secondChance).toBeNull()
  })
})

describe('gameStore: round-end summary (lastRoundEnd)', () => {
  it('captures each player row and an "all-stopped" reason when everyone stays', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)
    store.stay()
    store.stay()

    expect(store.lastRoundEnd).not.toBeNull()
    expect(store.lastRoundEnd?.players).toHaveLength(2)
    expect(store.lastRoundEnd?.players[0]?.status).toBe('stayed')
    expect(store.lastRoundEnd?.reason).toEqual({ kind: 'all-stopped' })
  })

  it('reports a bust reason naming the player and duplicate when the last active player busts', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const duplicate: NumberCard = { id: createCardId('number-7-1'), kind: 'number', value: 7 }
    const existing: NumberCard = { id: createCardId('number-7-0'), kind: 'number', value: 7 }

    // Bob (index 1) already stayed; Alice (index 0) is the last active
    // player and busts on a duplicate 7 -> the round ends on her bust.
    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [duplicate, ...baseGame.deck],
        dealQueue: null,
        round: {
          ...round,
          activePlayerIndex: 0,
          playerStates: round.playerStates.map((s, i) => {
            if (i === 0) return { ...s, numberCards: [existing] }
            return { ...s, status: 'stayed' as const }
          }),
        },
      },
    })

    store.draw()

    expect(store.game?.phase).toBe('between-rounds')
    expect(store.lastRoundEnd?.reason).toEqual({
      kind: 'bust',
      pseudo: 'Alice',
      duplicateValue: 7,
    })
  })

  it('reports a flip7 reason when a Flip 7 ends the round', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!

    const seventh: NumberCard = { id: createCardId('number-7-final'), kind: 'number', value: 7 }
    const sixCards: NumberCard[] = [1, 2, 3, 4, 5, 6].map((v) => ({
      id: createCardId(`number-${v}-0`),
      kind: 'number',
      value: v as NumberCard['value'],
    }))

    const round = baseGame.round!
    store.$patch({
      game: {
        ...baseGame,
        deck: [seventh, ...baseGame.deck],
        dealQueue: null,
        round: {
          ...round,
          activePlayerIndex: 0,
          playerStates: round.playerStates.map((s, i) =>
            i === 0 ? { ...s, numberCards: sixCards } : s,
          ),
        },
      },
    })

    store.draw()

    expect(store.lastRoundEnd?.reason).toEqual({ kind: 'flip7', pseudo: 'Alice' })
  })

  it('reports a deck-empty reason (and journals it) when no cards remain to draw', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const baseGame = store.game!
    const round = baseGame.round!

    // Force the worst case: every card is on a row, so deck AND discard
    // are empty. A draw cannot deal anything -> the round force-ends.
    store.$patch({
      game: {
        ...baseGame,
        deck: [],
        discard: [],
        dealQueue: null,
        round: { ...round, activePlayerIndex: 0 },
      },
    })

    store.draw()

    expect(store.game?.phase).toBe('between-rounds')
    expect(store.lastEvent).toEqual({ kind: 'deck-empty' })
    expect(store.lastRoundEnd?.reason).toEqual({ kind: 'deck-empty' })
    expect(store.history.some((e) => e.kind === 'deck-empty')).toBe(true)
  })

  it('startNextRound and reset clear lastRoundEnd', () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    skipDeal(store)
    store.stay()
    store.stay()
    expect(store.lastRoundEnd).not.toBeNull()

    store.startNextRound()
    expect(store.lastRoundEnd).toBeNull()

    skipDeal(store)
    store.stay()
    store.stay()
    expect(store.lastRoundEnd).not.toBeNull()

    store.reset()
    expect(store.lastRoundEnd).toBeNull()
  })
})

describe('gameStore: persistence', () => {
  it('loadFromStorage returns false when nothing was persisted', () => {
    const store = useGameStore()
    expect(store.loadFromStorage()).toBe(false)
    expect(store.game).toBeNull()
  })

  it('loadFromStorage restores the previously persisted game', () => {
    const seed = useGameStore()
    seed.newGame(['Alice', 'Bob'])
    const snapshot = seed.game

    // Fresh Pinia instance to simulate a reload.
    setActivePinia(createPinia())
    const reloaded = useGameStore()
    expect(reloaded.loadFromStorage()).toBe(true)
    expect(reloaded.game).toEqual(snapshot)
  })

  it('restores the round-end screen hints (scores, hands, reason) after a reload', () => {
    const seed = useGameStore()
    seed.newGame(['Alice', 'Bob'])
    skipDeal(seed)
    seed.stay()
    seed.stay() // round ends -> hints captured and persisted

    const scores = [...(seed.lastRoundScores ?? [])]
    const reason = seed.lastRoundEnd?.reason

    // Fresh Pinia instance to simulate an F5 / PWA relaunch.
    setActivePinia(createPinia())
    const reloaded = useGameStore()
    expect(reloaded.loadFromStorage()).toBe(true)

    expect(reloaded.lastRoundScores).toEqual(scores)
    expect(reloaded.lastRoundEnd?.reason).toEqual(reason)
    expect(reloaded.lastRoundEnd?.players).toHaveLength(2)
  })
})

// ---------- official rules, as driven by the UI ----------

/**
 * Put the store in the play phase of round 1 with hand-made rows.
 * `rows[i]` lists the number cards in front of player i; `totals[i]` is
 * their score from previous rounds.
 */
function seatTable(
  store: ReturnType<typeof useGameStore>,
  options: {
    pseudos: readonly string[]
    rows?: readonly (readonly NumberCard[])[]
    totals?: readonly number[]
    deck?: readonly Card[]
    discard?: readonly Card[]
    activePlayerIndex?: number
  },
): void {
  store.newGame(options.pseudos)
  const g = store.game!
  store.game = {
    ...g,
    dealQueue: null,
    deck: [...(options.deck ?? [])],
    discard: [...(options.discard ?? [])],
    players: g.players.map((p, i) => ({ ...p, totalScore: options.totals?.[i] ?? 0 })),
    round: {
      activePlayerIndex: options.activePlayerIndex ?? 0,
      playerStates: g.round!.playerStates.map((s, i) => ({
        ...s,
        numberCards: [...(options.rows?.[i] ?? [])],
      })),
    },
  }
}

function num(value: NumberCard['value'], copy = 0): NumberCard {
  return { id: createCardId(`number-${value}-${copy}`), kind: 'number', value }
}

describe('gameStore: official rules', () => {
  it('refuses "Stopper" during a Trois à la suite and leaves every player untouched', () => {
    const store = useGameStore()
    seatTable(store, { pseudos: ['Alice', 'Bob', 'Chloé'], deck: [num(1)], activePlayerIndex: 1 })
    // Alice drew a Trois à la suite and targeted Chloé; Bob is the next seat.
    store.game = { ...store.game!, forcedDraws: { targetIndex: 2, remaining: 3 } }

    expect(() => store.stay()).toThrow(/Trois à la suite/)
    expect(store.game?.round?.playerStates.map((s) => s.status)).toEqual([
      'active',
      'active',
      'active',
    ])
  })

  it('lets a player stopped by a Stop card keep their points', () => {
    const store = useGameStore()
    const freeze: FreezeCard = {
      id: createCardId('action-freeze-0'),
      kind: 'action',
      action: 'freeze',
    }
    seatTable(store, {
      pseudos: ['Alice', 'Bob'],
      rows: [[], [num(10), num(9)]],
      deck: [freeze],
    })

    store.draw() // Alice draws the Stop card
    store.resolve(1) // ...and stops Bob
    expect(store.lastEvent).toMatchObject({ kind: 'frozen', playerPseudo: 'Bob' })

    store.stay() // Alice stops too: the round ends
    expect(store.lastRoundScores).toEqual([0, 19])
    expect(store.lastRoundEnd?.players[1]).toMatchObject({ status: 'frozen', delta: 19 })
    expect(store.game?.players.map((p) => p.totalScore)).toEqual([0, 19])
  })

  it('reports a bust even when the draw reshuffles the discard pile', () => {
    const store = useGameStore()
    seatTable(store, {
      pseudos: ['Alice', 'Bob'],
      rows: [[num(5, 0)], []],
      discard: [num(5, 1)],
    })

    store.draw()

    expect(store.game?.round?.playerStates[0]?.status).toBe('busted')
    expect(store.lastDrawnCardId).toBe(num(5, 1).id)
    expect(store.lastEvent).toMatchObject({ kind: 'bust', duplicateCard: { value: 5 } })
    expect(store.history.map((h) => h.kind)).toContain('bust')
  })

  it('journals a tie-break instead of a winner when the leaders are tied at 200', () => {
    const store = useGameStore()
    seatTable(store, {
      pseudos: ['Alice', 'Bob'],
      rows: [[num(10)], [num(5)]],
      totals: [190, 195],
    })

    store.stay()
    store.stay()

    expect(store.game?.phase).toBe('between-rounds')
    expect(store.history.at(-1)).toMatchObject({
      kind: 'tie-break',
      pseudos: ['Alice', 'Bob'],
      score: 200,
    })
    expect(store.history.some((h) => h.kind === 'game-finished')).toBe(false)
  })

  it('journals the single winner when the game ends', () => {
    const store = useGameStore()
    seatTable(store, {
      pseudos: ['Alice', 'Bob'],
      rows: [[num(10)], [num(12)]],
      totals: [195, 180],
    })

    store.stay()
    store.stay()

    expect(store.game?.phase).toBe('finished')
    expect(store.history.at(-1)).toMatchObject({ kind: 'game-finished', winnerPseudo: 'Alice' })
  })
})

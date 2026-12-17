import { describe, expect, it } from 'vitest'
import { drawCard, drawCardWithResult } from '@/application/use-cases/drawCard'
import type {
  Card,
  FlipThreeCard,
  FreezeCard,
  ModifierCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayerRoundState, type PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createGame } from '@/domain/rules/game'
import { createCardId } from '@/domain/value-objects/CardId'
import type { ModifierKind } from '@/domain/value-objects/ModifierKind'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { createPlayerId } from '@/domain/value-objects/PlayerId'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

// ---------- helpers ----------

class ZeroRandom implements RandomProvider {
  nextInt(maxExclusive: number): number {
    return 0 % maxExclusive
  }
}

function makeNumber(value: NumberValue, index = 0): NumberCard {
  return { id: createCardId(`number-${value}-${index}`), kind: 'number', value }
}

function makeModifier(modifier: ModifierKind): ModifierCard {
  return { id: createCardId(`modifier-${modifier}`), kind: 'modifier', modifier }
}

function makeFreeze(index = 0): FreezeCard {
  return { id: createCardId(`action-freeze-${index}`), kind: 'action', action: 'freeze' }
}

function makeFlipThree(index = 0): FlipThreeCard {
  return {
    id: createCardId(`action-flip-three-${index}`),
    kind: 'action',
    action: 'flip-three',
  }
}

function makeSC(index = 0): SecondChanceCard {
  return {
    id: createCardId(`action-second-chance-${index}`),
    kind: 'action',
    action: 'second-chance',
  }
}

function inProgressGame(
  statuses: readonly PlayerStatus[],
  deck: readonly Card[],
  options: {
    activePlayerIndex?: number
    playerStateOverrides?: Partial<PlayerRoundState>[]
  } = {},
): GameState {
  const pseudos = statuses.map((_, i) => `P${i + 1}`)
  const base = createGame(pseudos, deck)
  const playerStates: PlayerRoundState[] = statuses.map((status, i) => ({
    ...createPlayerRoundState(createPlayerId(`p${i + 1}`)),
    status,
    ...(options.playerStateOverrides?.[i] ?? {}),
  }))
  const players = base.players.map((p, i) => ({ ...p, id: playerStates[i]!.playerId }))
  return {
    ...base,
    players,
    phase: 'in-round',
    roundNumber: 1,
    round: {
      playerStates,
      activePlayerIndex: options.activePlayerIndex ?? 0,
    },
  }
}

const deps = { random: new ZeroRandom() }

// ---------- happy paths ----------

describe('drawCard: number / modifier draws', () => {
  it('adds a number card to the active player and rotates to the next active seat', () => {
    const game = inProgressGame(['active', 'active'], [makeNumber(7)])
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.numberCards).toHaveLength(1)
    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('active')
    // After each hit the turn rotates - even if the player is still active.
    expect(next.round?.activePlayerIndex).toBe(1)
    expect(next.deck).toHaveLength(0)
  })

  it('adds a modifier card to the active player and rotates the turn', () => {
    const game = inProgressGame(['active', 'active'], [makeModifier('plus-4')])
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.modifiers).toHaveLength(1)
    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('active')
    expect(next.round?.activePlayerIndex).toBe(1)
  })

  it('keeps the same player active when they are the only active seat left', () => {
    const game = inProgressGame(['active', 'busted'], [makeNumber(7)])
    const next = drawCard(deps, game)

    // Sole active player keeps playing - nextActivePlayerIndex returns fromIndex.
    expect(next.round?.activePlayerIndex).toBe(0)
  })
})

describe('drawCard: bust handling', () => {
  it('marks the active player as busted on a duplicate and advances the turn', () => {
    const game = inProgressGame(['active', 'active', 'active'], [makeNumber(5, 1)], {
      playerStateOverrides: [{ numberCards: [makeNumber(5, 0)] }],
    })
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('busted')
    expect(next.round?.activePlayerIndex).toBe(1)
  })

  it('lets Second Chance neutralise the duplicate (player stays active)', () => {
    const sc = makeSC()
    const duplicate = makeNumber(5, 1)
    const game = inProgressGame(['active', 'active'], [duplicate], {
      playerStateOverrides: [{ numberCards: [makeNumber(5, 0)], secondChance: sc }],
    })
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('active')
    expect(next.round?.playerStates[0]?.secondChance).toBeNull()
    expect(next.discard).toEqual([duplicate, sc])
  })

  it('flips to flip7 when the 7th unique number lands', () => {
    const six: NumberCard[] = [1, 2, 3, 4, 5, 6].map((v) => makeNumber(v as NumberValue))
    const game = inProgressGame(['active', 'active'], [makeNumber(7)], {
      playerStateOverrides: [{ numberCards: six }],
    })
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('flip7')
  })
})

// ---------- action cards (idle context) ----------

describe('drawCard: action cards (no forced draws)', () => {
  it('sets pendingAction and still rotates the turn (origin keeps the choice)', () => {
    const freeze = makeFreeze()
    const game = inProgressGame(['active', 'active'], [freeze])
    const next = drawCard(deps, game)

    expect(next.pendingAction).toEqual({ card: freeze, originIndex: 0 })
    expect(next.actionQueue).toEqual([])
    // Origin (0) drew their card so their turn is consumed; next will be P2 (index 1)
    // once the modal is resolved.
    expect(next.round?.activePlayerIndex).toBe(1)
  })

  it('does not consume an extra card or change row contents', () => {
    const game = inProgressGame(['active', 'active'], [makeFlipThree(), makeNumber(5)])
    const next = drawCard(deps, game)

    expect(next.deck).toHaveLength(1)
    expect(next.round?.playerStates[0]?.numberCards).toEqual([])
  })
})

// ---------- forced draws (Flip Three sequence) ----------

describe('drawCard: forced draws (Flip Three)', () => {
  function forcedGame(
    statuses: readonly PlayerStatus[],
    deck: readonly Card[],
    forcedRemaining: number,
    forcedTargetIndex: number,
    activePlayerIndex = 0,
    playerStateOverrides: Partial<PlayerRoundState>[] = [],
  ): GameState {
    const game = inProgressGame(statuses, deck, {
      activePlayerIndex,
      playerStateOverrides,
    })
    return {
      ...game,
      forcedDraws: { targetIndex: forcedTargetIndex, remaining: forcedRemaining },
    }
  }

  it('targets the forced player, not the active one', () => {
    const game = forcedGame(['active', 'active'], [makeNumber(7)], 3, 1, 0)
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[1]?.numberCards).toHaveLength(1)
    expect(next.round?.playerStates[0]?.numberCards).toEqual([])
  })

  it('decrements `remaining` after each draw', () => {
    const game = forcedGame(['active', 'active'], [makeNumber(7)], 3, 1)
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toEqual({ targetIndex: 1, remaining: 2 })
  })

  it('clears forcedDraws once `remaining` reaches 0', () => {
    const game = forcedGame(['active', 'active'], [makeNumber(7)], 1, 1)
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toBeNull()
  })

  it('interrupts the sequence as soon as the target busts (official rules)', () => {
    // "Interrompez la distribution s'il saute ou réalise un Flip 7."
    // The two cards still owed stay in the deck, untouched.
    const game = forcedGame(
      ['active', 'active'],
      [makeNumber(5, 1), makeNumber(8), makeNumber(9)],
      3,
      1,
      0,
      [{}, { numberCards: [makeNumber(5, 0)] }],
    )
    const next = drawCard(deps, game)

    expect(next.round?.playerStates[1]?.status).toBe<PlayerStatus>('busted')
    expect(next.forcedDraws).toBeNull()
    expect(next.deck).toEqual([makeNumber(8), makeNumber(9)])
  })

  it('does not deal the remaining cards to the busted row', () => {
    const game = forcedGame(['active', 'active'], [makeNumber(5, 1), makeNumber(8)], 3, 1, 0, [
      {},
      { numberCards: [makeNumber(5, 0)] },
    ])
    const next = drawCard(deps, game)

    // The row only holds the original 5 and the duplicate that busted it.
    expect(next.round?.playerStates[1]?.numberCards).toEqual([makeNumber(5, 0), makeNumber(5, 1)])
  })

  it('resolves the special cards revealed before the bust, the busted target choosing', () => {
    // "[...] ou que le joueur a sauté. Dans ce dernier cas, ce joueur doit
    // cibler un autre joueur encore dans la manche."
    const freeze = makeFreeze()
    const game: GameState = {
      ...forcedGame(['active', 'active', 'active'], [makeNumber(5, 1)], 2, 1, 0, [
        {},
        { numberCards: [makeNumber(5, 0)] },
        {},
      ]),
      actionQueue: [{ card: freeze, originIndex: 1 }],
    }
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toBeNull()
    expect(next.pendingAction).toEqual({ card: freeze, originIndex: 1 })
    expect(next.actionQueue).toEqual([])
  })

  it('rotates the active seat off a target who busts during the sequence', () => {
    // P2 (active = 1) is both the forced target and the active seat. On
    // the bust the active seat must move to the next active player (P3)
    // so the UI does not park on a busted player.
    const game: GameState = forcedGame(
      ['active', 'active', 'active'],
      [makeNumber(5, 1)],
      3,
      1,
      1,
      [{}, { numberCards: [makeNumber(5, 0)] }, {}],
    )
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toBeNull()
    expect(next.round?.activePlayerIndex).toBe(2)
  })

  it('closes a stale sequence on an already-busted target without drawing (old saves)', () => {
    // Games saved before the fix may hold a sequence still open on a
    // busted target. It must be closed, not fed with more cards.
    const freeze = makeFreeze()
    const game: GameState = {
      ...forcedGame(['active', 'active', 'active'], [makeNumber(8)], 2, 1, 0, [
        {},
        { numberCards: [makeNumber(5, 0), makeNumber(5, 1)], status: 'busted' },
        {},
      ]),
      actionQueue: [{ card: freeze, originIndex: 1 }],
    }
    const outcome = drawCardWithResult(deps, game)

    expect(outcome.drawnCard).toBeNull()
    expect(outcome.game.deck).toEqual([makeNumber(8)])
    expect(outcome.game.forcedDraws).toBeNull()
    expect(outcome.game.pendingAction).toEqual({ card: freeze, originIndex: 1 })
    expect(outcome.game.round?.playerStates[1]?.numberCards).toHaveLength(2)
  })

  it('hands the turn to an active seat when closing a stale sequence with nothing queued', () => {
    const game: GameState = forcedGame(['active', 'active', 'active'], [makeNumber(8)], 2, 1, 1, [
      {},
      { numberCards: [makeNumber(5, 0), makeNumber(5, 1)], status: 'busted' },
      {},
    ])
    const outcome = drawCardWithResult(deps, game)

    expect(outcome.drawnCard).toBeNull()
    expect(outcome.game.forcedDraws).toBeNull()
    expect(outcome.game.pendingAction).toBeNull()
    expect(outcome.game.round?.activePlayerIndex).toBe(2)
  })

  it('queues action cards drawn during the sequence (does not set pendingAction)', () => {
    const freeze = makeFreeze()
    const game = forcedGame(['active', 'active'], [freeze], 3, 1)
    const next = drawCard(deps, game)

    expect(next.pendingAction).toBeNull()
    // Queued with the forced target's index as `originIndex`.
    expect(next.actionQueue).toEqual([{ card: freeze, originIndex: 1 }])
  })

  it('drains the queue into pendingAction when forcedDraws end with queued actions', () => {
    const freeze = makeFreeze()
    const game: GameState = {
      ...forcedGame(['active', 'active'], [makeNumber(7)], 1, 1),
      actionQueue: [{ card: freeze, originIndex: 1 }],
    }
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toBeNull()
    expect(next.pendingAction).toEqual({ card: freeze, originIndex: 1 })
    expect(next.actionQueue).toEqual([])
  })

  it('does not advance the active seat when the forced target (not the active) busts', () => {
    const game = forcedGame(['active', 'active'], [makeNumber(5, 1)], 3, 1, 0, [
      {},
      { numberCards: [makeNumber(5, 0)] },
    ])
    const next = drawCard(deps, game)

    expect(next.round?.activePlayerIndex).toBe(0)
  })

  it('preserves each queued action’s own originIndex across multiple draws', () => {
    // Mid-sequence: one Freeze is already queued (originIndex = 0,
    // from an earlier sequence). The next forced draw pulls another
    // Freeze on a different target (1). The queue must contain BOTH
    // freezes, each with the correct originIndex.
    const earlierFreeze = makeFreeze(0)
    const newFreeze = makeFreeze(1)
    const game: GameState = {
      ...forcedGame(['active', 'active', 'active'], [newFreeze], 3, 1),
      actionQueue: [{ card: earlierFreeze, originIndex: 0 }],
    }
    const next = drawCard(deps, game)

    expect(next.actionQueue).toEqual([
      { card: earlierFreeze, originIndex: 0 },
      { card: newFreeze, originIndex: 1 },
    ])
  })
})

// ---------- deck reshuffle ----------

describe('drawCard: deck reshuffle', () => {
  it('reshuffles the discard pile into the deck when empty', () => {
    const game: GameState = {
      ...inProgressGame(['active', 'active'], []),
      discard: [makeNumber(7), makeNumber(3)],
    }
    const next = drawCard(deps, game)

    expect(next.deck).toHaveLength(1) // 2 from discard, 1 drawn immediately
    expect(next.discard).toEqual([])
    expect(next.round?.playerStates[0]?.numberCards).toHaveLength(1)
  })

  it('forces every active player to stay when deck and discard are both empty', () => {
    // All 94 cards are on rows: nobody can draw, so instead of crashing
    // the round is steered to its end by staying every active player
    // (they keep the points already in front of them).
    const game = inProgressGame(['active', 'active'], [])
    const next = drawCard(deps, game)

    expect(next.round?.playerStates.every((s) => s.status === 'stayed')).toBe(true)
    expect(next.forcedDraws).toBeNull()
  })

  it('clears an in-progress forced sequence when no cards remain', () => {
    const game: GameState = {
      ...inProgressGame(['active', 'busted'], []),
      forcedDraws: { targetIndex: 0, remaining: 2 },
    }
    const next = drawCard(deps, game)

    expect(next.forcedDraws).toBeNull()
    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('stayed')
    expect(next.round?.playerStates[1]?.status).toBe<PlayerStatus>('busted')
  })
})

// ---------- error cases ----------

describe('drawCard: error cases', () => {
  it('throws when called with a pending action still set', () => {
    const game: GameState = {
      ...inProgressGame(['active', 'active'], [makeNumber(7)]),
      pendingAction: { card: makeFreeze(), originIndex: 0 },
    }
    expect(() => drawCard(deps, game)).toThrow(/pending action/)
  })

  it('throws when the target seat is not active', () => {
    const game = inProgressGame(['busted', 'active'], [makeNumber(7)], {
      activePlayerIndex: 0,
    })
    expect(() => drawCard(deps, game)).toThrow(/not active/)
  })

  it('throws when not in a round', () => {
    const base = createGame(['Alice', 'Bob'], [makeNumber(7)])
    expect(() => drawCard(deps, base)).toThrow(/not in a round/)
  })
})

import { describe, expect, it } from 'vitest'
import { drawCard } from '@/application/use-cases/drawCard'
import { endRound } from '@/application/use-cases/endRound'
import { resolveAction } from '@/application/use-cases/resolveAction'
import type {
  Card,
  FlipThreeCard,
  FreezeCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayerRoundState, type PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createGame } from '@/domain/rules/game'
import { calculateRoundScore } from '@/domain/rules/score'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { createPlayerId } from '@/domain/value-objects/PlayerId'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

/**
 * Integration tests for the action-card rules, driven through the real
 * use-case pipeline (drawCard -> resolveAction -> endRound) with a fully
 * deterministic deck. Unlike the per-rule unit specs, these verify the
 * orchestration end to end and mirror the exact wording of the official
 * French rule book (regles-flip7.pdf):
 *
 *  - STOP (internal `freeze`): the target leaves the round at once but
 *    KEEPS the points on their row.
 *  - TROIS A LA SUITE (internal `flip-three`): 3 forced draws,
 *    interrupted as soon as the target busts or makes a Flip 7; a special
 *    card revealed during the sequence counts toward the 3 and is
 *    resolved *after*; a busted target still chooses where it goes.
 *  - SECONDE CHANCE: kept by its drawer; protects from one duplicate;
 *    redirected when the holder draws a second one; discarded when there
 *    is no valid recipient; all are discarded at the end of a round.
 */

// ---------- card builders ----------

function makeNumber(value: NumberValue, index = 0): NumberCard {
  return { id: createCardId(`number-${value}-${index}`), kind: 'number', value }
}

function makeFreeze(index = 0): FreezeCard {
  return { id: createCardId(`action-freeze-${index}`), kind: 'action', action: 'freeze' }
}

function makeFlipThree(index = 0): FlipThreeCard {
  return { id: createCardId(`action-flip-three-${index}`), kind: 'action', action: 'flip-three' }
}

function makeSC(index = 0): SecondChanceCard {
  return {
    id: createCardId(`action-second-chance-${index}`),
    kind: 'action',
    action: 'second-chance',
  }
}

// The deck is consumed top-first, so these tests never need a shuffle.
class NoShuffle implements RandomProvider {
  nextInt(): number {
    return 0
  }
}

const deps = { random: new NoShuffle() }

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
    round: { playerStates, activePlayerIndex: options.activePlayerIndex ?? 0 },
  }
}

// ---------- STOP (internal: freeze) ----------

describe('rules: Stop card', () => {
  it('takes the target out of the round but lets them KEEP their points', () => {
    // P2 has a strong row; P1 draws a Stop card and stops P2.
    const freeze = makeFreeze()
    const game = inProgressGame(['active', 'active'], [freeze], {
      playerStateOverrides: [{}, { numberCards: [makeNumber(10), makeNumber(9)] }],
    })

    const afterDraw = drawCard(deps, game)
    expect(afterDraw.pendingAction).toEqual({ card: freeze, originIndex: 0 })

    const afterFreeze = resolveAction(afterDraw, 1)
    expect(afterFreeze.round?.playerStates[1]?.status).toBe<PlayerStatus>('frozen')
    // "Il ajoutera ses points à son total en fin de manche."
    expect(calculateRoundScore(afterFreeze.round!.playerStates[1]!).total).toBe(19)
    expect(afterFreeze.discard).toContain(freeze)

    const ended = endRound(afterFreeze)
    expect(ended.players[1]?.totalScore).toBe(19)
  })
})

// ---------- TROIS / FLIP THREE ----------

describe('rules: Flip Three', () => {
  it('forces the target to accept exactly three number cards', () => {
    const flip = makeFlipThree()
    // P1 draws the Flip Three then targets P2; the next 3 cards are P2's.
    const game = inProgressGame(
      ['active', 'active'],
      [flip, makeNumber(3), makeNumber(5), makeNumber(8)],
    )

    let g = drawCard(deps, game) // P1 pulls the Flip Three
    g = resolveAction(g, 1) // target P2
    expect(g.forcedDraws).toEqual({ targetIndex: 1, remaining: 3 })

    g = drawCard(deps, g) // forced 1
    g = drawCard(deps, g) // forced 2
    g = drawCard(deps, g) // forced 3

    expect(g.forcedDraws).toBeNull()
    expect(g.round?.playerStates[1]?.numberCards).toHaveLength(3)
  })

  it('counts an action revealed during the sequence toward the 3 and resolves it AFTER', () => {
    // Forced target P2 is owed 3. The revealed order is: Freeze, number,
    // number. The Freeze counts as one of the three draws and is queued,
    // not resolved mid-flip; it becomes pending only once the 3rd card
    // has been flipped.
    const flip = makeFlipThree()
    const revealedFreeze = makeFreeze(1)
    const game = inProgressGame(
      ['active', 'active', 'active'],
      [flip, revealedFreeze, makeNumber(4), makeNumber(6)],
    )

    let g = drawCard(deps, game)
    g = resolveAction(g, 1) // P2 is the Flip Three target

    g = drawCard(deps, g) // reveals Freeze -> queued, remaining 3 -> 2
    expect(g.forcedDraws).toEqual({ targetIndex: 1, remaining: 2 })
    expect(g.pendingAction).toBeNull()
    expect(g.actionQueue).toEqual([{ card: revealedFreeze, originIndex: 1 }])

    g = drawCard(deps, g) // number, remaining 2 -> 1
    expect(g.pendingAction).toBeNull()

    g = drawCard(deps, g) // number, remaining 1 -> 0 -> sequence ends, drain queue
    expect(g.forcedDraws).toBeNull()
    expect(g.pendingAction).toEqual({ card: revealedFreeze, originIndex: 1 })
  })

  it('interrupts the sequence on a bust, leaving the remaining cards in the deck', () => {
    // P2 (forced target) already holds a 5 and busts on the first forced
    // draw: "Interrompez la distribution s'il saute".
    const flip = makeFlipThree()
    const game = inProgressGame(
      ['active', 'active', 'active'],
      [flip, makeNumber(5, 1), makeFreeze(1), makeNumber(9)],
      { playerStateOverrides: [{}, { numberCards: [makeNumber(5, 0)] }, {}] },
    )

    let g = drawCard(deps, game)
    g = resolveAction(g, 1)
    g = drawCard(deps, g) // bust P2 -> sequence over

    expect(g.round?.playerStates[1]?.status).toBe<PlayerStatus>('busted')
    expect(g.forcedDraws).toBeNull()
    expect(g.pendingAction).toBeNull()
    expect(g.deck.map((c) => c.id)).toEqual([makeFreeze(1).id, makeNumber(9).id])
    // Turn order resumes with the player after the one who drew the card.
    expect(g.round?.activePlayerIndex).toBe(1 + 1)
  })

  it('lets a busted target still choose who receives a special card revealed before the bust', () => {
    // P2 reveals a Stop card first (queued), then busts on a 5. Per the
    // rules the busted player must target another player still in the round.
    const flip = makeFlipThree()
    const revealedFreeze = makeFreeze(1)
    const game = inProgressGame(
      ['active', 'active', 'active'],
      [flip, revealedFreeze, makeNumber(5, 1), makeNumber(9)],
      { playerStateOverrides: [{}, { numberCards: [makeNumber(5, 0)] }, {}] },
    )

    let g = drawCard(deps, game)
    g = resolveAction(g, 1)

    g = drawCard(deps, g) // reveal Stop -> queued by P2
    expect(g.actionQueue).toEqual([{ card: revealedFreeze, originIndex: 1 }])

    g = drawCard(deps, g) // bust P2 -> sequence over, Stop promoted
    expect(g.round?.playerStates[1]?.status).toBe<PlayerStatus>('busted')
    expect(g.forcedDraws).toBeNull()
    expect(g.pendingAction).toEqual({ card: revealedFreeze, originIndex: 1 })
    expect(g.deck).toEqual([makeNumber(9)])

    // P2 (busted) stops P3, who keeps their (empty) row.
    const afterFreeze = resolveAction(g, 2)
    expect(afterFreeze.round?.playerStates[2]?.status).toBe<PlayerStatus>('frozen')
    // The busted player is no longer a valid target.
    expect(() => resolveAction(g, 1)).toThrow(/must be active/)
  })

  it('stops the sequence immediately on Flip 7 even with draws still owed', () => {
    // P1 already has 6 unique numbers and is owed 3 forced draws. The
    // 7th unique completes Flip 7 and the sequence (and the round) stop.
    const six: NumberCard[] = [1, 2, 3, 4, 5, 6].map((v) => makeNumber(v as NumberValue))
    const game: GameState = {
      ...inProgressGame(['active', 'active'], [makeNumber(7)], {
        playerStateOverrides: [{ numberCards: six }],
      }),
      forcedDraws: { targetIndex: 0, remaining: 3 },
    }

    const g = drawCard(deps, game)

    expect(g.round?.playerStates[0]?.status).toBe<PlayerStatus>('flip7')
    expect(g.forcedDraws).toBeNull() // stopped early, 2 draws were owed
  })

  it('chains a Flip Three drawn during a Flip Three, then resumes the normal turn order', () => {
    // P1's turn. P1 draws FT1 and keeps it -> draws 3 cards; the 2nd is a
    // second Flip Three (FT2) which is queued and resolved AFTER P1's 3.
    // P1 then sends FT2 to P3, who draws their own 3. Once that settles,
    // normal play must resume at P2 (the seat after P1).
    const ft1 = makeFlipThree(0)
    const ft2 = makeFlipThree(1)
    const game = inProgressGame(
      ['active', 'active', 'active'],
      [ft1, makeNumber(1), ft2, makeNumber(2), makeNumber(3), makeNumber(4), makeNumber(5)],
      { activePlayerIndex: 0 },
    )

    // P1 pulls FT1; the play-phase turn already rotates to P2 for later.
    let g = drawCard(deps, game)
    expect(g.pendingAction).toEqual({ card: ft1, originIndex: 0 })
    expect(g.round?.activePlayerIndex).toBe(1)

    g = resolveAction(g, 0) // P1 keeps it for themselves
    expect(g.forcedDraws).toEqual({ targetIndex: 0, remaining: 3 })

    g = drawCard(deps, g) // forced 1: number
    g = drawCard(deps, g) // forced 2: FT2 -> queued (counts as a draw)
    expect(g.actionQueue).toEqual([{ card: ft2, originIndex: 0 }])
    g = drawCard(deps, g) // forced 3: number -> sequence ends, FT2 drains
    expect(g.forcedDraws).toBeNull()
    expect(g.pendingAction).toEqual({ card: ft2, originIndex: 0 })

    // P1 (still the origin) sends the second Flip Three to P3.
    g = resolveAction(g, 2)
    expect(g.forcedDraws).toEqual({ targetIndex: 2, remaining: 3 })

    g = drawCard(deps, g) // P3 forced 1
    g = drawCard(deps, g) // P3 forced 2
    g = drawCard(deps, g) // P3 forced 3 -> everything settles
    expect(g.forcedDraws).toBeNull()
    expect(g.pendingAction).toBeNull()
    expect(g.actionQueue).toEqual([])

    // Rows: P1 kept 2 numbers (FT2 never lands on a row), P3 got 3, P2 none.
    expect(g.round?.playerStates[0]?.numberCards).toHaveLength(2)
    expect(g.round?.playerStates[2]?.numberCards).toHaveLength(3)
    expect(g.round?.playerStates[1]?.numberCards).toHaveLength(0)

    // Normal order resumes at P2, the seat after P1.
    expect(g.round?.activePlayerIndex).toBe(1)
  })
})

// ---------- SECONDE CHANCE ----------

describe('rules: Second Chance', () => {
  it('is kept by the player who draws it', () => {
    const sc = makeSC()
    const game = inProgressGame(['active', 'active'], [sc])

    const afterDraw = drawCard(deps, game) // P1 draws the SC
    expect(afterDraw.pendingAction).toEqual({ card: sc, originIndex: 0 })

    // Only valid target is the drawer themselves (empty slot).
    const afterPlace = resolveAction(afterDraw, 0)
    expect(afterPlace.round?.playerStates[0]?.secondChance).toBe(sc)
  })

  it('protects from one duplicate then is discarded with the duplicate', () => {
    const sc = makeSC()
    const dup = makeNumber(5, 1)
    const game = inProgressGame(['active', 'active'], [dup], {
      playerStateOverrides: [{ numberCards: [makeNumber(5, 0)], secondChance: sc }],
    })

    const next = drawCard(deps, game)

    expect(next.round?.playerStates[0]?.status).toBe<PlayerStatus>('active')
    expect(next.round?.playerStates[0]?.secondChance).toBeNull()
    expect(next.discard).toEqual([dup, sc])
  })

  it('is redirected to another active player when the holder draws a second one', () => {
    const held = makeSC(0)
    const drawn = makeSC(1)
    // P1 already holds an SC and draws another; it must go to an active
    // player whose slot is empty (P2 or P3), never back to P1.
    const game = inProgressGame(['active', 'active', 'active'], [drawn], {
      playerStateOverrides: [{ secondChance: held }, {}, {}],
    })

    const afterDraw = drawCard(deps, game)
    expect(afterDraw.pendingAction).toEqual({ card: drawn, originIndex: 0 })

    const afterPlace = resolveAction(afterDraw, 2) // hand it to P3
    expect(afterPlace.round?.playerStates[0]?.secondChance).toBe(held) // unchanged
    expect(afterPlace.round?.playerStates[2]?.secondChance).toBe(drawn)
  })

  it('is discarded when every active player already holds one', () => {
    const drawn = makeSC(3)
    const game = inProgressGame(['active', 'active'], [drawn], {
      playerStateOverrides: [{ secondChance: makeSC(0) }, { secondChance: makeSC(1) }],
    })

    const afterDraw = drawCard(deps, game) // P1 draws a 3rd SC, nowhere to go
    const afterDiscard = resolveAction(afterDraw, null)

    expect(afterDiscard.discard).toContain(drawn)
    expect(afterDiscard.pendingAction).toBeNull()
  })

  it('discards every Second Chance still held at the end of the round', () => {
    const sc1 = makeSC(0)
    const sc2 = makeSC(1)
    const game = inProgressGame(['stayed', 'stayed'], [], {
      playerStateOverrides: [
        { numberCards: [makeNumber(4)], secondChance: sc1 },
        { secondChance: sc2 },
      ],
    })

    const ended = endRound(game)

    expect(ended.discard).toContain(sc1)
    expect(ended.discard).toContain(sc2)
    expect(ended.round).toBeNull()
  })
})

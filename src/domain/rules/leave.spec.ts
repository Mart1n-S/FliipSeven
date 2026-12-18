import { describe, expect, it } from 'vitest'
import { createDeck } from '@/domain/deck/createDeck'
import type { Card } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayerRoundState, type PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { getWinner, createGame } from '@/domain/rules/game'
import { removePlayer } from '@/domain/rules/leave'
import { endRound } from '@/domain/rules/round'
import type { ActionKind } from '@/domain/value-objects/ActionKind'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

const DECK_SIZE = createDeck().length

/** A round in progress with the real deck: P1, P2... with these statuses. */
function table(
  statuses: readonly PlayerStatus[],
  options: { dealer?: number; active?: number; dealQueue?: readonly number[] | null } = {},
): GameState {
  const game = createGame(
    statuses.map((_, i) => `P${i + 1}`),
    createDeck(),
  )
  const playerStates = game.players.map(
    (player, i): PlayerRoundState => ({
      ...createPlayerRoundState(player.id),
      status: statuses[i] as PlayerStatus,
    }),
  )
  return {
    ...game,
    phase: 'in-round',
    roundNumber: 1,
    dealerIndex: options.dealer ?? 0,
    round: { playerStates, activePlayerIndex: options.active ?? 0 },
    dealQueue: options.dealQueue ?? null,
  }
}

/** Take the first card of the deck that passes `test`. */
function take(game: GameState, test: (card: Card) => boolean): { card: Card; game: GameState } {
  const index = game.deck.findIndex(test)
  const card = game.deck[index]
  if (card === undefined) throw new Error('No such card left in the deck.')
  return { card, game: { ...game, deck: game.deck.filter((_, i) => i !== index) } }
}

function updateRow(
  game: GameState,
  seat: number,
  change: (state: PlayerRoundState) => PlayerRoundState,
): GameState {
  const round = game.round!
  const playerStates = round.playerStates.map((s, i) => (i === seat ? change(s) : s))
  return { ...game, round: { ...round, playerStates } }
}

/** Lay a number card, a modifier and a Seconde Chance on a row. */
function fillRow(game: GameState, seat: number, value: number): GameState {
  const number = take(game, (c) => c.kind === 'number' && c.value === value)
  const modifier = take(number.game, (c) => c.kind === 'modifier')
  const sc = take(modifier.game, (c) => c.kind === 'action' && c.action === 'second-chance')
  return updateRow(sc.game, seat, (s) => ({
    ...s,
    numberCards: [...s.numberCards, number.card as never],
    modifiers: [...s.modifiers, modifier.card as never],
    secondChance: sc.card as never,
  }))
}

function withPending(game: GameState, action: ActionKind, originIndex: number): GameState {
  const { card, game: rest } = take(game, (c) => c.kind === 'action' && c.action === action)
  return { ...rest, pendingAction: { card: card as never, originIndex } }
}

function withQueued(game: GameState, action: ActionKind, originIndex: number): GameState {
  const { card, game: rest } = take(game, (c) => c.kind === 'action' && c.action === action)
  return { ...rest, actionQueue: [...rest.actionQueue, { card: card as never, originIndex }] }
}

function withScores(game: GameState, scores: readonly number[]): GameState {
  return { ...game, players: game.players.map((p, i) => ({ ...p, totalScore: scores[i] ?? 0 })) }
}

function betweenRounds(game: GameState): GameState {
  return { ...game, phase: 'between-rounds', round: null, dealQueue: null }
}

/** Every card, wherever it is: the deck, the discard pile or the table. */
function countCards(game: GameState): number {
  const rows = (game.round?.playerStates ?? []).reduce(
    (n, s) => n + s.numberCards.length + s.modifiers.length + (s.secondChance === null ? 0 : 1),
    0,
  )
  const inFlight = (game.pendingAction === null ? 0 : 1) + game.actionQueue.length
  return game.deck.length + game.discard.length + rows + inFlight
}

const pseudos = (game: GameState) => game.players.map((p) => p.pseudo)
const statusesOf = (game: GameState) => game.round!.playerStates.map((s) => s.status)

describe('removePlayer', () => {
  it('refuses a game that is over and a seat that does not exist', () => {
    const game = table(['active', 'active', 'active'])
    expect(() => removePlayer({ ...game, phase: 'finished' }, 0)).toThrow()
    expect(() => removePlayer(game, 3)).toThrow()
    expect(() => removePlayer(game, -1)).toThrow()
    expect(() => removePlayer(game, 0.5)).toThrow()
  })

  it('takes the player and their score away between rounds', () => {
    const game = withScores(betweenRounds(table(['active', 'active', 'active'])), [40, 90, 10])
    const next = removePlayer(game, 1)
    expect(pseudos(next)).toEqual(['P1', 'P3'])
    expect(next.players.map((p) => p.totalScore)).toEqual([40, 10])
    expect(next.phase).toBe('between-rounds')
  })

  describe('during a round', () => {
    it('sends their cards to the discard pile, and keeps every card in the game', () => {
      let game = table(['active', 'active', 'active'])
      game = fillRow(game, 0, 3)
      game = fillRow(game, 1, 5)
      const next = removePlayer(game, 1)

      expect(pseudos(next)).toEqual(['P1', 'P3'])
      expect(next.round!.playerStates.map((s) => s.playerId)).toEqual(next.players.map((p) => p.id))
      expect(next.discard).toHaveLength(3)
      expect(next.round!.playerStates[0]!.numberCards).toHaveLength(1)
      expect(countCards(next)).toBe(DECK_SIZE)
    })

    it('hands the turn to the next player still in the round when it was theirs', () => {
      const game = table(['active', 'active', 'stayed', 'active'], { active: 1 })
      const next = removePlayer(game, 1)
      // P3 (now seat 1) stopped: P4 (now seat 2) plays.
      expect(next.round!.activePlayerIndex).toBe(2)
    })

    it('goes back round the table to find the next player', () => {
      const game = table(['active', 'busted', 'active'], { active: 2 })
      expect(removePlayer(game, 2).round!.activePlayerIndex).toBe(0)
    })

    it('leaves the turn with the same player when it was not theirs', () => {
      const game = table(['active', 'active', 'active', 'active'], { active: 2 })
      expect(removePlayer(game, 0).round!.activePlayerIndex).toBe(1)
      expect(removePlayer(game, 3).round!.activePlayerIndex).toBe(2)
    })

    it('discards a special card they still had to give, without moving the turn', () => {
      // P2 drew a Stop; the turn has already passed to P3.
      const game = withPending(table(['active', 'active', 'active'], { active: 2 }), 'freeze', 1)
      const next = removePlayer(game, 1)
      expect(next.pendingAction).toBeNull()
      expect(next.discard.map((c) => c.kind === 'action' && c.action)).toEqual(['freeze'])
      expect(next.round!.activePlayerIndex).toBe(1)
      expect(countCards(next)).toBe(DECK_SIZE)
    })

    it("keeps someone else's special card, with its giver's new seat", () => {
      const game = withPending(table(['active', 'active', 'active']), 'freeze', 2)
      const next = removePlayer(game, 0)
      expect(next.pendingAction?.originIndex).toBe(1)
    })

    it('stops a Trois à la suite they were receiving and brings up the next queued card', () => {
      // P1 played Trois à la suite on P3; during it, P3 revealed a Seconde
      // Chance (theirs to give), and P2's Stop from earlier waits in line.
      let game = table(['active', 'active', 'active'], { active: 1 })
      game = { ...game, forcedDraws: { targetIndex: 2, remaining: 2 } }
      game = withQueued(game, 'second-chance', 2)
      game = withQueued(game, 'freeze', 1)
      const next = removePlayer(game, 2)

      expect(next.forcedDraws).toBeNull()
      expect(next.pendingAction?.originIndex).toBe(1)
      expect(next.pendingAction?.card.kind === 'action' && next.pendingAction.card.action).toBe(
        'freeze',
      )
      expect(next.actionQueue).toEqual([])
      expect(countCards(next)).toBe(DECK_SIZE)
    })

    it('keeps a Trois à la suite going on someone else', () => {
      const game = {
        ...table(['active', 'active', 'active']),
        forcedDraws: { targetIndex: 2, remaining: 1 },
      }
      expect(removePlayer(game, 0).forcedDraws).toEqual({ targetIndex: 1, remaining: 1 })
    })

    it('moves the turn off a player who left the round once nothing is in flight', () => {
      // P2 busted during a Trois à la suite from P3, whose Stop is the last
      // card in flight; the turn was still parked on P2.
      const game = withPending(table(['active', 'busted', 'active'], { active: 1 }), 'freeze', 2)
      const next = removePlayer(game, 2)
      expect(next.pendingAction).toBeNull()
      expect(next.round!.activePlayerIndex).toBe(0)
    })

    it('does not end the round itself when nobody is left in it', () => {
      const next = removePlayer(table(['stayed', 'active', 'busted']), 1)
      expect(next.phase).toBe('in-round')
      expect(statusesOf(next)).toEqual(['stayed', 'busted'])
    })
  })

  describe('during the deal', () => {
    it('skips them when they were next to be dealt to', () => {
      const game = table(['active', 'active', 'active', 'active'], { dealQueue: [1, 2, 3, 0] })
      expect(removePlayer(game, 1).dealQueue).toEqual([1, 2, 0])
    })

    it('starts the play when they were the last one to be dealt to', () => {
      const game = table(['active', 'active', 'active'], { dealer: 2, dealQueue: [2] })
      const next = removePlayer(game, 2)
      expect(next.dealQueue).toBeNull()
      expect(next.round!.activePlayerIndex).toBe(0)
    })

    it('ends the deal turn of a player whose Trois à la suite they were receiving', () => {
      // P1 was dealt a Trois à la suite and played it on P3.
      let game = table(['active', 'active', 'active', 'active'], { dealQueue: [0, 1, 2, 3] })
      game = { ...game, forcedDraws: { targetIndex: 2, remaining: 3 } }
      const next = removePlayer(game, 2)
      expect(next.forcedDraws).toBeNull()
      expect(next.dealQueue).toEqual([1, 2])
    })

    it('lets a Trois à la suite they played finish, then deals to the next player', () => {
      // P1 was dealt a Trois à la suite, played it on P3, then left.
      let game = table(['active', 'active', 'active', 'active'], { dealQueue: [0, 1, 2, 3] })
      game = { ...game, forcedDraws: { targetIndex: 2, remaining: 3 } }
      const next = removePlayer(game, 0)
      expect(next.forcedDraws).toEqual({ targetIndex: 1, remaining: 3 })
      // The stand-in is popped once P3's draws are over; P2 is next.
      expect(next.dealQueue?.slice(1)).toEqual([0, 1, 2])
    })
  })

  describe('the dealer', () => {
    it('passes to the next seat between rounds', () => {
      const game = betweenRounds(table(['active', 'active', 'active'], { dealer: 1 }))
      expect(removePlayer(game, 1).dealerIndex).toBe(1)
      expect(removePlayer(game, 0).dealerIndex).toBe(0)
      expect(removePlayer(game, 2).dealerIndex).toBe(1)
    })

    it('wraps round when the last seat was dealing', () => {
      const game = betweenRounds(table(['active', 'active', 'active'], { dealer: 2 }))
      expect(removePlayer(game, 2).dealerIndex).toBe(0)
    })

    it('hands the next round to the seat after them when they leave mid-round', () => {
      const game = table(['active', 'stayed', 'stayed', 'stayed'], { dealer: 1 })
      const next = endRound(
        removePlayer(
          updateRow(game, 0, (s) => ({ ...s, status: 'stayed' })),
          1,
        ),
      )
      // P3 was after P2: P3 deals the next round.
      expect(next.players[next.dealerIndex]?.pseudo).toBe('P3')
    })
  })

  describe('the end of the game', () => {
    it('ends the game when a single player is left, with every card back in the game', () => {
      let game = table(['active', 'active'])
      game = fillRow(game, 0, 4)
      game = fillRow(game, 1, 6)
      game = withPending(game, 'flip-three', 0)
      const next = removePlayer(game, 1)

      expect(next.phase).toBe('finished')
      expect(getWinner(next)?.pseudo).toBe('P1')
      expect(next.round).toBeNull()
      expect(next.pendingAction).toBeNull()
      expect(next.discard).toHaveLength(7)
      expect(countCards(next)).toBe(DECK_SIZE)
    })

    it('ends the game between rounds when a tie-break was only waiting for them', () => {
      const game = withScores(betweenRounds(table(['active', 'active', 'active'])), [210, 210, 50])
      const next = removePlayer(game, 1)
      expect(next.phase).toBe('finished')
      expect(getWinner(next)?.pseudo).toBe('P1')
    })

    it('lets a tie-break round in progress be played to the end', () => {
      const game = withScores(table(['active', 'active', 'active']), [210, 210, 50])
      expect(removePlayer(game, 1).phase).toBe('in-round')
    })
  })
})

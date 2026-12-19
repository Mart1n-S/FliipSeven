import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import type { GameRepository } from '@/application/ports/GameRepository'
import type { Card } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createDeck } from '@/domain/deck/createDeck'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { BOT_THINK_MS, tableOnly, useBots } from '@/presentation/composables/useBots'
import { BOTS_STORAGE_KEY, loadBotSeats } from '@/presentation/stores/bots'
import { setGameStoreDeps, useGameStore } from '@/presentation/stores/gameStore'

const zero: RandomProvider = { nextInt: () => 0 }
class MemoryRepository implements GameRepository {
  private game: GameState | null = null
  load = () => this.game
  save = (game: GameState) => void (this.game = game)
  clear = () => void (this.game = null)
}

const DECK = createDeck()
const card = (id: string) => DECK.find((c) => c.id === id) as Card

/** Léa against Bip (seat 1) and Pixel (seat 2), the deal over, `seat` to play. */
function table(seat: number, change: (game: GameState) => GameState = (g) => g) {
  const store = useGameStore()
  store.newGame(['Léa', 'Bip', 'Pixel'], [1, 2])
  const game = store.game!
  store.game = change({
    ...game,
    dealQueue: null,
    deck: [card('number-1-0'), card('number-0-0'), ...game.deck],
    round: { ...game.round!, activePlayerIndex: seat },
  })
  return store
}

function mountBots(paused = ref(false)) {
  return mount(
    defineComponent({
      setup() {
        useBots(paused)
        return () => null
      },
    }),
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setActivePinia(createPinia())
  setGameStoreDeps({ random: zero, repository: new MemoryRepository() })
})
afterEach(() => vi.useRealTimers())

describe('useBots', () => {
  it('plays a robot turn after a moment of thought, not before', async () => {
    const store = table(1)
    const wrapper = mountBots()

    await vi.advanceTimersByTimeAsync(BOT_THINK_MS - 1)
    expect(store.game!.round!.playerStates[1]!.numberCards).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)

    // An empty row: it draws the card on top.
    expect(store.game!.round!.playerStates[1]!.numberCards.map((c) => c.id)).toEqual(['number-1-0'])
    wrapper.unmount()
  })

  it('never plays for the human', async () => {
    const store = table(0)
    const before = store.game
    const wrapper = mountBots()

    await vi.advanceTimersByTimeAsync(BOT_THINK_MS * 5)

    expect(store.game).toBe(before)
    wrapper.unmount()
  })

  it('waits for the animation on screen to end', async () => {
    const store = table(1)
    const paused = ref(true)
    const wrapper = mountBots(paused)

    await vi.advanceTimersByTimeAsync(BOT_THINK_MS * 3)
    expect(store.game!.round!.playerStates[1]!.numberCards).toHaveLength(0)

    paused.value = false
    await vi.advanceTimersByTimeAsync(BOT_THINK_MS)
    expect(store.game!.round!.playerStates[1]!.numberCards).toHaveLength(1)
    wrapper.unmount()
  })

  it('chooses by itself who gets the special card it drew', async () => {
    const store = table(2, (game) => ({
      ...game,
      pendingAction: { card: card('action-freeze-0') as never, originIndex: 2 },
    }))
    const wrapper = mountBots()

    await vi.advanceTimersByTimeAsync(BOT_THINK_MS)

    expect(store.game!.pendingAction).toBeNull()
    expect(store.game!.round!.playerStates.map((s) => s.status)).toContain('frozen')
    wrapper.unmount()
  })

  it('stops playing once the screen is gone', async () => {
    const store = table(1)
    const before = store.game
    mountBots().unmount()

    await vi.advanceTimersByTimeAsync(BOT_THINK_MS * 2)

    expect(store.game).toBe(before)
  })
})

describe('robots of a saved game', () => {
  it('are kept with the game, and forgotten with it', () => {
    const store = useGameStore()
    store.newGame(['Léa', 'Bip'], [1])
    expect(loadBotSeats()).toEqual([1])

    setActivePinia(createPinia())
    const reloaded = useGameStore()
    reloaded.loadFromStorage()
    expect(reloaded.botSeats).toEqual([1])

    reloaded.reset()
    expect(localStorage.getItem(BOTS_STORAGE_KEY)).toBeNull()
    expect(reloaded.botSeats).toEqual([])
  })

  it('are not carried over into a game without robots', () => {
    const store = useGameStore()
    store.newGame(['Léa', 'Bip'], [1])
    store.newGame(['Léa', 'Tom'])
    expect(store.botSeats).toEqual([])
    expect(loadBotSeats()).toEqual([])
  })
})

describe('tableOnly', () => {
  it('shows the robots the table, never the deck nor the discard pile', () => {
    const store = table(1)
    const seen = tableOnly(store.game!)

    expect(seen).not.toHaveProperty('deck')
    expect(seen).not.toHaveProperty('discard')
    expect(seen.round).toBe(store.game!.round)
  })
})

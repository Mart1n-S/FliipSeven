import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { GameRepository } from '@/application/ports/GameRepository'
import type { NumberCard, SecondChanceCard } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { setGameStoreDeps, useGameStore } from '@/presentation/stores/gameStore'
import GameView from '@/presentation/views/GameView.vue'

class ZeroRandom implements RandomProvider {
  nextInt(): number {
    return 0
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

function n(value: NumberValue, copy = 0): NumberCard {
  return { id: createCardId(`number-${value}-test-${copy}`), kind: 'number', value }
}

const secondChance: SecondChanceCard = {
  id: createCardId('action-second-chance-test'),
  kind: 'action',
  action: 'second-chance',
}

/**
 * Alice (195 points) has six different numbers and the next card is a
 * seventh: drawing it makes a Flip 7 that ends the round and the game.
 */
function lastDrawOfTheGame(store: ReturnType<typeof useGameStore>): void {
  store.newGame(['Alice', 'Bob'])
  const game = store.game!
  store.game = {
    ...game,
    dealQueue: null,
    players: game.players.map((p, i) => ({ ...p, totalScore: i === 0 ? 195 : 40 })),
    round: {
      activePlayerIndex: 0,
      playerStates: game.round!.playerStates.map((state, i) => ({
        ...state,
        numberCards: i === 0 ? ([1, 2, 3, 4, 5, 6] as const).map(n) : [n(10)],
        modifiers: [],
        secondChance: null,
        status: 'active' as const,
      })),
    },
    deck: [n(7), ...game.deck],
  }
}

function mountGame() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<p />' } },
      { path: '/game', name: 'game', component: GameView },
    ],
  })
  return mount(GameView, { global: { plugins: [router] } })
}

describe('GameView: the end of the last round', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    setGameStoreDeps({ random: new ZeroRandom(), repository: new InMemoryRepository() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the final table under the Flip 7 animation, then shows the podium', async () => {
    const store = useGameStore()
    lastDrawOfTheGame(store)
    const wrapper = mountGame()

    store.draw()
    await nextTick()

    expect(store.isFinished).toBe(true)
    expect(wrapper.get('[data-testid="event-splash"]').attributes('data-kind')).toBe('flip7')
    expect(wrapper.find('[data-testid="held-table"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="podium-step"]').exists()).toBe(false)

    await wrapper.get('[aria-label="Passer l\'animation"]').trigger('click')

    expect(wrapper.find('[data-testid="event-splash"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="held-table"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="podium-step"]')).toHaveLength(2)
    wrapper.unmount()
  })

  it('shows the podium at once when nothing is playing (eg. after a reload)', async () => {
    const store = useGameStore()
    lastDrawOfTheGame(store)
    store.draw()
    const wrapper = mountGame()
    await nextTick()

    expect(wrapper.find('[data-testid="event-splash"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="podium-step"]')).toHaveLength(2)
    wrapper.unmount()
  })
})

describe('GameView: a card set aside during a Trois à la suite', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    setGameStoreDeps({ random: new ZeroRandom(), repository: new InMemoryRepository() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /**
   * Bob receives a Trois à la suite: a Seconde Chance (set aside, per the
   * booklet), then a second 12. He is eliminated and must give the card to
   * someone still in the round: only Alice can take it (Chloé stopped).
   */
  function bobsTroisALaSuite(store: ReturnType<typeof useGameStore>): void {
    store.newGame(['Alice', 'Bob', 'Chloé'])
    const game = store.game!
    const rows = [
      { numbers: [n(3)], status: 'active' as const },
      { numbers: [n(9), n(8), n(12)], status: 'active' as const },
      { numbers: [n(4)], status: 'stayed' as const },
    ]
    store.game = {
      ...game,
      dealQueue: null,
      forcedDraws: { targetIndex: 1, remaining: 3 },
      round: {
        activePlayerIndex: 1,
        playerStates: game.round!.playerStates.map((state, i) => ({
          ...state,
          numberCards: rows[i]!.numbers,
          modifiers: [],
          secondChance: null,
          status: rows[i]!.status,
        })),
      },
      deck: [secondChance, n(12, 1), n(5), ...game.deck],
    }
  }

  it('lets the elimination play out before handing the Seconde Chance on', async () => {
    const store = useGameStore()
    bobsTroisALaSuite(store)
    const wrapper = mountGame()

    store.draw() // the Seconde Chance, set aside
    store.draw() // a second 12: eliminated
    await nextTick()
    expect(wrapper.get('[data-testid="event-splash"]').attributes('data-kind')).toBe('bust')

    // Alice is the only one who can take it: no choice to make, but it
    // waits for the elimination to be seen instead of replacing it.
    await vi.advanceTimersByTimeAsync(2000)
    expect(wrapper.get('[data-testid="event-splash"]').attributes('data-kind')).toBe('bust')
    expect(store.pendingAction?.card).toEqual(secondChance)

    await wrapper.get('[aria-label="Passer l\'animation"]').trigger('click')
    await vi.advanceTimersByTimeAsync(1000)

    expect(store.game?.round?.playerStates[0]?.secondChance).toEqual(secondChance)
    const splash = wrapper.get('[data-testid="event-splash"]')
    expect(splash.attributes('data-kind')).toBe('second-chance-gained')
    expect(splash.text()).toContain("Bob n'est plus dans la manche : sa Seconde Chance va à Alice.")
    wrapper.unmount()
  })
})

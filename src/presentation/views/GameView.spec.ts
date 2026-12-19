import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { GameRepository } from '@/application/ports/GameRepository'
import type { FreezeCard, NumberCard, SecondChanceCard } from '@/domain/entities/Card'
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

describe('GameView: a game against robots', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    setActivePinia(createPinia())
    setGameStoreDeps({ random: new ZeroRandom(), repository: new InMemoryRepository() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const freeze: FreezeCard = {
    id: createCardId('action-freeze-test'),
    kind: 'action',
    action: 'freeze',
  }

  /** Alice plays against Bip and Pixel; the deal is over and it is `active`'s turn. */
  function againstRobots(store: ReturnType<typeof useGameStore>, active: number): void {
    store.newGame(['Alice', 'Bip', 'Pixel'], [1, 2])
    const game = store.game!
    store.game = {
      ...game,
      dealQueue: null,
      round: {
        activePlayerIndex: active,
        playerStates: game.round!.playerStates.map((state, i) => ({
          ...state,
          numberCards: [n((i + 3) as NumberValue)],
          modifiers: [],
          secondChance: null,
          status: 'active' as const,
        })),
      },
      deck: [freeze, n(10), n(11), n(12), ...game.deck],
    }
  }

  it('gives the buttons to the human only, and lets the robot play its turn', async () => {
    const store = useGameStore()
    againstRobots(store, 0)
    const wrapper = mountGame()
    await nextTick()

    expect(wrapper.get('[data-testid="your-turn"]').text()).toBe('A toi !')
    expect(wrapper.find('[data-testid="draw-button"]').exists()).toBe(true)
    // The robots are marked at the table, and the human's own row too.
    expect(wrapper.findAll('[data-testid="bot-mark"]')).toHaveLength(2)
    expect(wrapper.text()).toContain('Alice (toi)')
    expect(wrapper.text()).not.toContain('Bip (toi)')

    store.stay()
    await nextTick()
    expect(store.game?.round?.activePlayerIndex).toBe(1)
    expect(wrapper.text()).toContain('Au tour de Bip')
    expect(wrapper.find('[data-testid="draw-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stay-button"]').exists()).toBe(false)

    // Bip draws by itself once it has thought: the Gel on top of the deck.
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.history.some((entry) => entry.kind === 'draw')).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(store.history).toContainEqual(
      expect.objectContaining({ kind: 'draw', playerPseudo: 'Bip', card: freeze }),
    )
    wrapper.unmount()
  })

  it('shows the human their own choice, with the robots marked', async () => {
    const store = useGameStore()
    againstRobots(store, 0)
    const wrapper = mountGame()

    store.draw() // Alice draws the Gel
    await nextTick()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Alice (toi)')
    expect(dialog.findAll('[data-testid="bot-mark"]')).toHaveLength(2)

    // Nobody plays in Alice's place: the choice waits for her.
    await vi.advanceTimersByTimeAsync(5000)
    expect(store.pendingAction).toEqual({ card: freeze, originIndex: 0 })
    wrapper.unmount()
  })

  it('lets the robot who drew a Gel choose its target, without showing the choice', async () => {
    const store = useGameStore()
    againstRobots(store, 1)
    const wrapper = mountGame()

    store.draw() // Bip draws the Gel: three players can take it
    await nextTick()
    expect(store.pendingAction).toEqual({ card: freeze, originIndex: 1 })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(5000)
    expect(store.pendingAction).toBeNull()
    const frozen = store.game?.round?.playerStates.filter((state) => state.status === 'frozen')
    expect(frozen).toHaveLength(1)
    wrapper.unmount()
  })
})

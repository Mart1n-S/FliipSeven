import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import type { GameRepository } from '@/application/ports/GameRepository'
import type { GameState } from '@/domain/entities/GameState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { useAutoDeal } from '@/presentation/composables/useAutoDeal'
import { setGameStoreDeps, useGameStore } from '@/presentation/stores/gameStore'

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

/** Mount a host component that drives the deal like the game screen does. */
function mountDealer(paused = ref(false)) {
  const Host = defineComponent({
    setup() {
      useAutoDeal(100, paused)
      return () => null
    },
  })
  return mount(Host)
}

describe('useAutoDeal', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    setGameStoreDeps({ random: new ZeroRandom(), repository: new InMemoryRepository() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('deals the initial cards one after the other', async () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const before = store.game!.dealQueue!.length
    mountDealer()

    vi.advanceTimersByTime(100)
    await nextTick()

    expect(store.game!.dealQueue?.length ?? 0).toBeLessThan(before)
  })

  it('holds the deal while an animation plays, then resumes', async () => {
    const store = useGameStore()
    store.newGame(['Alice', 'Bob'])
    const before = store.game!.dealQueue!.length
    const paused = ref(true)
    mountDealer(paused)

    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(store.game!.dealQueue?.length).toBe(before)

    paused.value = false
    await nextTick()
    vi.advanceTimersByTime(100)
    await nextTick()
    expect(store.game!.dealQueue?.length ?? 0).toBeLessThan(before)
  })
})

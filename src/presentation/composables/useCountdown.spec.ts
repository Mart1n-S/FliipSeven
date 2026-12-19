import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import type { TurnClock } from '@/infrastructure/multiplayer/protocol'
import { useCountdown } from '@/presentation/composables/useCountdown'

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts down from the moment the clock is received', async () => {
    const clock = ref<TurnClock | null>(null)
    const scope = effectScope()
    const countdown = scope.run(() => useCountdown(() => clock.value))!
    expect(countdown.value).toBeNull()

    clock.value = { totalMs: 30_000, leftMs: 30_000 }
    await nextTick()
    expect(countdown.value).toEqual({ totalMs: 30_000, leftMs: 30_000 })

    vi.advanceTimersByTime(12_000)
    expect(countdown.value?.leftMs).toBe(18_000)
    vi.advanceTimersByTime(60_000)
    expect(countdown.value?.leftMs).toBe(0)
    scope.stop()
  })

  it('starts over with each clock the server sends, and stops without one', async () => {
    const clock = ref<TurnClock | null>({ totalMs: 30_000, leftMs: 30_000 })
    const scope = effectScope()
    const countdown = scope.run(() => useCountdown(() => clock.value))!
    vi.advanceTimersByTime(20_000)

    clock.value = { totalMs: 20_000, leftMs: 20_000 }
    await nextTick()
    expect(countdown.value).toEqual({ totalMs: 20_000, leftMs: 20_000 })

    clock.value = null
    await nextTick()
    expect(countdown.value).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    scope.stop()
  })
})

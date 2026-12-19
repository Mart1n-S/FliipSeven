import { computed, onScopeDispose, ref, watch, type ComputedRef } from 'vue'
import type { TurnClock } from '@/infrastructure/multiplayer/protocol'

/** A countdown as the screen shows it. */
export interface Countdown {
  /** What is left (ms). More than `totalMs` while the countdown waits for an animation. */
  readonly leftMs: number
  readonly totalMs: number
}

/** How often the countdown on screen moves (ms). */
const TICK_MS = 250

/**
 * Count down a clock sent by the server, from the moment this phone
 * receives it: the server sends durations, because the phones' clocks do
 * not agree with its own. Each new state of the game brings a fresh clock.
 * `null` while no clock runs.
 */
export function useCountdown(source: () => TurnClock | null): ComputedRef<Countdown | null> {
  const now = ref(Date.now())
  const running = ref<{ endsAt: number; totalMs: number } | null>(null)
  let ticker: ReturnType<typeof setInterval> | undefined

  watch(
    source,
    (clock) => {
      clearInterval(ticker)
      now.value = Date.now()
      running.value =
        clock === null ? null : { endsAt: now.value + clock.leftMs, totalMs: clock.totalMs }
      if (clock !== null) ticker = setInterval(() => (now.value = Date.now()), TICK_MS)
    },
    { immediate: true },
  )
  onScopeDispose(() => clearInterval(ticker))

  return computed(() => {
    const clock = running.value
    if (clock === null) return null
    return { leftMs: Math.max(0, clock.endsAt - now.value), totalMs: clock.totalMs }
  })
}

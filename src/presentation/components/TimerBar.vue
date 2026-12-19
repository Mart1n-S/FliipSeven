<script setup lang="ts">
import { computed } from 'vue'

/**
 * The time left to play, online: a bar that empties, mint then red in the
 * last seconds, with the seconds spelled out. Full while the countdown
 * waits for an animation to end.
 */
const props = defineProps<{
  leftMs: number
  totalMs: number
}>()

/** Under this, the bar turns red (ms). */
const HURRY_MS = 10_000

const shownMs = computed(() => Math.min(props.leftMs, props.totalMs))
const fraction = computed(() => (props.totalMs > 0 ? shownMs.value / props.totalMs : 0))
const seconds = computed(() => Math.ceil(shownMs.value / 1000))
const hurry = computed(() => shownMs.value <= HURRY_MS)
</script>

<template>
  <div
    class="flex items-center gap-2"
    role="timer"
    :aria-label="`Temps restant : ${seconds} secondes`"
    data-testid="turn-timer"
    :data-hurry="hurry"
  >
    <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-overlay">
      <div
        class="h-full rounded-full transition-[width] duration-300 ease-linear motion-reduce:transition-none"
        :class="hurry ? 'bg-status-busted' : 'bg-status-active'"
        :style="{ width: `${fraction * 100}%` }"
        data-testid="turn-timer-fill"
      />
    </div>
    <span
      class="w-9 shrink-0 text-right text-xs font-semibold tabular-nums"
      :class="hurry ? 'text-status-busted-text' : 'text-text-secondary'"
      aria-hidden="true"
      >{{ seconds }} s</span
    >
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    pseudo: string
    /**
     * Seat index of the player (their position at the table). Drives the
     * avatar color, cycled every 8 seats. `null` renders a neutral avatar.
     */
    seat?: number | null
    size?: 'xs' | 'sm' | 'md' | 'lg'
    /** Show the dealer token ("D") on the avatar. */
    dealer?: boolean
  }>(),
  { seat: null, size: 'md', dealer: false },
)

/** Number of distinct seat colors defined in main.css (`.seat-0` ... `.seat-7`). */
const SEAT_COLORS = 8

/**
 * One letter is enough next to the full pseudo: the color does the rest.
 * A purely numeric seed (the seat number shown while a pseudo is still
 * empty on the setup screen) is kept whole so "12" does not become "1".
 */
const initial = computed(() => {
  const trimmed = props.pseudo.trim()
  if (trimmed.length === 0) return '?'
  if (/^\d+$/.test(trimmed)) return trimmed.slice(0, 2)
  const first = Array.from(trimmed)[0] ?? '?'
  return first.toLocaleUpperCase('fr-FR')
})

const seatClass = computed(() =>
  props.seat === null
    ? 'seat-none'
    : `seat-${((props.seat % SEAT_COLORS) + SEAT_COLORS) % SEAT_COLORS}`,
)

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'size-[22px] text-[11px]'
    case 'sm':
      return 'size-8 text-sm'
    case 'lg':
      return 'size-10 text-base md:size-12 md:text-lg'
    case 'md':
    default:
      return 'size-9 text-[15px] lg:size-10 lg:text-base'
  }
})
</script>

<template>
  <span
    :class="[sizeClass, seatClass]"
    class="relative inline-flex shrink-0 items-center justify-center rounded-full bg-(--seat-bg) font-bold text-(--seat-fg) select-none"
    aria-hidden="true"
  >
    {{ initial }}
    <span
      v-if="dealer"
      class="absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full border-2 border-surface-raised bg-text-primary text-[9px] leading-none font-bold text-surface-raised"
      title="Donneur"
      data-testid="dealer-token"
      >D</span
    >
  </span>
</template>

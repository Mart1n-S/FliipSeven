<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Card } from '@/domain/entities/Card'
import type { ActionKind } from '@/domain/value-objects/ActionKind'
import { getCardImageUrl, getCardLabel } from '@/presentation/assets/cardImages'

const props = withDefaults(
  defineProps<{
    card: Card
    /**
     * xs: history and round-end thumbnails. sm: a player's row (7 cards fit
     * on one line of a phone, larger from the lg breakpoint). md: modal
     * header. lg: the action-card animations.
     */
    size?: 'xs' | 'sm' | 'md' | 'lg'
    /** Trigger the freshly-drawn flash animation. */
    highlight?: boolean
  }>(),
  { size: 'md', highlight: false },
)

const url = computed(() => getCardImageUrl(props.card))
const label = computed(() => getCardLabel(props.card))

/**
 * Set when the image cannot be loaded: offline before the app finished
 * caching its files, for instance. The card is then drawn with its number
 * or symbol, so the game stays playable.
 */
const failed = ref(false)
watch(url, () => {
  failed.value = false
})

/** What the drawn card shows: a number, a bonus, or a special card's symbol. */
const face = computed(() => {
  const card = props.card
  if (card.kind === 'number') return { kind: 'number' as const, text: String(card.value) }
  if (card.kind === 'modifier') {
    return {
      kind: 'modifier' as const,
      text: card.modifier === 'fois-2' ? '×2' : `+${card.modifier.replace('plus-', '')}`,
    }
  }
  return { kind: card.action }
})

/** Same colors as the cards of the home examples. */
const ACTION_CLASS: Record<ActionKind, string> = {
  'second-chance': 'bg-accent-second text-white',
  freeze: 'bg-[#e5383b] text-white',
  'flip-three': 'bg-accent-three text-white',
}

const faceClass = computed(() => {
  const card = props.card
  if (card.kind === 'number') return `seat-${card.value % 8} bg-(--seat-bg) text-(--seat-fg)`
  if (card.kind === 'modifier') return 'bg-status-active/20 text-status-active-text'
  return ACTION_CLASS[card.action]
})

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'w-[30px] h-[43px] rounded-[5px]'
    case 'sm':
      return 'w-9 h-[52px] rounded-md lg:w-11 lg:h-16 lg:rounded-lg'
    case 'lg':
      return 'w-24 h-[137px] rounded-xl'
    case 'md':
    default:
      return 'w-14 h-20 rounded-lg'
  }
})
</script>

<template>
  <img
    v-if="url && !failed"
    :src="url"
    :alt="label"
    :class="[sizeClass, highlight ? 'card-flash-in' : '']"
    class="object-cover shadow-sm ring-1 ring-surface-border select-none"
    draggable="false"
    @error="failed = true"
  />
  <!-- Drawn card, when the image is missing or cannot be loaded. Sizes are in
       container units (cqw) so the symbol fits every card size. -->
  <span
    v-else
    role="img"
    :aria-label="label"
    :class="[sizeClass, highlight ? 'card-flash-in' : '']"
    class="@container relative block shrink-0 bg-surface-raised shadow-sm ring-1 ring-surface-border select-none"
    data-testid="card-drawn"
    :data-kind="face.kind"
  >
    <span
      class="absolute inset-[7%] flex items-center justify-center rounded-[inherit] font-display leading-none font-black"
      :class="faceClass"
    >
      <span v-if="face.kind === 'number'" class="text-[56cqw]">{{ face.text }}</span>
      <span v-else-if="face.kind === 'modifier'" class="text-[38cqw]">{{ face.text }}</span>
      <span
        v-else-if="face.kind === 'freeze'"
        class="font-sans text-[24cqw] font-black tracking-tight"
        >STOP</span
      >
      <svg
        v-else-if="face.kind === 'second-chance'"
        viewBox="0 0 24 24"
        class="size-[52cqw]"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.5.2.4.8.4 1 0 .7-1.3 2.2-2.5 4.3-2.5 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z"
        />
      </svg>
      <svg
        v-else
        viewBox="0 0 24 24"
        class="size-[60cqw]"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <!-- Trois à la suite: three cards fanned out, the front one filled. -->
        <rect x="3" y="8" width="9" height="13" rx="1.5" fill="var(--color-accent-three)" />
        <rect x="8" y="5.5" width="9" height="13" rx="1.5" fill="var(--color-accent-three)" />
        <rect x="13" y="3" width="9" height="13" rx="1.5" fill="currentColor" />
      </svg>
    </span>
  </span>
</template>

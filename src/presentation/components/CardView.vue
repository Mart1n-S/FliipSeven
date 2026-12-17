<script setup lang="ts">
import { computed } from 'vue'
import type { Card } from '@/domain/entities/Card'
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
    v-if="url"
    :src="url"
    :alt="label"
    :class="[sizeClass, highlight ? 'card-flash-in' : '']"
    class="object-cover shadow-sm ring-1 ring-surface-border select-none"
    draggable="false"
  />
  <!-- Fallback if the image asset is missing -->
  <span
    v-else
    :class="[sizeClass, highlight ? 'card-flash-in' : '']"
    class="flex items-center justify-center bg-surface-overlay text-xs text-text-secondary ring-1 ring-surface-border select-none"
    :aria-label="label"
  >
    ?
  </span>
</template>

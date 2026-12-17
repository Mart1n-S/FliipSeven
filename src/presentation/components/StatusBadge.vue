<script setup lang="ts">
import { computed } from 'vue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

const props = withDefaults(
  defineProps<{
    status: PlayerStatus
    /**
     * The player whose turn it is. An `active` player only gets a badge
     * when it is their turn: a badge on every seat still in the round
     * would be noise.
     */
    isTurn?: boolean
  }>(),
  { isTurn: false },
)

interface BadgeStyle {
  readonly label: string
  readonly classes: string
}

const TURN: BadgeStyle = {
  label: 'À son tour',
  classes: 'bg-status-active/15 text-status-active-text',
}

/** Maps player status to its chip label and color. `null` means no badge. */
const styleByStatus: Record<PlayerStatus, BadgeStyle | null> = {
  active: null,
  stayed: {
    label: 'Stop',
    classes: 'bg-surface-overlay text-text-secondary',
  },
  busted: {
    label: 'Éliminé',
    classes: 'bg-status-busted/15 text-status-busted-text',
  },
  // Stopped by a Stop action card (keeps the points, like `stayed`).
  frozen: {
    label: 'Arrêté',
    classes: 'bg-status-frozen/15 text-status-frozen-text',
  },
  flip7: {
    label: 'Flip 7',
    classes: 'bg-status-flip7/20 text-status-flip7-text',
  },
}

const badge = computed(() =>
  props.status === 'active' && props.isTurn ? TURN : styleByStatus[props.status],
)
</script>

<template>
  <span
    v-if="badge"
    class="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
    :class="badge.classes"
    >{{ badge.label }}</span
  >
</template>

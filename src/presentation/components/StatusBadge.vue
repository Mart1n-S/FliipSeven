<script setup lang="ts">
import { computed } from 'vue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'
import PadlockIcon from '@/presentation/components/PadlockIcon.vue'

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

/**
 * Maps a status to its chip. `null` means no chip: no badge for a player
 * still in the round, and a ribbon instead for a Stop card or a doublon.
 */
const chipByStatus: Record<PlayerStatus, BadgeStyle | null> = {
  active: null,
  // A voluntary stop: worded apart from the Stop card.
  stayed: {
    label: 'Points gardés',
    classes: 'bg-surface-overlay text-text-secondary',
  },
  busted: null,
  frozen: null,
  flip7: {
    label: 'Flip 7',
    classes: 'bg-status-flip7/20 text-status-flip7-text',
  },
  // Online: away, sitting the round out.
  paused: {
    label: 'En pause',
    classes: 'border border-dashed border-text-tertiary/60 text-text-tertiary',
  },
}

const chip = computed(() =>
  props.status === 'active' && props.isTurn ? TURN : chipByStatus[props.status],
)
</script>

<template>
  <!-- Hit by a Stop card: the ribbon and the padlock of the card. -->
  <span v-if="status === 'frozen'" class="ribbon ribbon-stop" data-testid="ribbon-stop">
    <PadlockIcon class="h-[13px] w-[12px]" />
    <span class="sr-only">Carte </span>Stop</span
  >
  <span v-else-if="status === 'busted'" class="ribbon ribbon-doublon" data-testid="ribbon-doublon"
    >Doublon</span
  >
  <span
    v-else-if="chip"
    class="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
    :class="chip.classes"
    >{{ chip.label }}</span
  >
</template>

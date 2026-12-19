<script setup lang="ts">
import { computed } from 'vue'
import type { Player } from '@/domain/entities/Player'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { calculateRoundScore } from '@/domain/rules/score'
import type { CardId } from '@/domain/value-objects/CardId'
import Avatar from '@/presentation/components/Avatar.vue'
import CardView from '@/presentation/components/CardView.vue'
import StatusBadge from '@/presentation/components/StatusBadge.vue'

const props = defineProps<{
  player: Player
  /** Seat index of the player: drives the avatar color. */
  seat: number
  state: PlayerRoundState | null
  isActive: boolean
  isDealer: boolean
  /** When set, the matching card on the row plays the flash-in animation. */
  highlightedCardId?: CardId | null
  /** Online: this phone's own row. */
  isYou?: boolean
  /** Online: the player has lost their connection. */
  away?: boolean
  /** Online: someone else is choosing, and this player may receive the card. */
  targetable?: boolean
}>()

/** Points of the round so far: the big number of the row. */
const roundScore = computed(() => (props.state ? calculateRoundScore(props.state).total : 0))

/**
 * The game total the player would have if the round ended now, spelled
 * out under the round score ("64 + 17 = 81") so nobody has to add it up
 * in their head.
 */
const provisionalTotal = computed(() => props.player.totalScore + roundScore.value)

const isBusted = computed(() => props.state?.status === 'busted')

/** Tinted only for the seat to watch and the Flip 7; an eliminated player fades. */
const scoreColor = computed(() => {
  if (props.isActive) return 'text-status-active-text'
  if (props.state?.status === 'flip7') return 'text-status-flip7-text'
  if (isBusted.value) return 'text-text-tertiary'
  return 'text-text-primary'
})

/**
 * Container styling: a mint ring on the seat whose turn it is, a gold ring
 * on a Flip 7, and an eliminated player fades back.
 */
const containerClass = computed(() => {
  if (props.targetable) return 'ring-2 ring-accent-info shadow-lg shadow-accent-info/15'
  if (props.isActive) return 'ring-2 ring-status-active shadow-lg shadow-status-active/15'
  if (props.state?.status === 'flip7') return 'ring-2 ring-status-flip7'
  if (isBusted.value) return 'ring-1 ring-surface-border opacity-60'
  return 'ring-1 ring-surface-border'
})

const isEmpty = computed(
  () =>
    props.state !== null &&
    props.state.numberCards.length === 0 &&
    props.state.modifiers.length === 0 &&
    props.state.secondChance === null,
)
</script>

<template>
  <article
    class="rounded-2xl bg-surface-raised px-3 py-2.5 transition-shadow duration-200 lg:px-3.5 lg:py-3"
    :class="containerClass"
    :aria-current="isActive ? 'true' : undefined"
  >
    <div class="flex items-center gap-2.5 lg:gap-3">
      <Avatar :pseudo="player.pseudo" :seat="seat" :dealer="isDealer" size="md" />

      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="truncate text-[15px] font-semibold text-text-primary lg:text-base">
          {{ player.pseudo }}
          <span v-if="isYou" class="font-normal text-text-tertiary">(toi)</span>
        </span>
        <span v-if="isDealer" class="sr-only">(donneur)</span>
        <span v-if="targetable" class="sr-only" data-testid="targetable"
          >(peut recevoir la carte)</span
        >
        <span
          v-if="away"
          class="shrink-0 text-[12px] font-semibold text-status-busted-text"
          data-testid="away"
          >Déconnecté</span
        >
        <StatusBadge v-if="state" :status="state.status" :is-turn="isActive" />
      </div>

      <!-- The round score, big; under it the provisional game total, spelled out. -->
      <div class="flex shrink-0 flex-col items-end" aria-hidden="true">
        <span class="flex items-baseline gap-1">
          <span class="text-[11px] text-text-tertiary lg:text-xs">manche</span>
          <span
            class="font-display text-[30px] leading-none font-extrabold tabular-nums lg:text-[34px]"
            :class="scoreColor"
            data-testid="round-score"
            >{{ roundScore }}</span
          >
        </span>
        <span
          class="mt-0.5 text-xs text-text-tertiary tabular-nums lg:text-[13px]"
          data-testid="provisional-total"
          >{{ player.totalScore }} + {{ roundScore }} =
          <span class="font-semibold text-text-primary">{{ provisionalTotal }}</span></span
        >
      </div>
      <span class="sr-only">
        {{ roundScore }} points cette manche. Total provisoire : {{ provisionalTotal }} points ({{
          player.totalScore
        }}
        avant la manche, plus {{ roundScore }}).
      </span>
    </div>

    <!-- Cards, aligned under the pseudo: numbers, then bonus, then Seconde Chance. -->
    <div
      v-if="state && !isEmpty"
      class="mt-2 flex flex-wrap items-center gap-1 pl-[46px] lg:mt-2.5 lg:gap-1.5 lg:pl-[52px]"
    >
      <CardView
        v-for="card in state.numberCards"
        :key="card.id"
        :card="card"
        size="sm"
        :highlight="card.id === highlightedCardId"
      />
      <CardView
        v-for="card in state.modifiers"
        :key="card.id"
        :card="card"
        size="sm"
        :highlight="card.id === highlightedCardId"
      />
      <CardView
        v-if="state.secondChance"
        :card="state.secondChance"
        size="sm"
        :highlight="state.secondChance.id === highlightedCardId"
      />
    </div>

    <p v-else-if="state" class="mt-1 pl-[46px] text-[13px] text-text-tertiary lg:pl-[52px]">
      Aucune carte pour l'instant
    </p>
  </article>
</template>

<script setup lang="ts">
import { onClickOutside } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import type { Player } from '@/domain/entities/Player'
import type { PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { calculateRoundScore } from '@/domain/rules/score'
import type { ActionKind } from '@/domain/value-objects/ActionKind'
import type { CardId } from '@/domain/value-objects/CardId'
import Avatar from '@/presentation/components/Avatar.vue'
import CardView from '@/presentation/components/CardView.vue'
import ModeIcon from '@/presentation/components/ModeIcon.vue'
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
  /** Online, or against robots: this phone's own row. */
  isYou?: boolean
  /** Against robots: a seat the phone plays by itself. */
  isBot?: boolean
  /** Online: the player has lost their connection. */
  away?: boolean
  /**
   * Online: someone is choosing who receives their special card, and this
   * player may: the card, and this player's place (`order`) among the
   * `count` possible ones.
   */
  target?: { card: ActionKind; order: number; count: number } | null
  /** Trois à la suite: the cards this player must still receive. */
  forcedRemaining?: number | null
}>()

/** Cards of a Trois à la suite. */
const FORCED_TOTAL = 3

/** The Trois à la suite cards already received, out of {@link FORCED_TOTAL}. */
const forcedReceived = computed(() =>
  Math.max(0, FORCED_TOTAL - Math.min(props.forcedRemaining ?? 0, FORCED_TOTAL)),
)

/** Points of the round so far: the big number of the row. */
const roundScore = computed(() => (props.state ? calculateRoundScore(props.state).total : 0))

/**
 * The game total the player would have if the round ended now, spelled
 * out under the round score ("64 + 17 = 81") so nobody has to add it up
 * in their head.
 */
const provisionalTotal = computed(() => props.player.totalScore + roundScore.value)

const isBusted = computed(() => props.state?.status === 'busted')
const isFrozen = computed(() => props.state?.status === 'frozen')
const isPaused = computed(() => props.state?.status === 'paused')

/** Time for the glow to go round every possible player once (s). */
const SWEEP_STEP_S = 0.5
const SWEEP_MIN_S = 1.6

/** The glow of the possible players goes from one to the next, as if the card hesitated. */
const targetStyle = computed(() => {
  const target = props.target
  if (!target) return undefined
  const sweep = Math.max(SWEEP_MIN_S, target.count * SWEEP_STEP_S)
  return {
    animationDuration: `${sweep}s`,
    animationDelay: `${(target.order * sweep) / target.count}s`,
  }
})

/** On a doublon: the two cards of the same number. */
const duplicateIds = computed<ReadonlySet<CardId>>(() => {
  const state = props.state
  if (state === null || state.status !== 'busted') return new Set()
  const count = new Map<number, number>()
  for (const card of state.numberCards) count.set(card.value, (count.get(card.value) ?? 0) + 1)
  return new Set(state.numberCards.filter((c) => (count.get(c.value) ?? 0) > 1).map((c) => c.id))
})

/** The second copy, the card that eliminated the player: it is drawn torn. */
const bustCardId = computed<CardId | null>(() => {
  const duplicates = (props.state?.numberCards ?? []).filter((c) => duplicateIds.value.has(c.id))
  return duplicates.at(-1)?.id ?? null
})

/** The two halves of the torn card, along the same jagged line. */
const TEAR_LEFT = {
  clipPath: 'polygon(0 0, 52% 0, 46% 17%, 56% 33%, 45% 50%, 55% 67%, 46% 84%, 52% 100%, 0 100%)',
  transform: 'translateX(-2px) rotate(-5deg)',
}
const TEAR_RIGHT = {
  clipPath:
    'polygon(52% 0, 100% 0, 100% 100%, 52% 100%, 46% 84%, 55% 67%, 45% 50%, 56% 33%, 46% 17%)',
  transform: 'translateX(3px) rotate(6deg)',
}

/**
 * Cards of a player out of the round: on a doublon the two identical cards
 * stand out in red and the rest fades; after a Stop card they dim a little.
 */
function cardClass(id: CardId): string {
  if (isBusted.value) return duplicateIds.value.has(id) ? 'ring-2 ring-status-busted' : 'opacity-45'
  if (isFrozen.value) return 'opacity-80'
  return ''
}

/** Tinted only for the seat to watch and the Flip 7; an eliminated player fades. */
const scoreColor = computed(() => {
  if (props.isActive) return 'text-status-active-text'
  if (props.state?.status === 'flip7') return 'text-status-flip7-text'
  if (isBusted.value) return 'text-text-tertiary'
  return 'text-text-primary'
})

/**
 * Container styling: a mint ring on the seat whose turn it is, a gold ring
 * on a Flip 7, the light blue of the Stop card, a red tint on a doublon.
 * The possible players for a special card glow in the color of the card.
 */
const containerClass = computed(() => {
  if (props.target) return `target-glow target-${props.target.card}`
  if (isPaused.value) return 'opacity-60 ring-1 ring-surface-border'
  if (props.forcedRemaining) return 'ring-2 ring-accent-three shadow-lg shadow-accent-three/20'
  if (props.isActive) return 'ring-2 ring-status-active shadow-lg shadow-status-active/15'
  if (props.state?.status === 'flip7') return 'ring-2 ring-status-flip7'
  if (isFrozen.value) return 'row-stop ring-1 ring-status-frozen/60'
  if (isBusted.value) return 'row-doublon ring-1 ring-status-busted/35'
  return 'ring-1 ring-surface-border'
})

/** The "D" of the dealer, explained on a tap (it closes by itself). */
const dealerHelp = ref(false)
const dealerButton = useTemplateRef<HTMLElement>('dealerButton')
let dealerHelpTimer: ReturnType<typeof setTimeout> | undefined

function toggleDealerHelp(): void {
  dealerHelp.value = !dealerHelp.value
  clearTimeout(dealerHelpTimer)
  if (dealerHelp.value) dealerHelpTimer = setTimeout(() => (dealerHelp.value = false), 6000)
}

onClickOutside(dealerButton, () => (dealerHelp.value = false))
onBeforeUnmount(() => clearTimeout(dealerHelpTimer))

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
    class="relative rounded-2xl bg-surface-raised px-3 py-2.5 transition-shadow duration-200 lg:px-3.5 lg:py-3"
    :class="containerClass"
    :style="targetStyle"
    :aria-current="isActive ? 'true' : undefined"
  >
    <div class="flex items-center gap-2.5 lg:gap-3">
      <button
        v-if="isDealer"
        ref="dealerButton"
        type="button"
        class="shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-accent-info focus-visible:outline-none"
        :aria-expanded="dealerHelp"
        aria-label="D : cette personne distribue les cartes. Afficher l'explication"
        data-testid="dealer-help-button"
        @click="toggleDealerHelp"
      >
        <Avatar :pseudo="player.pseudo" :seat="seat" dealer size="md" />
      </button>
      <Avatar v-else :pseudo="player.pseudo" :seat="seat" size="md" />

      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="truncate text-[15px] font-semibold text-text-primary lg:text-base">
          {{ player.pseudo }}
          <span v-if="isYou" class="font-normal text-text-tertiary">(toi)</span>
        </span>
        <template v-if="isBot">
          <ModeIcon
            mode="robots"
            class="size-4 shrink-0 text-text-tertiary"
            data-testid="bot-mark"
          />
          <span class="sr-only">(robot)</span>
        </template>
        <span v-if="target" class="sr-only" data-testid="targetable">(peut recevoir la carte)</span>
        <span
          v-if="away"
          class="shrink-0 text-[12px] font-semibold text-status-busted-text"
          data-testid="away"
          >Déconnecté</span
        >
        <span
          v-if="forcedRemaining"
          class="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-three/15 py-0.5 pr-2 pl-2 text-xs font-semibold whitespace-nowrap text-accent-three-text"
          data-testid="forced-counter"
        >
          <span class="sr-only"
            >Trois à la suite : encore {{ forcedRemaining }}
            {{ forcedRemaining > 1 ? 'cartes' : 'carte' }} à recevoir</span
          >
          <span aria-hidden="true">3 à la suite</span>
          <span
            v-for="slot in FORCED_TOTAL"
            :key="slot"
            class="size-2 rounded-full"
            :class="slot <= forcedReceived ? 'bg-accent-three' : 'ring-1 ring-accent-three/70'"
            :data-filled="slot <= forcedReceived"
            aria-hidden="true"
          />
        </span>
        <StatusBadge v-else-if="state" :status="state.status" :is-turn="isActive" />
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

    <p
      v-if="dealerHelp"
      class="absolute top-[52px] left-2 z-10 w-60 rounded-xl bg-text-primary px-3 py-2 text-[13px] leading-snug text-surface-raised shadow-lg lg:top-[58px]"
      role="status"
      data-testid="dealer-help"
    >
      <strong>D</strong> : cette personne distribue les cartes. La manche commence par la personne
      d'après.
    </p>

    <!-- Cards, aligned under the pseudo: numbers, then bonus, then Seconde Chance. -->
    <div
      v-if="state && !isEmpty"
      class="mt-2 flex flex-wrap items-center gap-1 pl-[46px] lg:mt-2.5 lg:gap-1.5 lg:pl-[52px]"
    >
      <span
        v-for="card in state.numberCards"
        :key="card.id"
        class="relative inline-flex rounded-md lg:rounded-lg"
        :class="cardClass(card.id)"
        :data-duplicate="duplicateIds.has(card.id) || undefined"
        data-testid="number-slot"
      >
        <template v-if="card.id === bustCardId">
          <span :style="TEAR_LEFT" data-testid="torn-card"
            ><CardView :card="card" size="sm"
          /></span>
          <span class="absolute inset-0" :style="TEAR_RIGHT" aria-hidden="true">
            <CardView :card="card" size="sm" />
          </span>
        </template>
        <CardView v-else :card="card" size="sm" :highlight="card.id === highlightedCardId" />
      </span>
      <CardView
        v-for="card in state.modifiers"
        :key="card.id"
        :class="cardClass(card.id)"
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
      {{ isPaused ? 'Ne joue pas cette manche' : "Aucune carte pour l'instant" }}
    </p>
  </article>
</template>

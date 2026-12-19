<script setup lang="ts">
import { computed } from 'vue'
import type { ActionCard } from '@/domain/entities/Card'
import Avatar from '@/presentation/components/Avatar.vue'
import CardView from '@/presentation/components/CardView.vue'
import ModeIcon from '@/presentation/components/ModeIcon.vue'
import TimerBar from '@/presentation/components/TimerBar.vue'
import type { TargetChoice } from '@/presentation/composables/useActionResolution'
import type { Countdown } from '@/presentation/composables/useCountdown'

const props = withDefaults(
  defineProps<{
    card: ActionCard
    originPseudo: string
    choices: readonly TargetChoice[]
    /** Online: the time left to choose. */
    timer?: Countdown | null
  }>(),
  { timer: null },
)

defineEmits<{
  select: [index: number]
}>()

interface Prompt {
  readonly title: string
  readonly subtitle: string
  readonly cardLabel: string
  /** Hover / focus ring of the choices, in the card's color. */
  readonly accent: string
}

const promptByAction = computed<Prompt>(() => {
  const action = props.card.action
  switch (action) {
    case 'freeze':
      return {
        title: 'Cibler un joueur',
        subtitle: `${props.originPseudo} doit choisir qui arrêter`,
        cardLabel: 'Carte Stop : le joueur sort de la manche et garde ses points.',
        accent: 'hover:ring-status-frozen focus-visible:ring-status-frozen',
      }
    case 'flip-three':
      return {
        title: 'Cibler un joueur',
        subtitle: `${props.originPseudo} doit choisir qui pioche 3 cartes`,
        cardLabel: 'Carte Trois à la suite : le joueur reçoit les 3 prochaines cartes.',
        accent: 'hover:ring-accent-three focus-visible:ring-accent-three',
      }
    case 'second-chance':
      return {
        title: 'Donner la Seconde Chance',
        subtitle: `${props.originPseudo} doit transmettre sa Seconde Chance`,
        cardLabel: 'Carte Seconde Chance : protège d’un doublon.',
        accent: 'hover:ring-accent-second focus-visible:ring-accent-second',
      }
    default: {
      const _exhaustive: never = action
      return { title: String(_exhaustive), subtitle: '', cardLabel: '', accent: '' }
    }
  }
})

function hasCards(choice: TargetChoice): boolean {
  const { numberCards, modifiers, secondChance } = choice.hand
  return numberCards.length + modifiers.length > 0 || secondChance !== null
}

function points(n: number): string {
  return n <= 1 ? `${n} point` : `${n} points`
}

/** Game total if the round ended now: the total before it plus the round. */
function provisional(choice: TargetChoice): number {
  return choice.total + choice.roundScore
}

/** Screen readers get the scores in words instead of bare numbers. */
function ariaLabel(choice: TargetChoice): string {
  const name = choice.isYou
    ? `${choice.pseudo} (toi)`
    : choice.isBot
      ? `${choice.pseudo} (robot)`
      : choice.pseudo
  const who = choice.isOrigin ? `${name} (a pioché la carte)` : name
  const sc = choice.hand.secondChance ? ', a une Seconde Chance' : ''
  return (
    `${who} : ${points(choice.roundScore)} cette manche, ` +
    `total provisoire ${points(provisional(choice))} (${choice.total} avant la manche)${sc}`
  )
}
</script>

<template>
  <div
    class="fixed inset-0 z-30 flex items-end justify-center bg-[#0a0818]/70 backdrop-blur-sm md:items-center md:p-6"
    role="dialog"
    aria-modal="true"
    :aria-label="promptByAction.title"
  >
    <div
      class="flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl bg-surface-base pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl ring-1 ring-surface-border md:max-w-xl md:rounded-3xl md:pb-5"
    >
      <!-- Drag handle (purely decorative on web; no swipe-to-dismiss). -->
      <div class="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden">
        <span class="block h-1 w-10 rounded-full bg-surface-border" aria-hidden="true" />
      </div>

      <header class="flex shrink-0 items-start gap-3 px-5 pt-3 pb-3 md:px-6 md:pt-6">
        <CardView :card="card" size="md" />
        <div class="min-w-0 flex-1">
          <h2 class="truncate text-lg font-semibold text-text-primary md:text-xl">
            {{ promptByAction.title }}
          </h2>
          <p class="mt-0.5 truncate text-sm text-text-secondary md:text-[15px]">
            {{ promptByAction.subtitle }}
          </p>
          <p class="mt-1.5 text-[13px] leading-snug text-text-tertiary md:text-sm">
            {{ promptByAction.cardLabel }}
          </p>
        </div>
      </header>

      <TimerBar
        v-if="timer"
        class="shrink-0 px-5 pb-2 md:px-6"
        :left-ms="timer.leftMs"
        :total-ms="timer.totalMs"
      />

      <!-- Column legend for the two scores of each row. -->
      <p
        class="flex shrink-0 items-end justify-end gap-2 px-6 pb-1.5 text-[11px] leading-tight font-semibold tracking-wide text-text-tertiary uppercase md:px-7"
        aria-hidden="true"
      >
        <span class="w-12 text-center">Manche</span>
        <span class="w-20 text-center">Total provisoire</span>
      </p>

      <!-- Scrollable so every seat is reachable even with 18 players.
           pt-1 keeps the first item's ring / focus outline from being
           clipped by the scroll container's top edge. -->
      <ul class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pt-1 pb-3 md:px-4">
        <li v-for="choice in choices" :key="choice.index">
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-2xl bg-surface-raised px-3 py-2.5 text-left ring-1 ring-surface-border transition hover:ring-2 focus-visible:ring-2 focus-visible:outline-none active:scale-[0.99]"
            :class="promptByAction.accent"
            :aria-label="ariaLabel(choice)"
            @click="$emit('select', choice.index)"
          >
            <Avatar :pseudo="choice.pseudo" :seat="choice.index" size="sm" class="self-start" />
            <span class="min-w-0 flex-1">
              <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span class="max-w-full truncate text-[15px] font-semibold text-text-primary"
                  >{{ choice.pseudo
                  }}<span v-if="choice.isYou" class="font-normal text-text-tertiary">
                    (toi)</span
                  ></span
                >
                <ModeIcon
                  v-if="choice.isBot"
                  mode="robots"
                  class="size-4 shrink-0 text-text-tertiary"
                  data-testid="bot-mark"
                />
                <span
                  v-if="choice.isOrigin"
                  class="shrink-0 rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] font-semibold text-text-secondary"
                  >a pioché la carte</span
                >
              </span>
              <span v-if="hasCards(choice)" class="mt-1.5 flex flex-wrap gap-1">
                <CardView v-for="c in choice.hand.numberCards" :key="c.id" :card="c" size="xs" />
                <CardView v-for="c in choice.hand.modifiers" :key="c.id" :card="c" size="xs" />
                <CardView
                  v-if="choice.hand.secondChance"
                  :card="choice.hand.secondChance"
                  size="xs"
                />
              </span>
              <span v-else class="mt-0.5 block text-xs text-text-tertiary"
                >Aucune carte pour l'instant</span
              >
            </span>
            <span
              class="w-12 shrink-0 text-center font-display text-[26px] leading-none font-extrabold text-text-primary tabular-nums"
              data-testid="target-round-score"
              >{{ choice.roundScore }}</span
            >
            <span class="flex w-20 shrink-0 flex-col items-center">
              <span
                class="font-display text-[26px] leading-none font-extrabold text-text-secondary tabular-nums"
                data-testid="target-total"
                >{{ provisional(choice) }}</span
              >
              <span
                class="mt-1 text-[11px] text-text-tertiary tabular-nums"
                data-testid="target-total-detail"
                >{{ choice.total }} + {{ choice.roundScore }}</span
              >
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

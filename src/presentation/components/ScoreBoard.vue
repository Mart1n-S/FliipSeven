<script setup lang="ts">
import { computed } from 'vue'
import { createDeck } from '@/domain/deck/createDeck'
import ThemeToggle from '@/presentation/components/ThemeToggle.vue'
import rulesPdfUrl from '@/presentation/assets/rules/regles-flip7.pdf?url'

const props = withDefaults(
  defineProps<{
    roundNumber: number
    deckSize: number
    discardSize: number
    /** Show the draw / discard meter (hidden between rounds and at the end). */
    showDeck?: boolean
    /** Leaders tied at >= 200: the current round is a tie-break round. */
    tieBreak?: boolean
  }>(),
  { showDeck: true, tieBreak: false },
)

defineEmits<{
  quit: []
  history: []
}>()

/** Every card of the game, wherever it is (draw pile, discard, rows). */
const TOTAL_CARDS = createDeck().length

/** Share of the whole deck still in the draw pile, as a CSS width. */
const deckShare = computed(
  () => `${Math.round((Math.min(props.deckSize, TOTAL_CARDS) / TOTAL_CARDS) * 100)}%`,
)
</script>

<template>
  <header class="sticky top-0 z-10 border-b border-surface-border bg-surface-base/95 backdrop-blur">
    <div
      class="mx-auto flex max-w-[65rem] flex-wrap items-center gap-x-6 pt-1.5 pr-2 pb-2.5 pl-4 lg:px-4 lg:py-2"
    >
      <!-- Round number + tie-break flag -->
      <div class="order-1 flex h-11 items-center gap-2">
        <p class="flex items-baseline gap-1.5 text-[15px] text-text-secondary">
          Manche
          <span
            class="font-display text-[26px] leading-none font-extrabold text-text-primary tabular-nums"
            >{{ roundNumber }}</span
          >
        </p>
        <span
          v-if="tieBreak"
          class="rounded-full bg-status-flip7/20 px-2 py-0.5 text-xs font-semibold text-status-flip7-text"
          title="Égalité en tête : manche de départage"
        >
          Départage
        </span>
      </div>

      <!-- Draw pile / discard meter. Full width on phones, inline on desktop. -->
      <div
        v-if="showDeck"
        class="order-3 flex basis-full items-center gap-2.5 pr-1 text-[13px] text-text-secondary tabular-nums lg:order-2 lg:max-w-md lg:flex-1 lg:basis-auto"
        data-testid="deck-meter"
      >
        <span
          >Pioche <b class="font-semibold text-text-primary">{{ deckSize }}</b></span
        >
        <span
          class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-border"
          aria-hidden="true"
        >
          <span
            class="block h-full rounded-full bg-text-secondary transition-[width] duration-300"
            :style="{ width: deckShare }"
          />
        </span>
        <span
          >Défausse <b class="font-semibold text-text-primary">{{ discardSize }}</b></span
        >
      </div>

      <div class="order-2 ml-auto flex shrink-0 items-center gap-0.5 lg:order-3">
        <button
          type="button"
          class="flex size-10 items-center justify-center rounded-xl text-text-secondary transition hover:bg-surface-raised hover:text-text-primary"
          aria-label="Voir l'historique de la partie"
          @click="$emit('history')"
        >
          <!-- history: clock face with a counter-clockwise (rewind) arrow -->
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="currentColor"
            class="size-5"
            aria-hidden="true"
          >
            <path
              d="M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"
            />
          </svg>
        </button>

        <a
          :href="rulesPdfUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="flex size-10 items-center justify-center rounded-xl text-text-secondary transition hover:bg-surface-raised hover:text-text-primary"
          aria-label="Ouvrir le PDF des règles"
        >
          <!-- info (i) -->
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            class="size-5"
            aria-hidden="true"
          >
            <path
              fill-rule="evenodd"
              d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z"
              clip-rule="evenodd"
            />
          </svg>
        </a>

        <ThemeToggle />

        <button
          type="button"
          class="flex size-10 items-center justify-center rounded-xl text-text-secondary transition hover:bg-surface-raised hover:text-status-busted-text"
          aria-label="Quitter la partie"
          @click="$emit('quit')"
        >
          <!-- X -->
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            class="size-5"
            aria-hidden="true"
          >
            <path
              d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"
            />
          </svg>
        </button>
      </div>
    </div>
  </header>
</template>

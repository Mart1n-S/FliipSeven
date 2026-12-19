<script setup lang="ts">
import Avatar from '@/presentation/components/Avatar.vue'
import TimerBar from '@/presentation/components/TimerBar.vue'
import type { Countdown } from '@/presentation/composables/useCountdown'

withDefaults(
  defineProps<{
    /** The pseudo of the player whose turn it currently is. */
    currentPseudo: string
    /** Seat index of that player: drives the avatar color. */
    currentSeat?: number | null
    /** Disable both buttons (eg. pending action, between rounds...). */
    disabled?: boolean
    /**
     * Whether stopping is allowed. `false` during a Trois à la suite
     * sequence: the target must receive the 3 cards, so only "Piocher"
     * is offered.
     */
    canStay?: boolean
    /**
     * Online: `true` on the phone of the player whose turn it is ("A toi !"),
     * `false` on the others (no buttons). `null`: one phone for everyone.
     */
    yourTurn?: boolean | null
    /** Online: the time left to the player whose turn it is. */
    timer?: Countdown | null
  }>(),
  { currentSeat: null, disabled: false, canStay: true, yourTurn: null, timer: null },
)

const emit = defineEmits<{
  draw: []
  stay: []
}>()
</script>

<template>
  <footer
    class="sticky bottom-0 z-10 border-t border-surface-border bg-surface-base/95 backdrop-blur"
  >
    <div
      class="mx-auto max-w-[32.5rem] px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:max-w-none md:px-6 md:pt-3.5 md:pb-5 lg:max-w-[65rem]"
    >
      <!-- Whose turn it is: keeps the eye on the right seat even when the
           player list is scrolled. -->
      <p
        v-if="yourTurn === true"
        class="mb-2.5 text-center font-display text-xl font-black text-status-active-text md:mb-3 md:text-2xl"
        data-testid="your-turn"
      >
        A toi !
      </p>
      <p
        v-else
        class="flex items-center justify-center gap-2 text-sm text-text-secondary md:text-base"
        :class="yourTurn === false ? '' : 'mb-2.5 md:mb-3'"
      >
        <Avatar :pseudo="currentPseudo" :seat="currentSeat" size="xs" />
        Au tour de
        <span class="font-semibold text-text-primary">{{ currentPseudo }}</span>
      </p>
      <TimerBar
        v-if="timer"
        :left-ms="timer.leftMs"
        :total-ms="timer.totalMs"
        :class="yourTurn === false ? 'mt-2' : 'mb-2.5 md:mb-3'"
      />

      <div v-if="yourTurn !== false" class="flex gap-2 md:gap-4">
        <button
          v-if="canStay"
          type="button"
          data-testid="stay-button"
          class="h-13 flex-1 rounded-2xl bg-surface-raised px-4 text-base font-semibold md:h-15 md:text-2xl text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:ring-surface-border"
          :disabled="disabled"
          @click="emit('stay')"
        >
          S'arrêter
        </button>
        <button
          type="button"
          data-testid="draw-button"
          class="h-13 flex-[1.3] rounded-2xl bg-status-active px-4 text-base font-bold md:h-15 md:text-2xl text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100"
          :disabled="disabled"
          @click="emit('draw')"
        >
          Piocher
        </button>
      </div>
    </div>
  </footer>
</template>

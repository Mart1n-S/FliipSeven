<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MAX_PLAYERS } from '@/domain/rules/game'
import Avatar from '@/presentation/components/Avatar.vue'
import ModeIcon from '@/presentation/components/ModeIcon.vue'
import PlayerInput from '@/presentation/components/PlayerInput.vue'
import { useGame } from '@/presentation/composables/useGame'
import { botNames } from '@/presentation/stores/bots'

const router = useRouter()
const { newGame } = useGame()

/** At least one robot, and the table's seats for the rest. */
const MIN_BOTS = 1
const MAX_BOTS = MAX_PLAYERS - 1

const pseudo = ref('')
const botCount = ref(MIN_BOTS)

const trimmed = computed(() => pseudo.value.trim())
const robots = computed(() => botNames(botCount.value, trimmed.value))
const isValid = computed(() => trimmed.value.length > 0)

function fewer() {
  if (botCount.value > MIN_BOTS) botCount.value--
}

function more() {
  if (botCount.value < MAX_BOTS) botCount.value++
}

function start() {
  if (!isValid.value) return
  // The human sits first; the robots take the seats after.
  newGame(
    [trimmed.value, ...robots.value],
    robots.value.map((_, index) => index + 1),
  )
  router.replace({ name: 'game' })
}

function back() {
  router.replace({ name: 'home' })
}

const STEP =
  'flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-2xl font-bold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:ring-surface-border md:size-14'
</script>

<template>
  <main
    class="mx-auto flex min-h-full w-full max-w-md flex-col px-4 pt-4 pb-6 md:max-w-3xl md:justify-center md:px-8 md:py-12"
  >
    <header class="mb-6 flex items-center gap-3 md:mb-8 md:gap-4">
      <button
        type="button"
        class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-text-secondary ring-1 ring-surface-border transition hover:ring-text-tertiary"
        aria-label="Retour à l'accueil"
        @click="back"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          class="size-5"
          aria-hidden="true"
        >
          <path
            fill-rule="evenodd"
            d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
            clip-rule="evenodd"
          />
        </svg>
      </button>
      <div class="min-w-0 flex-1">
        <p class="text-sm text-text-secondary md:text-base">Partie en solo</p>
        <h1
          class="font-display text-[40px] leading-none font-black text-text-primary md:text-[64px]"
        >
          Contre des robots
        </h1>
      </div>
    </header>

    <form class="flex flex-1 flex-col gap-6 md:flex-none md:gap-8" @submit.prevent="start">
      <label class="flex flex-col gap-2">
        <span class="text-[15px] font-semibold text-text-secondary">Ton pseudo</span>
        <PlayerInput v-model="pseudo" :index="0" :can-remove="false" autofocus />
      </label>

      <section class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-4">
          <div>
            <h2 class="text-[15px] font-semibold text-text-secondary">Nombre de robots</h2>
            <p class="text-[13px] text-text-tertiary md:text-sm">
              De {{ MIN_BOTS }} à {{ MAX_BOTS }}. Ils ne voient que la table, comme toi.
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <button
              type="button"
              :class="STEP"
              aria-label="Un robot de moins"
              data-testid="fewer-bots"
              :disabled="botCount <= MIN_BOTS"
              @click="fewer"
            >
              −
            </button>
            <output
              class="w-10 text-center font-display text-3xl font-black text-text-primary tabular-nums md:text-4xl"
              aria-live="polite"
              data-testid="bot-count"
            >
              {{ botCount }}
            </output>
            <button
              type="button"
              :class="STEP"
              aria-label="Un robot de plus"
              data-testid="more-bots"
              :disabled="botCount >= MAX_BOTS"
              @click="more"
            >
              +
            </button>
          </div>
        </div>

        <ul class="flex flex-wrap gap-2" aria-label="Les robots de la partie">
          <li
            v-for="(name, index) in robots"
            :key="name"
            class="flex items-center gap-2 rounded-full bg-surface-raised py-1 pr-3 pl-1 ring-1 ring-surface-border"
          >
            <Avatar :pseudo="name" :seat="index + 1" size="sm" />
            <span class="text-sm font-semibold text-text-primary" data-testid="bot-name">{{
              name
            }}</span>
            <ModeIcon mode="robots" class="size-4 text-text-tertiary" />
          </li>
        </ul>
      </section>

      <div class="mt-auto flex flex-col items-center gap-3 pt-4 md:mt-4">
        <p v-if="!isValid" class="text-center text-[13px] text-text-tertiary md:text-[15px]">
          Choisis un pseudo pour démarrer.
        </p>
        <button
          type="submit"
          class="h-14 w-full rounded-2xl bg-status-active px-6 text-lg font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100 md:h-14 md:w-auto md:min-w-72 md:px-12"
          :disabled="!isValid"
        >
          Démarrer la partie
        </button>
      </div>
    </form>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MAX_PLAYERS, MIN_PLAYERS } from '@/domain/rules/game'
import PlayerInput from '@/presentation/components/PlayerInput.vue'
import { useGame } from '@/presentation/composables/useGame'

const router = useRouter()
const { newGame } = useGame()

const pseudos = ref<string[]>(['', ''])

const trimmedPseudos = computed(() => pseudos.value.map((p) => p.trim()))

const hasEmpty = computed(() => trimmedPseudos.value.some((p) => p.length === 0))

const duplicates = computed<string[]>(() => {
  const seen = new Set<string>()
  const dups = new Set<string>()
  for (const pseudo of trimmedPseudos.value) {
    if (pseudo.length === 0) continue
    const key = pseudo.toLocaleLowerCase()
    if (seen.has(key)) dups.add(key)
    else seen.add(key)
  }
  return [...dups]
})

const isValid = computed(
  () =>
    pseudos.value.length >= MIN_PLAYERS &&
    pseudos.value.length <= MAX_PLAYERS &&
    !hasEmpty.value &&
    duplicates.value.length === 0,
)

// Two players with the same name is a real mistake (shown as an error);
// empty fields are just the form not being filled in yet (a hint).
const errorMessage = computed<string | null>(() =>
  duplicates.value.length > 0 ? 'Deux joueurs ne peuvent pas avoir le même pseudo.' : null,
)

const hint = computed<string | null>(() =>
  hasEmpty.value ? 'Donnez un pseudo à chaque joueur pour démarrer.' : null,
)

function addPlayer() {
  if (pseudos.value.length < MAX_PLAYERS) pseudos.value.push('')
}

function removePlayer(index: number) {
  if (pseudos.value.length > MIN_PLAYERS) pseudos.value.splice(index, 1)
}

function start() {
  if (!isValid.value) return
  newGame(trimmedPseudos.value)
  router.replace({ name: 'game' })
}

function back() {
  router.replace({ name: 'home' })
}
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
        <p class="text-sm text-text-secondary md:text-base">Nouvelle partie</p>
        <h1
          class="font-display text-[40px] leading-none font-black text-text-primary md:text-[64px]"
        >
          Qui joue ?
        </h1>
      </div>
    </header>

    <form class="flex flex-1 flex-col gap-4 md:flex-none md:gap-5" @submit.prevent="start">
      <p class="text-[13px] text-text-tertiary tabular-nums md:text-[15px]">
        <span class="font-semibold text-text-secondary">{{ pseudos.length }}</span>
        {{ pseudos.length > 1 ? 'joueurs' : 'joueur' }} sur {{ MAX_PLAYERS }} possibles,
        {{ MIN_PLAYERS }} au minimum
      </p>

      <ul class="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-6 md:gap-y-3">
        <li v-for="(_, index) in pseudos" :key="index">
          <PlayerInput
            v-model="pseudos[index]!"
            :index="index"
            :can-remove="pseudos.length > MIN_PLAYERS"
            :autofocus="index === 0"
            @remove="removePlayer(index)"
          />
        </li>
      </ul>

      <button
        type="button"
        class="h-12 rounded-2xl border-2 border-dashed border-surface-border bg-transparent px-4 text-[15px] font-semibold md:h-14 md:text-base text-text-secondary transition hover:border-status-active hover:text-status-active-text disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-surface-border disabled:hover:text-text-secondary"
        :disabled="pseudos.length >= MAX_PLAYERS"
        @click="addPlayer"
      >
        + Ajouter un joueur
      </button>

      <p
        v-if="errorMessage"
        class="rounded-xl bg-status-busted/12 px-3 py-2.5 text-sm text-status-busted-text"
        role="alert"
      >
        {{ errorMessage }}
      </p>

      <div class="mt-auto flex flex-col items-center gap-3 pt-4 md:mt-4">
        <p v-if="hint" class="text-center text-[13px] text-text-tertiary md:text-[15px]">
          {{ hint }}
        </p>
        <button
          type="submit"
          class="h-14 w-full rounded-2xl bg-status-active px-6 text-lg font-bold md:h-14 md:w-auto md:min-w-72 md:px-12 text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100"
          :disabled="!isValid"
        >
          Démarrer la partie
        </button>
      </div>
    </form>
  </main>
</template>

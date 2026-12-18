<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import rulesPdfUrl from '@/presentation/assets/rules/regles-flip7.pdf?url'
import ConfirmDialog from '@/presentation/components/ConfirmDialog.vue'
import HomeBackdrop from '@/presentation/components/HomeBackdrop.vue'
import HomeFan from '@/presentation/components/HomeFan.vue'
import HowToPlay from '@/presentation/components/HowToPlay.vue'
import ThemeToggle from '@/presentation/components/ThemeToggle.vue'
import { useGame } from '@/presentation/composables/useGame'
import { multiplayerEnabled, quitSavedRoom, savedRoom } from '@/presentation/multiplayer'

const router = useRouter()
const { game, isFinished, reset } = useGame()

const canResume = computed(() => game.value !== null && !isFinished.value)

/**
 * A seat kept in a multiplayer room (back on the home screen without
 * leaving it). Read from the phone: the home screen asks no server.
 */
const seat = ref(multiplayerEnabled ? savedRoom() : null)
const inGame = computed(() => seat.value?.phase === 'playing')
const seatLabel = computed(() =>
  inGame.value ? 'Reprendre la partie à plusieurs' : 'Revenir dans la salle',
)
const seatDetail = computed(() => {
  const code = seat.value?.code
  if (code == null) return null
  const room = `Salle ${code.slice(0, 3)} ${code.slice(3)}`
  if (inGame.value) return `${room} · partie en cours`
  if (seat.value?.phase === 'lobby') return `${room} · en attente du lancement`
  return room
})

/** Giving the seat up for good, so the home screen is free again. */
const confirmQuit = ref(false)
const quitting = ref(false)
const quitError = ref<string | null>(null)
const quitPrompt = computed(() =>
  inGame.value
    ? {
        title: 'Abandonner la partie ?',
        message:
          'Tu quittes la partie avec ton score, sans pouvoir y revenir. Les autres joueurs continuent sans toi.',
        confirm: 'Abandonner',
      }
    : {
        title: 'Quitter la salle ?',
        message:
          "Ta place sera libérée. Tu pourras revenir avec le code tant que la partie n'a pas commencé.",
        confirm: 'Quitter',
      },
)

const BUTTON = 'rounded-2xl px-6 text-lg font-bold transition active:scale-[0.98] lg:text-xl'
const PRIMARY =
  'bg-status-active text-text-inverse shadow-lg shadow-status-active/30 hover:brightness-105'
const SECONDARY =
  'bg-surface-raised text-text-primary ring-1 ring-surface-border hover:ring-text-tertiary'

const showOverwriteConfirm = ref(false)

function resume() {
  router.push({ name: 'game' })
}

function startNew() {
  if (canResume.value) {
    showOverwriteConfirm.value = true
  } else {
    goToSetup()
  }
}

function confirmOverwrite() {
  reset()
  showOverwriteConfirm.value = false
  goToSetup()
}

function goToSetup() {
  router.push({ name: 'setup' })
}

function playTogether() {
  router.push({ name: 'multi' })
}

function backToRoom() {
  router.push({ name: 'lobby' })
}

async function quitRoom() {
  confirmQuit.value = false
  quitting.value = true
  quitError.value = null
  const error = await quitSavedRoom()
  quitting.value = false
  if (error === null) seat.value = savedRoom()
  else quitError.value = error
}
</script>

<template>
  <main
    class="relative flex min-h-full flex-col items-center justify-center overflow-hidden px-6 pt-16 pb-10 lg:px-12 lg:py-16"
  >
    <HomeBackdrop />

    <div
      class="absolute top-4 right-4 z-10 rounded-xl bg-surface-raised/85 shadow-sm ring-1 ring-surface-border backdrop-blur"
    >
      <ThemeToggle />
    </div>

    <div
      class="relative z-10 flex w-full max-w-5xl flex-col items-center gap-6 lg:flex-row lg:justify-between lg:gap-12"
    >
      <HomeFan class="lg:order-2" />

      <div
        class="flex w-full max-w-sm flex-col items-center text-center lg:max-w-md lg:items-start lg:text-left"
      >
        <h1
          class="font-display text-[104px] leading-[0.85] font-black text-text-primary lg:text-[136px] xl:text-[168px]"
        >
          Flip 7
        </h1>
        <p class="mt-6 text-[15px] text-text-secondary lg:mt-8 lg:text-lg">
          <template v-if="multiplayerEnabled">
            Le jeu de stop ou encore, de 2 à 18 joueurs, sur un seul téléphone ou chacun sur le
            sien.
          </template>
          <template v-else>
            Le jeu de stop ou encore, de 2 à 18 joueurs autour d'un seul téléphone.
          </template>
        </p>

        <div class="mt-8 flex w-full flex-col gap-3 lg:max-w-sm">
          <button
            v-if="seat"
            type="button"
            class="flex min-h-14 flex-col items-center justify-center py-2 leading-tight lg:min-h-16"
            :class="[BUTTON, PRIMARY]"
            data-testid="back-to-room"
            @click="backToRoom"
          >
            {{ seatLabel }}
            <span v-if="seatDetail" class="mt-0.5 text-[13px] font-semibold opacity-75">
              {{ seatDetail }}
            </span>
          </button>

          <button
            v-if="seat"
            type="button"
            class="h-12 rounded-2xl px-6 text-base font-bold text-status-busted-text ring-1 ring-status-busted/40 transition hover:bg-status-busted/10 active:scale-[0.98] disabled:opacity-50 lg:h-14"
            :disabled="quitting"
            data-testid="quit-room"
            @click="confirmQuit = true"
          >
            {{
              quitting ? 'Un instant…' : inGame ? 'Abandonner cette partie' : 'Quitter cette salle'
            }}
          </button>
          <p
            v-if="quitError"
            class="rounded-xl bg-status-busted/12 px-3 py-2.5 text-sm text-status-busted-text"
            role="alert"
          >
            {{ quitError }}
          </p>

          <button
            v-if="canResume"
            type="button"
            class="h-14 lg:h-16"
            :class="[BUTTON, seat ? SECONDARY : PRIMARY]"
            @click="resume"
          >
            Reprendre la partie
          </button>

          <button
            type="button"
            class="h-14 lg:h-16"
            :class="[BUTTON, canResume || seat ? SECONDARY : PRIMARY]"
            @click="startNew"
          >
            Nouvelle partie
          </button>

          <button
            v-if="multiplayerEnabled && !seat"
            type="button"
            class="h-14 lg:h-16"
            :class="[BUTTON, SECONDARY]"
            data-testid="play-together"
            @click="playTogether"
          >
            Jouer à plusieurs
          </button>
        </div>

        <p v-if="canResume" class="mt-3 text-[13px] text-text-tertiary">
          Démarrer une nouvelle partie effacera la partie en cours.
        </p>

        <a
          :href="rulesPdfUrl"
          target="_blank"
          rel="noopener"
          class="mt-5 inline-flex items-center gap-2 rounded-lg px-1 text-sm font-semibold text-text-secondary underline-offset-4 transition hover:text-text-primary hover:underline lg:text-base"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            class="size-4"
            aria-hidden="true"
          >
            <path
              d="M10.75 16.82A7.462 7.462 0 0 1 15 15.5c.71 0 1.396.098 2.046.282A.75.75 0 0 0 18 15.06v-11a.75.75 0 0 0-.546-.721A9.006 9.006 0 0 0 15 3a8.963 8.963 0 0 0-4.25 1.065V16.82ZM9.25 4.065A8.963 8.963 0 0 0 5 3c-.85 0-1.673.118-2.454.339A.75.75 0 0 0 2 4.06v11a.75.75 0 0 0 .954.721A7.506 7.506 0 0 1 5 15.5c1.579 0 3.042.487 4.25 1.32V4.065Z"
            />
          </svg>
          Lire les règles du jeu
        </a>
      </div>
    </div>

    <HowToPlay class="relative z-10 mt-10 lg:mt-14" />

    <Transition name="dialog">
      <ConfirmDialog
        v-if="showOverwriteConfirm"
        title="Écraser la partie en cours ?"
        message="Tu vas perdre ta partie sauvegardée. Continuer ?"
        confirm-label="Nouvelle partie"
        cancel-label="Annuler"
        destructive
        @confirm="confirmOverwrite"
        @cancel="showOverwriteConfirm = false"
      />
    </Transition>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="confirmQuit"
        :title="quitPrompt.title"
        :message="quitPrompt.message"
        :confirm-label="quitPrompt.confirm"
        destructive
        @confirm="quitRoom"
        @cancel="confirmQuit = false"
      />
    </Transition>
  </main>
</template>

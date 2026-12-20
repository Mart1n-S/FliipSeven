<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import rulesPdfUrl from '@/presentation/assets/rules/regles-flip7.pdf?url'
import ConfirmDialog from '@/presentation/components/ConfirmDialog.vue'
import HomeBackdrop from '@/presentation/components/HomeBackdrop.vue'
import HomeFan from '@/presentation/components/HomeFan.vue'
import HowToPlay from '@/presentation/components/HowToPlay.vue'
import ModeIcon from '@/presentation/components/ModeIcon.vue'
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

/** The setup screen a new game on this phone waits on, while the overwrite is confirmed. */
type LocalSetup = 'setup' | 'bots'
const pendingSetup = ref<LocalSetup | null>(null)

/** The ways to play, each with a word on what it means. */
const modes = computed(() => [
  {
    mode: 'one-phone' as const,
    tone: 'green' as const,
    title: 'Sur un seul téléphone',
    detail: 'Un téléphone pour toute la table, de 2 à 18 joueurs.',
    testid: 'mode-one-phone',
    go: () => startNew('setup'),
  },
  {
    mode: 'robots' as const,
    tone: 'purple' as const,
    title: 'Contre des robots',
    detail: 'En solo, face à 1 à 17 robots qui jouent seuls.',
    testid: 'mode-robots',
    go: () => startNew('bots'),
  },
  // A kept seat already has its own button: this one would only lead back to it.
  ...(multiplayerEnabled && !seat.value
    ? [
        {
          mode: 'online' as const,
          tone: 'blue' as const,
          title: 'Jouer à plusieurs',
          detail: 'En ligne : chacun sur son téléphone, avec un code.',
          testid: 'play-together',
          go: playTogether,
        },
      ]
    : []),
])

/**
 * Each way to play in its own color, taken from the cards: a solid icon
 * tile and an outline that fills in on hover, so the cards read as buttons.
 */
type Tone = 'green' | 'purple' | 'blue'
const TONES: Record<Tone, { card: string; tile: string; chevron: string }> = {
  green: {
    card: 'ring-status-active/40 hover:bg-status-active/8 hover:ring-status-active hover:shadow-status-active/20',
    tile: 'bg-status-active shadow-status-active/30',
    chevron: 'bg-status-active/15 text-status-active-text group-hover:bg-status-active',
  },
  purple: {
    card: 'ring-accent-three/45 hover:bg-accent-three/10 hover:ring-accent-three hover:shadow-accent-three/25',
    tile: 'bg-accent-three shadow-accent-three/30',
    chevron: 'bg-accent-three/15 text-accent-three-text group-hover:bg-accent-three',
  },
  blue: {
    card: 'ring-accent-info/45 hover:bg-accent-info/10 hover:ring-accent-info hover:shadow-accent-info/25',
    tile: 'bg-accent-info shadow-accent-info/30',
    chevron: 'bg-accent-info/15 text-accent-info-text group-hover:bg-accent-info',
  },
}

function resume() {
  router.push({ name: 'game' })
}

function startNew(setup: LocalSetup) {
  if (canResume.value) pendingSetup.value = setup
  else router.push({ name: setup })
}

function confirmOverwrite() {
  const setup = pendingSetup.value
  reset()
  pendingSetup.value = null
  if (setup !== null) router.push({ name: setup })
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
          Le jeu de stop ou encore, de 2 à 18 joueurs, ou en solo contre des robots.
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

          <p
            v-if="canResume || seat"
            class="mt-2 text-sm font-semibold text-text-secondary lg:text-left"
          >
            Ou une nouvelle partie :
          </p>

          <button
            v-for="choice in modes"
            :key="choice.mode"
            type="button"
            class="group flex w-full items-center gap-3 rounded-2xl bg-surface-raised p-3 text-left shadow-sm ring-1 transition hover:-translate-y-0.5 hover:shadow-lg hover:ring-2 active:translate-y-0 active:scale-[0.98] min-[400px]:gap-4 lg:py-3.5"
            :class="TONES[choice.tone].card"
            :data-testid="choice.testid"
            @click="choice.go"
          >
            <span
              class="flex size-12 shrink-0 items-center justify-center rounded-xl text-text-inverse shadow-md lg:size-14"
              :class="TONES[choice.tone].tile"
            >
              <ModeIcon :mode="choice.mode" class="size-7 lg:size-8" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[17px] leading-tight font-bold text-text-primary lg:text-lg">
                {{ choice.title }}
              </span>
              <span class="mt-0.5 block text-[13px] leading-snug text-text-secondary lg:text-sm">
                {{ choice.detail }}
              </span>
            </span>
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-full transition group-hover:text-text-inverse min-[400px]:size-9"
              :class="TONES[choice.tone].chevron"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 20 20"
                fill="currentColor"
                class="size-5 transition group-hover:translate-x-0.5"
                aria-hidden="true"
              >
                <path
                  fill-rule="evenodd"
                  d="M8.22 5.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L11.94 10 8.22 6.28a.75.75 0 0 1 0-1.06Z"
                  clip-rule="evenodd"
                />
              </svg>
            </span>
          </button>
        </div>

        <p v-if="canResume" class="mt-3 text-[13px] text-text-tertiary">
          Une nouvelle partie sur ce téléphone, avec ou sans robots, effacera celle en cours.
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
        v-if="pendingSetup !== null"
        title="Écraser la partie en cours ?"
        message="Tu vas perdre ta partie sauvegardée. Continuer ?"
        confirm-label="Nouvelle partie"
        cancel-label="Annuler"
        destructive
        @confirm="confirmOverwrite"
        @cancel="pendingSetup = null"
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

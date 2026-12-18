<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  normalizePseudo,
  normalizeRoomCode,
  PSEUDO_MAX_LENGTH,
  ROOM_CODE_LENGTH,
} from '@/infrastructure/multiplayer/protocol'
import type { Reply } from '@/infrastructure/multiplayer/socketClient'
import Avatar from '@/presentation/components/Avatar.vue'
import { errorMessage, exitMessage } from '@/presentation/stores/roomMessages'
import { useRoomStore } from '@/presentation/stores/roomStore'

const router = useRouter()
const route = useRoute()
const store = useRoomStore()

/** Code carried by an invitation link (`#/multi?code=ABC234`), when valid. */
const invitedCode = computed(() => {
  const raw = route.query.code
  return typeof raw === 'string' ? normalizeRoomCode(raw) : null
})

const pseudo = ref(store.rememberedPseudo())
const code = ref(invitedCode.value ?? '')
const busy = ref<'create' | 'join' | 'resume' | null>(null)
const error = ref<string | null>(null)
/** Why the player landed back here (excluded, room closed...). */
const notice = ref<string | null>(store.exitReason === null ? null : exitMessage(store.exitReason))
store.dismissExit()

const cleanPseudo = computed(() => normalizePseudo(pseudo.value))
const cleanCode = computed(() => normalizeRoomCode(code.value))
const codeLooksWrong = computed(
  () => code.value.replace(/[\s-]/g, '').length >= ROOM_CODE_LENGTH && cleanCode.value === null,
)
const canCreate = computed(() => cleanPseudo.value !== null && busy.value === null)
const canJoin = computed(
  () => cleanPseudo.value !== null && cleanCode.value !== null && busy.value === null,
)

onMounted(async () => {
  if (store.room === null && store.hasSeat()) {
    busy.value = 'resume'
    await store.resume()
    busy.value = null
    // A seat that no longer exists is not news to someone opening this page.
    store.dismissExit()
  }
  // Already seated: straight back to the room, unless invited to another one.
  if (store.room !== null && (invitedCode.value ?? store.room.code) === store.room.code) {
    router.replace({ name: 'lobby' })
  }
})

async function run(kind: 'create' | 'join', action: () => Promise<Reply<null>>): Promise<void> {
  busy.value = kind
  error.value = null
  notice.value = null
  const reply = await action()
  busy.value = null
  if (reply.ok) router.replace({ name: 'lobby' })
  else error.value = errorMessage(reply.error)
}

function create(): void {
  const name = cleanPseudo.value
  if (!canCreate.value || name === null) return
  void run('create', () => store.create(name))
}

function join(): void {
  const name = cleanPseudo.value
  const roomCode = cleanCode.value
  if (!canJoin.value || name === null || roomCode === null) return
  void run('join', () => store.join(roomCode, name))
}

/** Enter joins when a code is there, creates otherwise. */
function submit(): void {
  if (invitedCode.value !== null || code.value.trim() !== '') join()
  else create()
}

function onCodeInput(event: Event): void {
  code.value = (event.target as HTMLInputElement).value.toUpperCase()
}

function createInstead(): void {
  code.value = ''
  router.replace({ name: 'multi' })
}

async function leaveCurrentRoom(): Promise<void> {
  await store.leave()
}

function back(): void {
  router.replace({ name: 'home' })
}

function formatCode(value: string): string {
  return `${value.slice(0, 3)} ${value.slice(3)}`
}
</script>

<template>
  <main
    class="mx-auto flex min-h-full w-full max-w-md flex-col px-4 pt-4 pb-6 md:justify-center md:px-8 md:py-12"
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
        <p class="text-sm text-text-secondary md:text-base">Chacun sur son téléphone</p>
        <h1
          class="font-display text-[40px] leading-none font-black text-text-primary md:text-[56px]"
        >
          {{ invitedCode ? 'Rejoindre la salle' : 'Jouer à plusieurs' }}
        </h1>
      </div>
    </header>

    <p
      v-if="notice"
      class="mb-4 rounded-xl bg-accent-info/12 px-3 py-2.5 text-sm text-accent-info-text"
      role="status"
      data-testid="exit-notice"
    >
      {{ notice }}
    </p>

    <section
      v-if="store.room"
      class="mb-5 rounded-2xl bg-surface-raised p-4 ring-1 ring-surface-border"
      data-testid="current-room"
    >
      <p class="text-sm text-text-secondary">
        Tu es encore dans la salle
        <strong class="font-semibold text-text-primary">{{ formatCode(store.room.code) }}</strong
        >. Quitte-la pour en rejoindre une autre.
      </p>
      <div class="mt-3 flex gap-2">
        <button
          type="button"
          class="h-11 flex-1 rounded-xl bg-surface-base px-3 text-sm font-semibold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary"
          @click="router.replace({ name: 'lobby' })"
        >
          Y retourner
        </button>
        <button
          type="button"
          class="h-11 flex-1 rounded-xl bg-status-busted/12 px-3 text-sm font-semibold text-status-busted-text transition hover:bg-status-busted/20"
          @click="leaveCurrentRoom"
        >
          La quitter
        </button>
      </div>
    </section>

    <form class="flex flex-1 flex-col gap-5 md:flex-none" @submit.prevent="submit">
      <fieldset :disabled="store.room !== null" class="flex flex-col gap-5 disabled:opacity-50">
        <p v-if="invitedCode" class="text-[15px] text-text-secondary">
          Invitation pour la salle
          <strong class="font-display text-2xl font-black tracking-wider text-text-primary">{{
            formatCode(invitedCode)
          }}</strong>
        </p>
        <label class="flex flex-col gap-2">
          <span class="text-sm font-semibold text-text-secondary">Ton pseudo</span>
          <span class="flex items-center gap-3">
            <Avatar :pseudo="pseudo" size="lg" />
            <input
              v-model="pseudo"
              type="text"
              placeholder="Comment t'appelle-t-on ?"
              :maxlength="PSEUDO_MAX_LENGTH"
              autocomplete="nickname"
              autocapitalize="words"
              spellcheck="false"
              data-testid="pseudo-input"
              class="h-12 min-w-0 flex-1 rounded-xl bg-surface-raised px-3 text-base text-text-primary ring-1 ring-surface-border placeholder:text-text-tertiary focus:ring-2 focus:ring-accent-info-text focus:outline-none md:h-14 md:px-4 md:text-lg"
            />
          </span>
        </label>

        <template v-if="invitedCode">
          <button
            type="submit"
            class="h-14 rounded-2xl bg-status-active px-6 text-lg font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            :disabled="!canJoin"
            data-testid="join-button"
          >
            {{ busy === 'join' ? 'Connexion…' : 'Rejoindre la salle' }}
          </button>
          <button
            type="button"
            class="self-center rounded-lg px-1 text-sm font-semibold text-text-secondary underline-offset-4 transition hover:text-text-primary hover:underline"
            @click="createInstead"
          >
            Créer une autre salle à la place
          </button>
        </template>

        <template v-else>
          <button
            type="button"
            class="h-14 rounded-2xl bg-status-active px-6 text-lg font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            :disabled="!canCreate"
            data-testid="create-button"
            @click="create"
          >
            {{ busy === 'create' ? 'Création…' : 'Créer une salle' }}
          </button>

          <div class="flex items-center gap-3 text-[13px] text-text-tertiary" aria-hidden="true">
            <span class="h-px flex-1 bg-surface-border" />
            ou rejoins une salle avec son code
            <span class="h-px flex-1 bg-surface-border" />
          </div>

          <div class="flex flex-col gap-2">
            <label for="room-code" class="sr-only">Code de la salle</label>
            <div class="flex gap-2">
              <input
                id="room-code"
                :value="code"
                type="text"
                placeholder="ABC 234"
                maxlength="8"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                data-testid="code-input"
                class="h-12 min-w-0 flex-1 rounded-xl bg-surface-raised px-3 font-display text-2xl font-black tracking-[0.2em] text-text-primary uppercase ring-1 ring-surface-border placeholder:text-text-quaternary focus:ring-2 focus:ring-accent-info-text focus:outline-none md:h-14"
                @input="onCodeInput"
              />
              <button
                type="submit"
                class="h-12 shrink-0 rounded-xl bg-surface-raised px-5 text-base font-bold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 md:h-14"
                :disabled="!canJoin"
                data-testid="join-button"
              >
                {{ busy === 'join' ? '…' : 'Rejoindre' }}
              </button>
            </div>
            <p v-if="codeLooksWrong" class="text-[13px] text-status-busted-text">
              Un code fait 6 caractères, lettres et chiffres (sans 0, O, 1 ni I).
            </p>
          </div>
        </template>
      </fieldset>

      <p
        v-if="error"
        class="rounded-xl bg-status-busted/12 px-3 py-2.5 text-sm text-status-busted-text"
        role="alert"
      >
        {{ error }}
      </p>

      <p class="mt-auto pt-4 text-center text-[13px] text-text-tertiary md:mt-2">
        Le jeu à plusieurs demande une connexion internet. Hors ligne, on peut toujours jouer sur un
        seul téléphone.
      </p>
    </form>
  </main>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MIN_PLAYERS } from '@/domain/rules/game'
import type { PublicMember } from '@/infrastructure/multiplayer/protocol'
import type { Reply } from '@/infrastructure/multiplayer/socketClient'
import Avatar from '@/presentation/components/Avatar.vue'
import ConfirmDialog from '@/presentation/components/ConfirmDialog.vue'
import { errorMessage } from '@/presentation/stores/roomMessages'
import { useRoomStore } from '@/presentation/stores/roomStore'

const router = useRouter()
const store = useRoomStore()
const { room, me, host, isHost, canStart, enoughPlayers, everyoneConnected, online, draining } =
  storeToRefs(store)

/** Claiming the seat back after a reload or a reopened link. */
const resuming = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
/** Leaving on purpose: go home, not back to the join screen. */
let leaving = false

const kickTarget = ref<PublicMember | null>(null)
const changeCode = ref(true)
const confirmLeave = ref(false)
const confirmQuit = ref(false)

const shareFeedback = ref<string | null>(null)
let feedbackTimer: ReturnType<typeof setTimeout> | undefined

const inLobby = computed(() => room.value?.phase === 'lobby')
const playing = computed(() => room.value?.phase === 'playing')
/** Spelled out, so a screen reader reads the code letter by letter. */
const codeLabel = computed(() =>
  room.value === null ? '' : `Code de la salle : ${[...room.value.code].join(' ')}`,
)
const leaveMessage = computed(() => {
  if (playing.value)
    return "Ta place et ton score t'attendent : tu pourras reprendre depuis l'accueil."
  if (isHost.value) return "Le rôle d'hôte passera au joueur suivant."
  return "Tu pourras revenir avec le code tant que la partie n'a pas commencé."
})
const startHint = computed<string | null>(() => {
  if (!enoughPlayers.value) return `Il faut au moins ${MIN_PLAYERS} joueurs : partage le code !`
  if (!everyoneConnected.value)
    return 'Attends que tout le monde soit reconnecté, ou retire les absents.'
  return null
})

onMounted(async () => {
  if (room.value !== null) return
  if (!store.hasSeat()) {
    router.replace({ name: 'multi' })
    return
  }
  await resume()
})

onBeforeUnmount(() => clearTimeout(feedbackTimer))

// Out of the room without leaving (excluded, room closed): the join screen says why.
watch(room, (current) => {
  if (current === null && !resuming.value && !leaving) router.replace({ name: 'multi' })
})

async function resume(): Promise<void> {
  resuming.value = true
  error.value = null
  const reply = await store.resume()
  resuming.value = false
  if (reply.ok) return
  if (store.room === null && store.exitReason !== null) router.replace({ name: 'multi' })
  else error.value = errorMessage(reply.error)
}

async function run(action: () => Promise<Reply<null>>): Promise<boolean> {
  busy.value = true
  error.value = null
  const reply = await action()
  busy.value = false
  if (!reply.ok) error.value = errorMessage(reply.error)
  return reply.ok
}

function askKick(member: PublicMember): void {
  changeCode.value = true
  kickTarget.value = member
}

async function confirmKick(): Promise<void> {
  const target = kickTarget.value
  kickTarget.value = null
  if (target !== null) await run(() => store.kick(target.id, changeCode.value))
}

function renewCode(): void {
  void run(() => store.renewCode())
}

function start(): void {
  void run(() => store.start())
}

async function leave(): Promise<void> {
  confirmLeave.value = false
  leaving = true
  await store.leave()
  router.replace({ name: 'home' })
}

function askQuit(): void {
  confirmLeave.value = false
  confirmQuit.value = true
}

/** Give the seat up for good: the game goes on without this player. */
async function quit(): Promise<void> {
  confirmQuit.value = false
  leaving = true
  if (await run(() => store.quit())) router.replace({ name: 'home' })
  else leaving = false
}

function inviteUrl(code: string): string {
  const href = router.resolve({ name: 'multi', query: { code } }).href
  return new URL(href, window.location.href).href
}

async function share(): Promise<void> {
  if (room.value === null) return
  const url = inviteUrl(room.value.code)
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Flip 7', text: 'Rejoins ma partie de Flip 7 !', url })
      return
    } catch (shareError) {
      // Closing the share sheet is not a failure.
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    showFeedback('Lien copié !')
  } catch {
    showFeedback(url)
  }
}

function showFeedback(message: string): void {
  shareFeedback.value = message
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (shareFeedback.value = null), 4000)
}
</script>

<template>
  <main
    class="mx-auto flex min-h-full w-full max-w-md flex-col px-4 pt-4 pb-6 md:max-w-xl md:justify-center md:px-8 md:py-12"
  >
    <header class="mb-5 flex items-center gap-3 md:gap-4">
      <button
        type="button"
        class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-text-secondary ring-1 ring-surface-border transition hover:text-status-busted-text hover:ring-status-busted/40"
        aria-label="Quitter la salle"
        :disabled="room === null"
        @click="confirmLeave = true"
      >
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
      <div class="min-w-0 flex-1">
        <p class="text-sm text-text-secondary md:text-base">Jouer à plusieurs</p>
        <h1
          class="font-display text-[40px] leading-none font-black text-text-primary md:text-[56px]"
        >
          {{ room?.phase === 'playing' ? 'Partie lancée' : "Salle d'attente" }}
        </h1>
      </div>
    </header>

    <p v-if="resuming" class="py-10 text-center text-text-secondary" role="status">
      Retour dans la salle…
    </p>

    <template v-else-if="room">
      <p
        v-if="!online"
        class="mb-3 rounded-xl bg-accent-three/12 px-3 py-2.5 text-sm text-accent-three-text"
        role="status"
      >
        Connexion perdue, reconnexion en cours…
      </p>
      <p
        v-if="draining"
        class="mb-3 rounded-xl bg-accent-info/12 px-3 py-2.5 text-sm text-accent-info-text"
        role="status"
      >
        Le serveur va redémarrer pour une mise à jour : impossible de lancer une partie pour
        l'instant.
      </p>

      <section
        v-if="inLobby"
        class="flex flex-col items-center rounded-3xl bg-surface-raised px-4 pt-4 pb-5 text-center ring-1 ring-surface-border"
      >
        <p class="text-[13px] font-semibold tracking-wide text-text-tertiary uppercase">
          Code de la salle
        </p>
        <p
          class="mt-1 font-display text-[64px] leading-none font-black tracking-[0.12em] text-text-primary tabular-nums md:text-[80px]"
          data-testid="room-code"
        >
          <span class="sr-only">{{ codeLabel }}</span>
          <span aria-hidden="true"
            >{{ room.code.slice(0, 3)
            }}<span class="ml-[0.3em]">{{ room.code.slice(3) }}</span></span
          >
        </p>
        <div class="mt-4 flex w-full gap-2">
          <button
            type="button"
            class="h-11 flex-1 rounded-xl bg-status-active/14 px-3 text-sm font-bold text-status-active-text transition hover:bg-status-active/22"
            @click="share"
          >
            Partager le lien
          </button>
          <button
            v-if="isHost"
            type="button"
            class="h-11 rounded-xl bg-surface-base px-3 text-sm font-semibold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary disabled:opacity-50"
            :disabled="busy || !online"
            data-testid="new-code"
            @click="renewCode"
          >
            Nouveau code
          </button>
        </div>
        <p
          v-if="shareFeedback"
          class="mt-2 max-w-full text-[13px] break-all text-text-secondary"
          role="status"
        >
          {{ shareFeedback }}
        </p>
      </section>

      <section :class="inLobby ? 'mt-5' : 'mt-1'">
        <p class="mb-2 text-[13px] text-text-tertiary tabular-nums">
          <span class="font-semibold text-text-secondary">{{ room.members.length }}</span>
          {{ room.members.length > 1 ? 'joueurs' : 'joueur' }} sur {{ room.maxPlayers }}
        </p>
        <ul class="flex flex-col gap-2" data-testid="members">
          <li
            v-for="(member, index) in room.members"
            :key="member.id"
            class="flex items-center gap-3 rounded-2xl bg-surface-raised px-3 py-2.5 ring-1 ring-surface-border"
            :data-member="member.id"
          >
            <Avatar :pseudo="member.pseudo" :seat="index" size="lg" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-base font-semibold text-text-primary">
                {{ member.pseudo }}
                <span v-if="member.id === me?.id" class="font-normal text-text-tertiary"
                  >(toi)</span
                >
              </p>
              <p class="flex gap-2 text-[13px]">
                <span v-if="member.id === room.hostId" class="font-semibold text-accent-info-text"
                  >Hôte</span
                >
                <span
                  v-if="!member.connected"
                  class="font-semibold text-status-busted-text"
                  data-testid="disconnected"
                  >Déconnecté</span
                >
              </p>
            </div>
            <button
              v-if="isHost && inLobby && member.id !== me?.id"
              type="button"
              class="h-10 shrink-0 rounded-xl px-3 text-sm font-semibold text-text-secondary ring-1 ring-surface-border transition hover:text-status-busted-text hover:ring-status-busted/40 disabled:opacity-50"
              :aria-label="`Retirer ${member.pseudo} de la salle`"
              :disabled="busy || !online"
              data-testid="kick"
              @click="askKick(member)"
            >
              Retirer
            </button>
          </li>
        </ul>
      </section>

      <p
        v-if="error"
        class="mt-4 rounded-xl bg-status-busted/12 px-3 py-2.5 text-sm text-status-busted-text"
        role="alert"
      >
        {{ error }}
      </p>

      <div v-if="inLobby" class="mt-auto flex flex-col items-center gap-3 pt-6">
        <template v-if="isHost">
          <p v-if="startHint" class="text-center text-[13px] text-text-tertiary">
            {{ startHint }}
          </p>
          <button
            type="button"
            class="h-14 w-full rounded-2xl bg-status-active px-6 text-lg font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            :disabled="!canStart || busy || !online || draining"
            data-testid="start"
            @click="start"
          >
            Lancer la partie
          </button>
        </template>
        <p v-else class="text-center text-[15px] text-text-secondary" data-testid="waiting-host">
          En attente de <strong class="text-text-primary">{{ host?.pseudo }}</strong> pour lancer la
          partie…
        </p>
      </div>

      <section
        v-else
        class="mt-6 rounded-2xl bg-accent-info/12 px-4 py-4 text-accent-info-text"
        data-testid="game-placeholder"
      >
        <p class="font-semibold">La partie est lancée !</p>
        <p class="mt-1 text-sm">
          Le plateau de jeu en réseau arrive à la prochaine étape : pour l'instant, seule la salle
          d'attente est prête.
        </p>
      </section>
    </template>

    <template v-else>
      <p
        v-if="error"
        class="rounded-xl bg-status-busted/12 px-3 py-2.5 text-sm text-status-busted-text"
        role="alert"
      >
        {{ error }}
      </p>
      <button
        type="button"
        class="mt-4 h-12 rounded-2xl bg-surface-raised px-4 font-semibold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary"
        @click="resume"
      >
        Réessayer
      </button>
    </template>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="kickTarget"
        :title="`Retirer ${kickTarget.pseudo} ?`"
        :message="`${kickTarget.pseudo} quittera la salle d'attente.`"
        confirm-label="Retirer"
        destructive
        @confirm="confirmKick"
        @cancel="kickTarget = null"
      >
        <label
          class="mt-4 flex items-start gap-3 rounded-xl bg-surface-base p-3 ring-1 ring-surface-border"
        >
          <input
            v-model="changeCode"
            type="checkbox"
            class="mt-0.5 size-5 shrink-0 accent-status-active"
            data-testid="change-code"
          />
          <span class="text-sm font-semibold text-text-primary">
            Changer aussi le code
            <span class="mt-0.5 block text-[13px] font-normal text-text-secondary">
              L'ancien code ne marchera plus : impossible de revenir avec. Les joueurs présents
              restent dans la salle.
            </span>
          </span>
        </label>
      </ConfirmDialog>
    </Transition>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="confirmLeave"
        :title="playing ? 'Quitter la partie ?' : 'Quitter la salle ?'"
        :message="leaveMessage"
        confirm-label="Quitter"
        :destructive="!playing"
        @confirm="leave"
        @cancel="confirmLeave = false"
      >
        <div v-if="playing" class="mt-4 rounded-xl bg-surface-base p-3 ring-1 ring-surface-border">
          <p class="text-[13px] text-text-secondary">
            Tu ne reviendras pas ? Abandonne, pour être libre de jouer ailleurs.
          </p>
          <button
            type="button"
            class="mt-2 h-10 w-full rounded-xl text-sm font-bold text-status-busted-text ring-1 ring-status-busted/40 transition hover:bg-status-busted/10"
            data-testid="abandon"
            @click="askQuit"
          >
            Abandonner la partie
          </button>
        </div>
      </ConfirmDialog>
    </Transition>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="confirmQuit"
        title="Abandonner la partie ?"
        message="Tu quittes la partie avec ton score, sans pouvoir y revenir. Les autres joueurs continuent sans toi."
        confirm-label="Abandonner"
        destructive
        @confirm="quit"
        @cancel="confirmQuit = false"
      />
    </Transition>
  </main>
</template>

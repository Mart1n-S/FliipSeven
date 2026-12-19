<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { isTieBreakRound } from '@/domain/rules/game'
import { HIGHLIGHT_MS } from '@/infrastructure/multiplayer/protocol'
import type { Reply } from '@/infrastructure/multiplayer/socketClient'
import ActionBar from '@/presentation/components/ActionBar.vue'
import CardView from '@/presentation/components/CardView.vue'
import ConfirmDialog from '@/presentation/components/ConfirmDialog.vue'
import EventBanner from '@/presentation/components/EventBanner.vue'
import EventSplash from '@/presentation/components/EventSplash.vue'
import HistoryPanel from '@/presentation/components/HistoryPanel.vue'
import PlayerRow from '@/presentation/components/PlayerRow.vue'
import ScoreBoard from '@/presentation/components/ScoreBoard.vue'
import TargetSelectorModal from '@/presentation/components/TargetSelectorModal.vue'
import TimerBar from '@/presentation/components/TimerBar.vue'
import { targetChoices } from '@/presentation/composables/useActionResolution'
import { useCountdown } from '@/presentation/composables/useCountdown'
import { useEventSplash } from '@/presentation/composables/useEventSplash'
import { errorMessage } from '@/presentation/stores/roomMessages'
import { useRoomStore } from '@/presentation/stores/roomStore'
import { roundEndTable } from '@/presentation/stores/roundSummary'
import GameEndView from '@/presentation/views/GameEndView.vue'
import RoundEndView from '@/presentation/views/RoundEndView.vue'

/**
 * The table of an online game, on one player's phone. The server deals,
 * draws the Trois à la suite cards and hands out the cards that have a
 * single possible player: this screen shows the table it sends, and asks
 * for this player's moves when it is their turn.
 */

const props = withDefaults(
  defineProps<{
    /** A failure of the room view (leaving, giving up) to show here. */
    error?: string | null
  }>(),
  { error: null },
)

const emit = defineEmits<{
  /** Leave the game in progress (the room view asks: later, or for good). */
  leave: []
  /** The game is over: give the seat up and go home. */
  home: []
}>()

const store = useRoomStore()
const { room, game, history, mySeat, turn, myTurn, myChoice, amReady, isHost, host, online } =
  storeToRefs(store)

/** Official French card names (internal `freeze` = the "Stop" card). */
const ACTION_LABEL = {
  freeze: 'Stop',
  'flip-three': 'Trois à la suite',
  'second-chance': 'Seconde Chance',
} as const

/** What the card does to the player who receives it. */
const ACTION_EFFECT = {
  freeze: 'La personne choisie sort de la manche et garde ses points.',
  'flip-three': 'La personne choisie reçoit les 3 prochaines cartes.',
  'second-chance': 'La personne choisie pourra annuler son prochain doublon.',
} as const

const table = computed(() => game.value?.table ?? null)
const isInRound = computed(() => table.value?.phase === 'in-round')
const isBetweenRounds = computed(() => table.value?.phase === 'between-rounds')
const isFinished = computed(() => table.value?.phase === 'finished')
const isDealPhase = computed(() => (table.value?.dealQueue?.length ?? 0) > 0)
const isTieBreak = computed(() => table.value !== null && isTieBreakRound(table.value))

const {
  splash,
  isPlaying: isSplashPlaying,
  dismiss: dismissSplash,
} = useEventSplash({
  game: () => table.value,
  history: () => history.value,
})

/** A round that ends under an animation keeps its last table behind it. */
const heldTable = computed(() => {
  const current = table.value
  const summary = game.value?.lastRoundEnd ?? null
  if (!isSplashPlaying.value || current === null || current.round !== null || summary === null) {
    return null
  }
  return roundEndTable(current, summary)
})

function pseudoAt(seat: number | null | undefined): string {
  return seat === null || seat === undefined ? '' : (table.value?.players[seat]?.pseudo ?? '')
}

/** Is the player at this seat away (connection lost)? */
function isAway(seat: number): boolean {
  const id = game.value?.seats[seat]
  const member = room.value?.members.find((m) => m.id === id)
  return member !== undefined && !member.connected
}

/** The time left to whoever the game waits for (the server decides, this only shows it). */
const countdown = useCountdown(() => game.value?.clock ?? null)
const turnTimer = computed(() => (isInRound.value ? countdown.value : null))
/** Between rounds, once someone is ready: when the next round starts anyway (s). */
const startsIn = computed(() =>
  isBetweenRounds.value && countdown.value !== null
    ? Math.ceil(countdown.value.leftMs / 1000)
    : null,
)

const forcedTarget = computed(() => pseudoAt(table.value?.forcedDraws?.targetIndex))
const dealee = computed(() => pseudoAt(table.value?.dealQueue?.[0]))

/** Someone else chooses who receives their special card. */
const othersChoice = computed(() => {
  const current = turn.value
  const pending = table.value?.pendingAction
  if (current.kind !== 'choose' || myChoice.value || pending === undefined || pending === null) {
    return null
  }
  const card = pending.card
  return {
    card,
    pseudo: pseudoAt(current.seat),
    label: ACTION_LABEL[card.action],
    effect: ACTION_EFFECT[card.action],
  }
})

const targetable = computed<readonly number[]>(() =>
  turn.value.kind === 'choose' ? turn.value.targets : [],
)

/** How the row of a player who may receive the special card glows. */
function targetHint(seat: number) {
  const card = table.value?.pendingAction?.card
  const order = targetable.value.indexOf(seat)
  if (card === undefined || order < 0) return null
  return { card: card.action, order, count: targetable.value.length }
}

/** The seat the game waits for: the one choosing, receiving a card, or deciding. */
function isWaitedFor(seat: number): boolean {
  const current = table.value
  if (current === null || current.round === null) return false
  if (turn.value.kind === 'choose') return turn.value.seat === seat
  if (isDealPhase.value) return current.dealQueue?.[0] === seat
  return (current.forcedDraws?.targetIndex ?? current.round.activePlayerIndex) === seat
}

/** The player the action bar names: the one choosing, receiving, or deciding. */
const turnSeat = computed<number | null>(() => {
  const current = table.value
  if (current === null || current.round === null || isDealPhase.value) return null
  if (turn.value.kind === 'choose') return turn.value.seat
  return current.forcedDraws?.targetIndex ?? current.round.activePlayerIndex
})

const choices = computed(() =>
  table.value === null || !myChoice.value
    ? []
    : targetChoices(table.value, table.value.pendingAction, mySeat.value),
)

// ----- moves ---------------------------------------------------------

const busy = ref(false)
const moveError = ref<string | null>(null)
let errorTimer: ReturnType<typeof setTimeout> | undefined

async function play(move: () => Promise<Reply<null>>): Promise<void> {
  if (busy.value) return
  busy.value = true
  const reply = await move()
  busy.value = false
  if (reply.ok) return
  moveError.value = errorMessage(reply.error)
  clearTimeout(errorTimer)
  errorTimer = setTimeout(() => (moveError.value = null), 4000)
}

onBeforeUnmount(() => clearTimeout(errorTimer))

const shownError = computed(() => props.error ?? moveError.value)

// A short buzz when it becomes this player's turn (phones that can).
watch(
  () => myTurn.value || myChoice.value,
  (now) => {
    if (now && typeof navigator.vibrate === 'function') navigator.vibrate(200)
  },
)

// ----- banner --------------------------------------------------------

/** The banner closed on this phone (each update brings a fresh copy of the event). */
const dismissedEvent = ref<string | null>(null)
const eventKey = computed(() => {
  const event = game.value?.lastEvent ?? null
  return event === null ? null : JSON.stringify(event)
})

// ----- between rounds and at the end ------------------------------------

/** Who the next round still waits for, among the players connected. */
const waitingText = computed<string | null>(() => {
  const current = game.value
  if (current === null || room.value === null) return null
  const me = store.credentials?.memberId
  const others = current.seats.flatMap((id) => {
    if (id === null || id === me || current.ready.includes(id)) return []
    const member = room.value?.members.find((m) => m.id === id)
    return member?.connected ? [member.pseudo] : []
  })
  const soon = startsIn.value === null ? '' : `la manche démarre dans ${startsIn.value} s.`
  if (others.length === 0) {
    if (amReady.value) return null
    return soon === '' ? "Tout le monde t'attend !" : `Tout le monde t'attend : ${soon}`
  }
  return soon === '' ? `On attend ${listOf(others)}.` : `On attend ${listOf(others)} : ${soon}`
})

function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`
}

const replayNote = computed(() =>
  host.value === null
    ? null
    : `${host.value.pseudo} peut ramener tout le monde en salle d'attente pour rejouer.`,
)

const showHistory = ref(false)
const confirmHome = ref(false)

function requestQuit(): void {
  if (isFinished.value) confirmHome.value = true
  else emit('leave')
}

function goHome(): void {
  confirmHome.value = false
  emit('home')
}
</script>

<template>
  <main v-if="game && table" class="flex min-h-full flex-col">
    <ScoreBoard
      :round-number="table.roundNumber"
      :deck-size="game.deckSize"
      :discard-size="game.discardSize"
      :show-deck="isInRound"
      :tie-break="isTieBreak"
      @quit="requestQuit"
      @history="showHistory = true"
    />

    <p
      v-if="!online"
      class="mx-4 mt-3 rounded-xl bg-accent-three/12 px-3 py-2 text-sm text-accent-three-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
      role="status"
      data-testid="offline"
    >
      Connexion perdue, reconnexion en cours…
    </p>

    <p
      v-if="shownError"
      class="mx-4 mt-3 rounded-xl bg-status-busted/12 px-3 py-2 text-sm text-status-busted-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
      role="alert"
      data-testid="move-error"
    >
      {{ shownError }}
    </p>

    <Transition name="banner">
      <EventBanner
        v-if="game.lastEvent && isInRound && !othersChoice && eventKey !== dismissedEvent"
        :event="game.lastEvent"
        @dismiss="dismissedEvent = eventKey"
      />
    </Transition>

    <!-- Someone drew a special card to give: it is shown big on every other phone. -->
    <section
      v-if="othersChoice"
      class="choice-panel mx-4 mt-3 flex items-center gap-4 rounded-2xl px-4 py-3 lg:mx-auto lg:w-full lg:max-w-[65rem]"
      :class="`target-${othersChoice.card.action}`"
      style="animation: fx-rise 0.35s ease-out both"
      data-testid="choosing"
    >
      <CardView :card="othersChoice.card" size="md" class="shrink-0 -rotate-6" />
      <div class="min-w-0 flex-1">
        <!-- Announced; the countdown under it is not, or it would speak every second. -->
        <div role="status">
          <p class="text-[15px] text-text-primary">
            <span class="font-semibold">{{ othersChoice.pseudo }}</span> choisit qui reçoit la carte
            {{ othersChoice.label }}…
          </p>
          <p class="mt-1 text-[13px] text-text-secondary">{{ othersChoice.effect }}</p>
        </div>
        <TimerBar
          v-if="turnTimer"
          class="mt-2"
          :left-ms="turnTimer.leftMs"
          :total-ms="turnTimer.totalMs"
        />
      </div>
    </section>

    <p
      v-else-if="!table.pendingAction && table.forcedDraws"
      class="mx-4 mt-3 rounded-xl bg-accent-three/12 px-3 py-2 text-sm text-accent-three-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
    >
      <span class="font-semibold">{{ forcedTarget }}</span> doit encore recevoir
      {{ table.forcedDraws.remaining }}
      {{ table.forcedDraws.remaining > 1 ? 'cartes' : 'carte' }} (Trois à la suite).
    </p>

    <p
      v-else-if="isDealPhase && !table.pendingAction"
      class="mx-4 mt-3 rounded-xl bg-accent-success/12 px-3 py-2 text-sm text-accent-success-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
    >
      Distribution en cours : carte pour
      <span class="font-semibold">{{ dealee }}</span>
    </p>

    <section
      v-if="table.round"
      class="mx-auto grid w-full max-w-[65rem] flex-1 content-start gap-2 px-4 py-3 lg:grid-cols-2 lg:gap-3 lg:py-5"
    >
      <PlayerRow
        v-for="(playerState, index) in table.round.playerStates"
        :key="table.players[index]!.id"
        :player="table.players[index]!"
        :seat="index"
        :state="playerState"
        :is-active="isWaitedFor(index)"
        :is-dealer="table.dealerIndex === index"
        :highlighted-card-id="game.lastDrawnCardId"
        :is-you="index === mySeat"
        :away="isAway(index)"
        :target="targetHint(index)"
        :forced-remaining="
          table.forcedDraws?.targetIndex === index ? table.forcedDraws.remaining : null
        "
        :data-seat="index"
      />
    </section>

    <section
      v-else-if="heldTable"
      class="mx-auto grid w-full max-w-[65rem] flex-1 content-start gap-2 px-4 py-3 lg:grid-cols-2 lg:gap-3 lg:py-5"
      data-testid="held-table"
    >
      <PlayerRow
        v-for="(seat, index) in heldTable"
        :key="seat.player.id"
        :player="seat.player"
        :seat="index"
        :state="seat.state"
        :is-active="false"
        :is-dealer="seat.isDealer"
        :is-you="index === mySeat"
      />
    </section>

    <RoundEndView
      v-else-if="isBetweenRounds"
      :game="table"
      :round-scores="game.lastRoundScores"
      :round-end="game.lastRoundEnd"
      :next-label="amReady ? 'En attente des autres…' : 'Manche suivante'"
      :next-disabled="amReady || busy || !online"
      :waiting-text="waitingText"
      :you="mySeat"
      @next="play(store.ready)"
    />

    <GameEndView
      v-else-if="isFinished"
      :game="table"
      :can-replay="isHost"
      :replay-note="replayNote"
      :you="mySeat"
      @replay="play(store.replay)"
      @home="confirmHome = true"
    />

    <ActionBar
      v-if="isInRound && turnSeat !== null"
      :current-pseudo="pseudoAt(turnSeat)"
      :current-seat="turnSeat"
      :disabled="busy || !online || isSplashPlaying"
      :your-turn="myTurn"
      :timer="othersChoice ? null : turnTimer"
      @draw="play(store.draw)"
      @stay="play(store.stay)"
    />

    <Transition name="sheet">
      <TargetSelectorModal
        v-if="myChoice && table.pendingAction && !isSplashPlaying"
        :card="table.pendingAction.card"
        :origin-pseudo="pseudoAt(table.pendingAction.originIndex)"
        :choices="choices"
        :timer="turnTimer"
        @select="(target: number) => play(() => store.resolve(target))"
      />
    </Transition>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="confirmHome"
        title="Retourner à l'accueil ?"
        message="Le classement de cette partie ne sera plus affiché."
        confirm-label="Quitter"
        cancel-label="Rester"
        @confirm="goHome"
        @cancel="confirmHome = false"
      />
    </Transition>

    <Transition name="drawer">
      <HistoryPanel v-if="showHistory" :entries="history" @close="showHistory = false" />
    </Transition>

    <EventSplash
      v-if="splash"
      :splash="splash"
      :duration-ms="HIGHLIGHT_MS"
      :skippable="false"
      @done="dismissSplash"
    />
  </main>
</template>

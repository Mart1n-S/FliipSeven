<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import ActionBar from '@/presentation/components/ActionBar.vue'
import ConfirmDialog from '@/presentation/components/ConfirmDialog.vue'
import EventBanner from '@/presentation/components/EventBanner.vue'
import EventSplash from '@/presentation/components/EventSplash.vue'
import HistoryPanel from '@/presentation/components/HistoryPanel.vue'
import PlayerRow from '@/presentation/components/PlayerRow.vue'
import ScoreBoard from '@/presentation/components/ScoreBoard.vue'
import TargetSelectorModal from '@/presentation/components/TargetSelectorModal.vue'
import { useActionResolution } from '@/presentation/composables/useActionResolution'
import { useAutoDeal } from '@/presentation/composables/useAutoDeal'
import { useBots } from '@/presentation/composables/useBots'
import { useEventSplash } from '@/presentation/composables/useEventSplash'
import { isTieBreakRound } from '@/domain/rules/game'
import { useGame } from '@/presentation/composables/useGame'
import { useGameStore } from '@/presentation/stores/gameStore'
import { roundEndTable } from '@/presentation/stores/roundSummary'
import GameEndView from '@/presentation/views/GameEndView.vue'
import RoundEndView from '@/presentation/views/RoundEndView.vue'

const router = useRouter()
const {
  game,
  isInRound,
  isBetweenRounds,
  isFinished,
  pendingAction,
  activePlayer,
  forcedDrawTarget,
  isForcedDraw,
  isDealPhase,
  currentDealee,
  lastDrawnCardId,
  lastEvent,
  lastRoundScores,
  lastRoundEnd,
  draw,
  stay,
  resolve,
  startNextRound,
  reset,
  newGame,
  dismissEvent,
} = useGame()

const { history, botSeats } = storeToRefs(useGameStore())

// Full-screen animation for the big moments (Stop, Seconde Chance, ...).
const { splash, isPlaying: isSplashPlaying, dismiss: dismissSplash } = useEventSplash()

// Cards with a single possible target resolve by themselves, once the
// animation on screen is over.
const { choices, requiresUserChoice } = useActionResolution(isSplashPlaying)

/**
 * A round that ends under one of those animations (Flip 7, elimination,
 * Stop...) keeps its final table under it: the round-end screen or the
 * podium only opens once the animation is over, so their own entrance is
 * not played unseen behind it.
 */
const heldTable = computed(() => {
  const current = game.value
  const summary = lastRoundEnd.value
  if (!isSplashPlaying.value || current === null || current.round !== null || summary === null) {
    return null
  }
  return roundEndTable(current, summary)
})

// Auto-deal one card every ~600ms during the initial deal phase, holding
// while an animation plays so no card is dealt unseen.
useAutoDeal(undefined, isSplashPlaying)

// Against the phone: the robots play their own moves, after the animations too.
useBots(isSplashPlaying)

// Player whose turn the action bar acts on:
//  - deal phase    : the current dealee (info only - bar is hidden)
//  - Flip Three    : the forced target (they receive cards)
//  - normal play   : the active player
const currentTurnPlayer = computed(
  () => currentDealee.value ?? forcedDrawTarget.value ?? activePlayer.value,
)

/** Seat index of that player, for the avatar color in the action bar. */
const currentTurnSeat = computed(() => {
  const player = currentTurnPlayer.value
  if (player === null || game.value === null) return null
  const index = game.value.players.findIndex((p) => p.id === player.id)
  return index >= 0 ? index : null
})

/** A game against robots: the buttons are only for the one human at the table. */
const againstBots = computed(() => botSeats.value.length > 0)
const botTurn = computed(
  () => currentTurnSeat.value !== null && botSeats.value.includes(currentTurnSeat.value),
)
/** Against robots, the human's choice marks who is who, as the table does. */
const tableChoices = computed(() =>
  againstBots.value
    ? choices.value.map((choice) => ({
        ...choice,
        isYou: !botSeats.value.includes(choice.index),
        isBot: botSeats.value.includes(choice.index),
      }))
    : choices.value,
)
/** The robot who drew a special card chooses its target by itself. */
const humanChooses = computed(
  () =>
    requiresUserChoice.value &&
    pendingAction.value !== null &&
    !botSeats.value.includes(pendingAction.value.originIndex),
)

const actionsDisabled = computed(() => pendingAction.value !== null)
// The Trois à la suite target must receive all 3 cards: no "Stop" then.
const canStay = computed(() => !isForcedDraw.value)
// Leaders tied at >= 200: this round (or the next one) breaks the tie.
const isTieBreak = computed(() => game.value !== null && isTieBreakRound(game.value))
// During the initial deal phase the dealer distributes automatically -
// hide the hit/stay buttons until the deal is done.
const showActionBar = computed(
  () => isInRound.value && !isDealPhase.value && currentTurnPlayer.value !== null,
)

// Pseudo of the player who drew the currently pending action (used by the modal).
const pendingOriginPseudo = computed(() => {
  const pending = pendingAction.value
  if (pending === null || game.value === null) return ''
  return game.value.players[pending.originIndex]?.pseudo ?? ''
})

const showQuitConfirm = ref(false)
const showHistory = ref(false)

// Leaving always wipes the saved game (scores between rounds, the final
// standings once finished): ask first, whatever the phase.
function requestQuit() {
  showQuitConfirm.value = true
}

const quitPrompt = computed(() =>
  isFinished.value
    ? {
        title: "Retourner à l'accueil ?",
        message: 'Le classement de cette partie ne sera plus affiché.',
        confirm: 'Quitter',
        cancel: 'Rester',
      }
    : {
        title: 'Quitter la partie ?',
        message: 'La partie en cours et tous les scores seront perdus.',
        confirm: 'Quitter',
        cancel: 'Continuer à jouer',
      },
)

/** Same players, same seats, a brand new game. */
function replay() {
  const current = game.value
  if (current === null) return
  newGame(
    current.players.map((p) => p.pseudo),
    botSeats.value,
  )
}

function quit() {
  showQuitConfirm.value = false
  reset()
  router.replace({ name: 'home' })
}
</script>

<template>
  <main v-if="game" class="flex min-h-full flex-col">
    <ScoreBoard
      :round-number="game.roundNumber"
      :deck-size="game.deck.length"
      :discard-size="game.discard.length"
      :show-deck="isInRound"
      :tie-break="isTieBreak"
      @quit="requestQuit"
      @history="showHistory = true"
    />

    <!-- Transient event banner, during the round only: once the round is
         over, the round-end screen already explains what happened. -->
    <Transition name="banner">
      <EventBanner v-if="lastEvent && isInRound" :event="lastEvent" @dismiss="dismissEvent" />
    </Transition>

    <!-- Forced draws (also shown during the deal phase so a Trois à la suite
         triggered while dealing is visible). -->
    <p
      v-if="!pendingAction && isForcedDraw && forcedDrawTarget && game.forcedDraws"
      class="mx-4 mt-3 rounded-xl bg-accent-three/12 px-3 py-2 text-sm text-accent-three-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
    >
      <span class="font-semibold">{{ forcedDrawTarget.pseudo }}</span> doit encore recevoir
      {{ game.forcedDraws.remaining }}
      {{ game.forcedDraws.remaining > 1 ? 'cartes' : 'carte' }} (Trois à la suite).
    </p>

    <!-- Initial deal phase indicator -->
    <p
      v-else-if="isDealPhase && currentDealee && !pendingAction"
      class="mx-4 mt-3 rounded-xl bg-accent-success/12 px-3 py-2 text-sm text-accent-success-text lg:mx-auto lg:w-full lg:max-w-[65rem]"
    >
      Distribution en cours : carte pour
      <span class="font-semibold">{{ currentDealee.pseudo }}</span>
    </p>

    <section
      v-if="game.round"
      class="mx-auto grid w-full max-w-[65rem] flex-1 content-start gap-2 px-4 py-3 lg:grid-cols-2 lg:gap-3 lg:py-5"
    >
      <PlayerRow
        v-for="(playerState, index) in game.round.playerStates"
        :key="game.players[index]!.id"
        :player="game.players[index]!"
        :seat="index"
        :state="playerState"
        :is-active="
          isDealPhase
            ? game.dealQueue?.[0] === index
            : (game.forcedDraws?.targetIndex ?? game.round.activePlayerIndex) === index
        "
        :is-dealer="game.dealerIndex === index"
        :is-you="againstBots && !botSeats.includes(index)"
        :is-bot="botSeats.includes(index)"
        :highlighted-card-id="lastDrawnCardId"
        :forced-remaining="
          game.forcedDraws?.targetIndex === index ? game.forcedDraws.remaining : null
        "
      />
    </section>

    <!-- The round just ended under an animation: its last table stays behind it. -->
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
        :is-you="againstBots && !botSeats.includes(index)"
        :is-bot="botSeats.includes(index)"
      />
    </section>

    <!-- Between rounds -->
    <RoundEndView
      v-else-if="isBetweenRounds"
      :game="game"
      :round-scores="lastRoundScores"
      :round-end="lastRoundEnd"
      @next="startNextRound"
    />

    <!-- Finished -->
    <GameEndView v-else-if="isFinished" :game="game" @replay="replay" @home="requestQuit" />

    <ActionBar
      v-if="showActionBar"
      :current-pseudo="currentTurnPlayer!.pseudo"
      :current-seat="currentTurnSeat"
      :disabled="actionsDisabled"
      :can-stay="canStay"
      :your-turn="againstBots ? !botTurn : null"
      @draw="draw"
      @stay="stay"
    />

    <Transition name="sheet">
      <TargetSelectorModal
        v-if="humanChooses && pendingAction"
        :card="pendingAction.card"
        :origin-pseudo="pendingOriginPseudo"
        :choices="tableChoices"
        @select="resolve"
      />
    </Transition>

    <Transition name="dialog">
      <ConfirmDialog
        v-if="showQuitConfirm"
        :title="quitPrompt.title"
        :message="quitPrompt.message"
        :confirm-label="quitPrompt.confirm"
        :cancel-label="quitPrompt.cancel"
        :destructive="!isFinished"
        @confirm="quit"
        @cancel="showQuitConfirm = false"
      />
    </Transition>

    <Transition name="drawer">
      <HistoryPanel v-if="showHistory" :entries="history" @close="showHistory = false" />
    </Transition>

    <EventSplash v-if="splash" :splash="splash" @done="dismissSplash" />
  </main>

  <main v-else class="flex min-h-full flex-col items-center justify-center gap-4 p-6">
    <p class="text-text-secondary">Aucune partie en cours.</p>
    <button
      type="button"
      class="h-13 rounded-2xl bg-status-active px-6 text-base font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-95"
      @click="router.replace({ name: 'home' })"
    >
      Retour à l'accueil
    </button>
  </main>
</template>

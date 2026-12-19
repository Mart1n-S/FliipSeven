<script setup lang="ts">
import { computed } from 'vue'
import type { VisibleGame } from '@/domain/entities/GameState'
import type { Player } from '@/domain/entities/Player'
import { getStandings, getWinner, WIN_THRESHOLD } from '@/domain/rules/game'
import Avatar from '@/presentation/components/Avatar.vue'

const props = withDefaults(
  defineProps<{
    game: VisibleGame
    /** Online, only the host brings everyone back to the waiting room. */
    canReplay?: boolean
    /** Shown instead of the replay button when it is not there. */
    replayNote?: string | null
    /** Online: the seat of this phone's player, marked "(toi)". */
    you?: number | null
  }>(),
  { canReplay: true, replayNote: null, you: null },
)

defineEmits<{
  /** Start a new game with the same players. */
  replay: []
  /** Leave for the home screen (the caller asks for confirmation). */
  home: []
}>()

const standings = computed(() => getStandings(props.game))
// The rules allow a single winner only: a tie at the top triggers a
// tie-break round, so a finished game always has exactly one leader.
const winner = computed(() => getWinner(props.game))
const topScore = computed(() => standings.value[0]?.totalScore ?? 0)

const roundsPlayed = computed(() => props.game.roundNumber)

/**
 * Competition rank (0-based): players with the same score share a rank,
 * and the next rank skips accordingly (1224). Only lower places can be
 * shared - the winner is always alone at the top.
 */
function competitionRank(player: Player): number {
  return standings.value.filter((p) => p.totalScore > player.totalScore).length
}

/** Seat index of a player (their position at the table), for the avatar color. */
function seatOf(player: Player): number {
  return props.game.players.findIndex((p) => p.id === player.id)
}

function rankLabel(rank: number): string {
  return rank === 0 ? '1er' : `${rank + 1}e`
}

/**
 * The three steps of the podium, by place (1st, 2nd, 3rd): height, color
 * and when it rises. The 3rd rises first and the winner last, for the
 * suspense; each player lands on their step right after it.
 */
const STEPS = [
  { height: 'h-28 lg:h-36', tone: 'bg-status-flip7', delay: 1.05 },
  { height: 'h-20 lg:h-26', tone: 'bg-status-stayed', delay: 0.6 },
  { height: 'h-14 lg:h-18', tone: 'bg-podium-bronze', delay: 0.25 },
] as const

/** Podium shown left to right as 2nd, 1st, 3rd (fewer steps with 2 players). */
const podium = computed(() => {
  const top = standings.value.slice(0, 3)
  const order = top.length >= 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0]
  return order.flatMap((place) => {
    const player = top[place]
    const step = STEPS[place]
    if (player === undefined || step === undefined) return []
    return [{ player, place, rank: competitionRank(player), ...step }]
  })
})

/** Everyone after the podium, in order. */
const others = computed(() => standings.value.slice(3))

const PALETTE = ['#4c8dff', '#ff5fa2', '#1fd1a0', '#ffc83d', '#8b6cff', '#ff8b2b']
const CONFETTI = Array.from({ length: 24 }, (_, i) => ({
  left: `${2 + ((i * 41) % 96)}%`,
  color: PALETTE[i % PALETTE.length],
  delay: `${(1.3 + (i % 6) * 0.18).toFixed(2)}s`,
  duration: `${(2.4 + (i % 4) * 0.35).toFixed(2)}s`,
}))
</script>

<template>
  <section
    class="fx relative mx-auto flex w-full max-w-[42rem] flex-1 flex-col gap-6 px-4 pt-6 pb-6 lg:pt-10"
  >
    <!-- One shower of confetti when the winner lands on the podium. -->
    <div class="pointer-events-none fixed inset-0 z-20 overflow-hidden" aria-hidden="true">
      <span
        v-for="(piece, i) in CONFETTI"
        :key="i"
        class="absolute top-0 h-3.5 w-2.5 rounded-[2px] opacity-0"
        :style="{
          left: piece.left,
          background: piece.color,
          animation: `fx-fall ${piece.duration} cubic-bezier(.3,.5,.6,1) ${piece.delay} both`,
        }"
      />
    </div>

    <header class="text-center">
      <p
        class="text-sm font-semibold text-status-flip7-text"
        style="animation: fx-rise 0.4s ease-out 0.05s both"
      >
        Partie terminée
      </p>
      <h2
        v-if="winner"
        class="mt-1 font-display text-[56px] leading-[0.95] font-black text-text-primary lg:text-[72px]"
        style="animation: fx-slam 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) 1.5s both"
      >
        {{ winner.pseudo }} gagne
      </h2>
      <p
        class="mt-2 text-sm text-text-secondary tabular-nums lg:text-base"
        style="animation: fx-rise 0.4s ease-out 1.8s both"
      >
        {{ topScore }} points en {{ roundsPlayed }}
        {{ roundsPlayed > 1 ? 'manches' : 'manche' }} (objectif {{ WIN_THRESHOLD }})
      </p>
    </header>

    <!-- Podium: 2nd, 1st, 3rd. -->
    <ol class="flex items-end justify-center gap-2 lg:gap-3" aria-label="Podium">
      <li
        v-for="step in podium"
        :key="step.player.id"
        class="flex w-28 min-w-0 flex-col items-center lg:w-40"
        data-testid="podium-step"
      >
        <div
          class="flex w-full min-w-0 flex-col items-center"
          :style="{
            animation: `fx-pop 0.45s cubic-bezier(.2,.8,.3,1.2) ${(step.delay + 0.4).toFixed(2)}s both`,
          }"
        >
          <svg
            v-if="step.place === 0"
            viewBox="0 0 24 24"
            class="mb-1 size-8 text-status-flip7 lg:size-10"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M3 8l4.5 3.5L12 4l4.5 7.5L21 8l-2 11H5L3 8z" />
          </svg>
          <Avatar :pseudo="step.player.pseudo" :seat="seatOf(step.player)" size="lg" />
          <span
            class="mt-1.5 max-w-full truncate text-sm font-semibold text-text-primary lg:text-base"
            >{{ step.player.pseudo }}</span
          >
          <span
            v-if="seatOf(step.player) === you"
            class="-mt-0.5 text-xs text-text-tertiary"
            data-testid="podium-you"
            >(toi)</span
          >
          <span
            class="font-display text-2xl leading-none font-extrabold text-text-primary tabular-nums lg:text-3xl"
            >{{ step.player.totalScore }}</span
          >
          <span class="sr-only">points, {{ rankLabel(step.rank) }}</span>
        </div>
        <div
          class="mt-2 flex w-full origin-bottom justify-center rounded-t-2xl pt-2 font-display text-4xl leading-none font-black text-[#14112a] lg:text-5xl"
          :class="[step.height, step.tone]"
          :style="{
            animation: `podium-rise 0.5s cubic-bezier(.2,.8,.3,1) ${step.delay}s both`,
          }"
          aria-hidden="true"
        >
          {{ step.rank + 1 }}
        </div>
      </li>
    </ol>

    <!-- The rest of the table, after the podium. -->
    <ol
      v-if="others.length > 0"
      class="flex flex-col gap-2"
      style="animation: fx-rise 0.4s ease-out 2s both"
    >
      <li
        v-for="player in others"
        :key="player.id"
        class="flex items-center gap-3 rounded-2xl bg-surface-raised px-3 py-2.5 ring-1 ring-surface-border"
      >
        <span
          class="w-8 shrink-0 text-center font-display text-xl font-black text-text-tertiary tabular-nums"
        >
          {{ competitionRank(player) + 1 }}
        </span>
        <Avatar :pseudo="player.pseudo" :seat="seatOf(player)" size="sm" />
        <span class="min-w-0 flex-1 truncate text-[15px] font-semibold text-text-primary"
          >{{ player.pseudo
          }}<span v-if="seatOf(player) === you" class="font-normal text-text-tertiary">
            (toi)</span
          ></span
        >
        <span
          class="shrink-0 font-display text-[26px] leading-none font-extrabold text-text-primary tabular-nums"
        >
          {{ player.totalScore }}
        </span>
      </li>
    </ol>

    <div
      class="mt-auto flex flex-col gap-2 md:flex-row md:justify-center md:gap-3"
      style="animation: fx-rise 0.4s ease-out 2.1s both"
    >
      <button
        v-if="canReplay"
        type="button"
        class="h-13 w-full rounded-2xl bg-status-active px-6 text-base font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] md:h-14 md:w-auto md:min-w-64 md:px-12 md:text-lg"
        data-testid="replay"
        @click="$emit('replay')"
      >
        Rejouer
      </button>
      <p
        v-else-if="replayNote"
        class="text-center text-[13px] text-text-secondary md:self-center"
        data-testid="replay-note"
      >
        {{ replayNote }}
      </p>
      <button
        type="button"
        class="h-12 w-full rounded-2xl bg-surface-raised px-6 text-base font-semibold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary active:scale-[0.98] md:h-14 md:w-auto md:px-8"
        @click="$emit('home')"
      >
        Retour à l'accueil
      </button>
    </div>
  </section>
</template>

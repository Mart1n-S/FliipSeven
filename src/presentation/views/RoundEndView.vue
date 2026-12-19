<script setup lang="ts">
import { computed } from 'vue'
import type { VisibleGame } from '@/domain/entities/GameState'
import { getLeaders, isTieBreakRound } from '@/domain/rules/game'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'
import Avatar from '@/presentation/components/Avatar.vue'
import CardView from '@/presentation/components/CardView.vue'
import StatusBadge from '@/presentation/components/StatusBadge.vue'
import type { RoundEndSummary } from '@/presentation/stores/gameStore'

const props = withDefaults(
  defineProps<{
    game: VisibleGame
    roundScores: readonly number[] | null
    roundEnd: RoundEndSummary | null
    /** Label of the button (online: each player says they are ready). */
    nextLabel?: string
    nextDisabled?: boolean
    /** Online: who the next round still waits for. */
    waitingText?: string | null
    /** Online: the seat of this phone's player, marked "(toi)". */
    you?: number | null
  }>(),
  { nextLabel: 'Manche suivante', nextDisabled: false, waitingText: null, you: null },
)

defineEmits<{
  next: []
}>()

interface PlayerLine {
  pseudo: string
  /** Seat index of the player: drives the avatar color. */
  seat: number
  delta: number
  total: number
  gained: boolean
  status: PlayerStatus | null
  hand: RoundEndSummary['players'][number]['hand'] | null
}

const lines = computed<PlayerLine[]>(() =>
  props.game.players.map((player, index) => {
    const delta = props.roundScores?.[index] ?? 0
    const summary = props.roundEnd?.players[index] ?? null
    return {
      pseudo: player.pseudo,
      seat: index,
      delta,
      total: player.totalScore,
      gained: delta > 0,
      status: summary?.status ?? null,
      hand: summary?.hand ?? null,
    }
  }),
)

const sortedLines = computed(() => [...lines.value].sort((a, b) => b.total - a.total))

const nextDealer = computed(() => props.game.players[props.game.dealerIndex] ?? null)
const nextDealerSeat = computed(() => props.game.dealerIndex)

/**
 * Leaders tied at >= 200: the rules allow a single winner, so one more
 * round is played with every player. Null when there is no tie-break.
 */
const tieBreakText = computed<string | null>(() => {
  if (!isTieBreakRound(props.game)) return null
  const leaders = getLeaders(props.game.players)
  const names = leaders.map((p) => p.pseudo).join(', ')
  return `Égalité en tête à ${leaders[0]?.totalScore ?? 0} pts (${names}) : une manche de départage est jouée par tous les joueurs.`
})

// Just-completed round: roundNumber is unchanged by endRound, so it still
// points at the round whose results we're showing.
const completedRoundNumber = computed(() => props.game.roundNumber)

/** Headline explaining why the round ended (shown at the very top). */
const reasonText = computed<string | null>(() => {
  const reason = props.roundEnd?.reason
  if (!reason) return null
  switch (reason.kind) {
    case 'flip7':
      return `${reason.pseudo} a réalisé un Flip 7 : la manche s'arrête aussitôt.`
    case 'bust':
      return `${reason.pseudo} a tiré un deuxième ${reason.duplicateValue} et sort de la manche. Plus personne en jeu : la manche s'arrête.`
    case 'frozen':
      return `${reason.pseudo} a été arrêté par une carte Stop et garde ses points. Plus personne en jeu : la manche s'arrête.`
    case 'deck-empty':
      return "Plus aucune carte à piocher (toutes sont en jeu) : chaque joueur garde ses points et la manche s'arrête."
    case 'all-stopped':
      return 'Tous les joueurs se sont arrêtés ou ont été éliminés.'
    default: {
      const _exhaustive: never = reason
      return _exhaustive
    }
  }
})

/** Tint of the "why the round ended" note, matching the event's color. */
const reasonTint = computed(() => {
  const kind = props.roundEnd?.reason.kind
  if (kind === 'flip7') return 'bg-status-flip7/18'
  if (kind === 'bust') return 'bg-status-busted/12'
  if (kind === 'frozen') return 'bg-status-frozen/14'
  return 'bg-accent-info/12'
})

function deltaLabel(line: PlayerLine): string {
  if (line.gained) return `+${line.delta} cette manche`
  return 'aucun point cette manche'
}

/** Rank shared by equal totals (1, 2, 2, 4), as in the final standings. */
function rankOf(line: PlayerLine): number {
  return sortedLines.value.filter((other) => other.total > line.total).length + 1
}

function isEmptyHand(hand: PlayerLine['hand']): boolean {
  if (!hand) return true
  return hand.numberCards.length === 0 && hand.modifiers.length === 0 && hand.secondChance === null
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-[42rem] flex-1 flex-col gap-4 px-4 pt-4 pb-5 lg:pt-8">
    <header class="flex flex-col gap-3">
      <div>
        <p class="text-sm text-text-secondary">
          Manche <span class="tabular-nums">{{ completedRoundNumber }}</span> terminée
        </p>
        <h2 class="font-display text-[40px] leading-none font-black text-text-primary">Décompte</h2>
      </div>

      <!-- Why the round ended: surfaced here so it isn't missed when the
           table churns quickly (eg. the last active player busting). -->
      <p
        v-if="reasonText"
        class="rounded-xl px-3 py-2.5 text-sm leading-snug text-text-primary"
        :class="reasonTint"
      >
        {{ reasonText }}
      </p>

      <p
        v-if="tieBreakText"
        class="rounded-xl bg-status-flip7/18 px-3 py-2.5 text-sm leading-snug font-medium text-status-flip7-text"
        data-testid="tie-break-notice"
      >
        {{ tieBreakText }}
      </p>

      <p v-if="nextDealer" class="flex items-center gap-2 text-sm text-text-secondary">
        Prochain donneur
        <Avatar :pseudo="nextDealer.pseudo" :seat="nextDealerSeat" size="xs" />
        <span class="font-semibold text-text-primary">{{ nextDealer.pseudo }}</span>
      </p>
    </header>

    <ol class="flex flex-col gap-2">
      <li
        v-for="line in sortedLines"
        :key="line.pseudo"
        class="rounded-2xl bg-surface-raised px-3 py-2.5 ring-1 ring-surface-border"
      >
        <div class="flex items-center gap-2.5">
          <span
            class="w-4 shrink-0 text-center font-display text-lg font-extrabold text-text-tertiary tabular-nums"
            >{{ rankOf(line) }}</span
          >
          <Avatar :pseudo="line.pseudo" :seat="line.seat" size="sm" />
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-1.5">
              <span class="truncate text-[15px] font-semibold text-text-primary"
                >{{ line.pseudo
                }}<span v-if="line.seat === you" class="font-normal text-text-tertiary">
                  (toi)</span
                ></span
              >
              <StatusBadge v-if="line.status" :status="line.status" />
            </p>
            <p
              class="text-[13px] font-semibold tabular-nums"
              :class="line.gained ? 'text-status-active-text' : 'text-text-tertiary'"
            >
              {{ deltaLabel(line) }}
            </p>
          </div>
          <div class="flex shrink-0 flex-col items-end">
            <span
              class="font-display text-[30px] leading-none font-extrabold text-text-primary tabular-nums"
              >{{ line.total }}</span
            >
            <span class="text-xs text-text-tertiary">total</span>
          </div>
        </div>

        <!-- Final row of cards for this player (no need to open history). -->
        <div
          v-if="line.hand && !isEmptyHand(line.hand)"
          class="mt-2 flex flex-wrap items-center gap-1 pl-[66px]"
        >
          <CardView v-for="card in line.hand.numberCards" :key="card.id" :card="card" size="xs" />
          <CardView v-for="card in line.hand.modifiers" :key="card.id" :card="card" size="xs" />
          <CardView v-if="line.hand.secondChance" :card="line.hand.secondChance" size="xs" />
        </div>
        <p v-else-if="line.hand" class="mt-1 pl-[66px] text-[13px] text-text-tertiary">
          Aucune carte cette manche
        </p>
      </li>
    </ol>

    <!-- Sticky band: the list scrolls under a fade instead of showing
         through on both sides of the button. -->
    <div
      class="sticky bottom-0 -mx-4 mt-auto flex justify-center bg-linear-to-t from-surface-base from-60% to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div class="flex w-full flex-col items-center gap-2">
        <p
          v-if="waitingText"
          class="text-center text-[13px] text-text-secondary"
          role="status"
          data-testid="waiting-text"
        >
          {{ waitingText }}
        </p>
        <button
          type="button"
          class="h-13 w-full rounded-2xl bg-status-active px-6 text-base font-bold text-text-inverse shadow-lg shadow-status-active/30 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none md:h-14 md:w-auto md:min-w-72 md:px-12 md:text-lg"
          :disabled="nextDisabled"
          data-testid="next-round"
          @click="$emit('next')"
        >
          {{ nextLabel }}
        </button>
      </div>
    </div>
  </section>
</template>

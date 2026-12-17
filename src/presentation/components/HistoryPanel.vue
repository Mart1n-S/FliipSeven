<script setup lang="ts">
import { computed } from 'vue'
import { isFlipThreeCard, isFreezeCard, isSecondChanceCard } from '@/domain/entities/Card'
import CardView from '@/presentation/components/CardView.vue'
import type { HistoryEntry } from '@/presentation/stores/history'

const props = defineProps<{
  entries: readonly HistoryEntry[]
}>()

defineEmits<{ close: [] }>()

const reversedEntries = computed(() => [...props.entries].reverse())

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function describe(entry: HistoryEntry): string {
  switch (entry.kind) {
    case 'round-start':
      return `Manche ${entry.roundNumber} - distribution par ${entry.dealerPseudo}`
    case 'deal':
      return `Distribution à ${entry.playerPseudo}`
    case 'draw':
      return entry.forced
        ? `${entry.playerPseudo} reçoit une carte (Trois à la suite)`
        : `${entry.playerPseudo} pioche`
    case 'bust':
      return `${entry.playerPseudo} éliminé sur un doublon de ${entry.duplicateValue}`
    case 'flip7':
      return `${entry.playerPseudo} fait Flip 7 ! (+${entry.roundScore} pts)`
    case 'frozen':
      return `${entry.playerPseudo} est arrêté par une carte Stop (garde ses points)`
    case 'sc-save':
      return `Seconde Chance : ${entry.playerPseudo} évite le doublon de ${entry.duplicateValue}`
    case 'stay':
      return `${entry.playerPseudo} s'arrête (${entry.roundScore} pts)`
    case 'action-resolved':
      if (isFreezeCard(entry.card)) {
        return `Stop joué par ${entry.originPseudo} sur ${entry.targetPseudo ?? '-'}`
      }
      if (isFlipThreeCard(entry.card)) {
        return `Trois à la suite joué par ${entry.originPseudo} sur ${entry.targetPseudo ?? '-'}`
      }
      if (isSecondChanceCard(entry.card)) {
        if (entry.targetPseudo === null) {
          return `Seconde Chance défaussée (pas de joueur valide) par ${entry.originPseudo}`
        }
        return entry.originPseudo === entry.targetPseudo
          ? `${entry.originPseudo} garde sa Seconde Chance`
          : `${entry.originPseudo} donne une Seconde Chance à ${entry.targetPseudo}`
      }
      return `Action résolue par ${entry.originPseudo}`
    case 'round-end':
      return `Fin de la manche ${entry.roundNumber}`
    case 'game-finished':
      return `Partie terminée - vainqueur : ${entry.winnerPseudo}`
    case 'tie-break':
      return `Égalité en tête à ${entry.score} pts (${entry.pseudos.join(', ')}) : manche de départage`
    case 'deck-empty':
      return 'Pioche et défausse vides : la manche se termine (chacun garde ses points)'
    default: {
      const _exhaustive: never = entry
      return String(_exhaustive)
    }
  }
}

/**
 * Color accent per entry kind. Mirrors the status palette used in
 * StatusBadge / EventBanner so the journal feels visually consistent
 * with the rest of the game.
 */
const KIND_COLOR: Record<HistoryEntry['kind'], string> = {
  'round-start': 'text-accent-success-text',
  deal: 'text-text-tertiary',
  draw: 'text-text-secondary',
  bust: 'text-status-busted-text',
  flip7: 'text-status-flip7-text',
  frozen: 'text-status-frozen-text',
  'sc-save': 'text-accent-success-text',
  stay: 'text-status-active-text',
  'action-resolved': 'text-status-flip7-text',
  'round-end': 'text-accent-info-text',
  'game-finished': 'text-status-flip7-text',
  'tie-break': 'text-status-flip7-text',
  'deck-empty': 'text-accent-info-text',
}
</script>

<template>
  <div
    class="fixed inset-0 z-30 flex items-stretch justify-end bg-slate-950/70 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-label="Historique de la partie"
    @click.self="$emit('close')"
  >
    <aside
      class="flex h-full w-full max-w-md flex-col border-l border-surface-border bg-surface-base shadow-2xl"
    >
      <header class="flex items-center justify-between border-b border-surface-border px-4 py-3">
        <div>
          <p class="text-[10px] font-semibold tracking-wider text-text-tertiary uppercase">
            Journal
          </p>
          <h2 class="text-base font-semibold text-text-primary">Historique</h2>
          <p class="mt-0.5 font-mono text-xs text-text-tertiary tabular-nums">
            {{ entries.length }} évènement{{ entries.length > 1 ? 's' : '' }}
          </p>
        </div>
        <button
          type="button"
          class="rounded-lg p-2 text-text-secondary transition hover:bg-surface-raised hover:text-text-primary"
          aria-label="Fermer le journal"
          @click="$emit('close')"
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
      </header>

      <div
        v-if="entries.length === 0"
        class="flex flex-1 items-center justify-center px-4 text-sm text-text-tertiary"
      >
        Aucun évènement pour l'instant.
      </div>

      <ol v-else class="flex-1 divide-y divide-surface-border overflow-y-auto">
        <li
          v-for="(entry, i) in reversedEntries"
          :key="`${entry.timestamp}-${i}`"
          class="px-4 py-2.5"
        >
          <div class="flex items-baseline justify-between gap-3">
            <p class="text-sm font-medium" :class="KIND_COLOR[entry.kind]">
              {{ describe(entry) }}
            </p>
            <time class="font-mono text-xs whitespace-nowrap text-text-tertiary">
              {{ formatTime(entry.timestamp) }}
            </time>
          </div>

          <div
            v-if="entry.kind === 'deal' || entry.kind === 'draw'"
            class="mt-1.5 flex items-center gap-2"
          >
            <CardView :card="entry.card" size="sm" />
          </div>
          <div v-else-if="entry.kind === 'action-resolved'" class="mt-1.5 flex items-center gap-2">
            <CardView :card="entry.card" size="sm" />
          </div>

          <!-- Snapshot of the player's full row when they bust / stay /
               freeze / Flip 7 - useful for litige resolution. -->
          <div
            v-else-if="
              entry.kind === 'bust' ||
              entry.kind === 'stay' ||
              entry.kind === 'flip7' ||
              entry.kind === 'frozen'
            "
            class="mt-2 rounded-lg bg-surface-raised p-2 ring-1 ring-surface-border"
          >
            <p class="mb-1.5 text-[10px] font-semibold tracking-wide text-text-tertiary uppercase">
              Jeu de {{ entry.playerPseudo }}
            </p>
            <div
              v-if="
                entry.hand.numberCards.length === 0 &&
                entry.hand.modifiers.length === 0 &&
                entry.hand.secondChance === null
              "
              class="text-xs text-text-tertiary italic"
            >
              Aucune carte
            </div>
            <div v-else class="flex flex-wrap items-center gap-1.5">
              <CardView
                v-for="card in entry.hand.numberCards"
                :key="card.id"
                :card="card"
                size="sm"
              />
              <CardView
                v-for="card in entry.hand.modifiers"
                :key="card.id"
                :card="card"
                size="sm"
              />
              <CardView v-if="entry.hand.secondChance" :card="entry.hand.secondChance" size="sm" />
            </div>
          </div>

          <div
            v-else-if="entry.kind === 'round-end'"
            class="mt-1.5 grid grid-cols-1 gap-0.5 font-mono text-xs text-text-secondary"
          >
            <span v-for="s in entry.scores" :key="s.pseudo" class="flex justify-between gap-3">
              <span>{{ s.pseudo }}</span>
              <span class="tabular-nums">+{{ s.delta }} → {{ s.total }}</span>
            </span>
          </div>
        </li>
      </ol>
    </aside>
  </div>
</template>

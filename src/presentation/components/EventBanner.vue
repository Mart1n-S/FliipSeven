<script setup lang="ts">
import { computed } from 'vue'
import type { GameEvent } from '@/presentation/stores/gameStore'

const props = defineProps<{
  event: GameEvent
}>()

defineEmits<{
  dismiss: []
}>()

/** Official French card names (internal `freeze` = the "Stop" card). */
const ACTION_LABEL = {
  freeze: 'Stop',
  'flip-three': 'Trois à la suite',
  'second-chance': 'Seconde Chance',
} as const

type Icon = 'cross' | 'star' | 'padlock' | 'heart' | 'three' | 'flag' | 'empty' | 'clock'

/** What happened when the time ran out. */
function timeoutText(e: Extract<GameEvent, { kind: 'timeout' }>): string {
  const card = `La carte ${e.card === null ? 'spéciale' : ACTION_LABEL[e.card.action]}`
  switch (e.outcome) {
    case 'drew':
      return `Une carte est piochée pour ${e.playerPseudo}.`
    case 'stayed':
      return `${e.playerPseudo} s'arrête et garde ses points.`
    case 'took':
      return `${card} revient à ${e.playerPseudo}.`
    case 'gave':
      return `${card} va à ${e.targetPseudo ?? ''}.`
  }
}

/**
 * Per-kind banner data: a short headline, one line of detail, the tint
 * of the banner and the icon shown in its colored tile.
 */
interface BannerStyle {
  readonly headline: string
  readonly sub: string
  readonly icon: Icon
  /** Banner background tint. */
  readonly tint: string
  /** Icon tile background + icon color. */
  readonly tile: string
}

const RED = { tint: 'bg-status-busted/12', tile: 'bg-status-busted text-white' }
const GOLD = { tint: 'bg-status-flip7/18', tile: 'bg-status-flip7 text-text-inverse' }
/** The light blue of the Stop card. */
const STOP_BLUE = { tint: 'bg-status-frozen/16', tile: 'bg-status-frozen text-text-inverse' }
const ROSE = { tint: 'bg-accent-second/14', tile: 'bg-accent-second text-text-inverse' }
const VIOLET = { tint: 'bg-accent-three/14', tile: 'bg-accent-three text-white' }
const BLUE = { tint: 'bg-accent-info/12', tile: 'bg-accent-info text-white' }

const style = computed<BannerStyle>(() => {
  const e = props.event
  switch (e.kind) {
    case 'bust':
      return {
        headline: `${e.playerPseudo} est éliminé`,
        sub: `Deuxième ${e.duplicateCard.value} : aucun point cette manche.`,
        icon: 'cross',
        ...RED,
      }
    case 'flip7':
      return {
        headline: `${e.playerPseudo} réussit le Flip 7`,
        sub: '7 cartes différentes : +15 points.',
        icon: 'star',
        ...GOLD,
      }
    case 'frozen':
      return {
        headline: `Carte Stop pour ${e.playerPseudo}`,
        sub: 'Sort de la manche et garde ses points.',
        icon: 'padlock',
        ...STOP_BLUE,
      }
    case 'second-chance-save':
      return {
        headline: `${e.playerPseudo} utilise sa Seconde Chance`,
        sub: `Le ${e.duplicateCard.value} pioché et la Seconde Chance sont défaussés.`,
        icon: 'heart',
        ...ROSE,
      }
    case 'action-drawn': {
      const action = e.card.action
      const tone = action === 'freeze' ? STOP_BLUE : action === 'flip-three' ? VIOLET : ROSE
      const icon: Icon =
        action === 'freeze' ? 'padlock' : action === 'flip-three' ? 'three' : 'heart'
      return {
        headline: `${e.playerPseudo} pioche la carte ${ACTION_LABEL[action]}`,
        sub: 'En attente du choix du joueur visé.',
        icon,
        ...tone,
      }
    }
    case 'round-ended':
      return {
        headline: `Manche ${e.roundNumber} terminée`,
        sub: 'Place au décompte des points.',
        icon: 'flag',
        ...BLUE,
      }
    case 'game-finished':
      return {
        headline: 'Partie terminée',
        sub: 'Le classement final est prêt.',
        icon: 'star',
        ...GOLD,
      }
    case 'deck-empty':
      return {
        headline: 'Plus aucune carte à piocher',
        sub: 'Toutes les cartes sont en jeu : chacun garde ses points, la manche se termine.',
        icon: 'empty',
        ...BLUE,
      }
    case 'timeout':
      return {
        headline: `Temps écoulé pour ${e.playerPseudo}`,
        sub: timeoutText(e),
        icon: 'clock',
        ...BLUE,
      }
    default: {
      const _exhaustive: never = e
      return { headline: String(_exhaustive), sub: '', icon: 'flag', ...BLUE }
    }
  }
})
</script>

<template>
  <output
    class="mx-4 mt-3 flex items-center gap-3 rounded-2xl py-2.5 pr-1.5 pl-2.5 lg:mx-auto lg:w-full lg:max-w-[65rem]"
    :class="style.tint"
  >
    <span
      class="flex size-9 shrink-0 items-center justify-center rounded-xl"
      :class="style.tile"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        class="size-5"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path v-if="style.icon === 'cross'" d="M7 7l10 10M17 7L7 17" />
        <path
          v-else-if="style.icon === 'star'"
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
        />
        <template v-else-if="style.icon === 'padlock'">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </template>
        <path
          v-else-if="style.icon === 'heart'"
          d="M12 20s-7-4.4-9.2-8.6C1.4 8.4 3 4.8 6.4 4.5c2.1-.2 3.8 1 5.6 3 1.8-2 3.5-3.2 5.6-3 3.4.3 5 3.9 3.6 6.9C19 15.6 12 20 12 20z"
        />
        <template v-else-if="style.icon === 'three'">
          <rect x="3" y="6" width="7" height="12" rx="1.5" />
          <rect x="14" y="6" width="7" height="12" rx="1.5" />
          <path d="M12 4v16" />
        </template>
        <template v-else-if="style.icon === 'empty'">
          <rect x="5" y="4" width="14" height="16" rx="2" stroke-dasharray="3 3" />
        </template>
        <template v-else-if="style.icon === 'clock'">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </template>
        <template v-else>
          <path d="M5 21V4" />
          <path d="M5 4h11l-2 4 2 4H5" />
        </template>
      </svg>
    </span>

    <div class="min-w-0 flex-1">
      <h3 class="text-[15px] leading-snug font-semibold text-text-primary">
        {{ style.headline }}
      </h3>
      <p class="text-[13px] leading-snug text-text-secondary">{{ style.sub }}</p>
    </div>

    <button
      type="button"
      class="flex size-9 shrink-0 items-center justify-center rounded-xl text-text-secondary transition hover:bg-surface-raised/60 hover:text-text-primary"
      aria-label="Fermer le message"
      @click="$emit('dismiss')"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 20 20"
        fill="currentColor"
        class="size-4"
        aria-hidden="true"
      >
        <path
          d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"
        />
      </svg>
    </button>
  </output>
</template>

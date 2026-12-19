<script setup lang="ts">
import { useEventListener, useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ActionCard } from '@/domain/entities/Card'
import { createCardId } from '@/domain/value-objects/CardId'
import CardView from '@/presentation/components/CardView.vue'
import PadlockIcon from '@/presentation/components/PadlockIcon.vue'
import { SPLASH_DURATION_MS, type Splash } from '@/presentation/composables/useEventSplash'

const props = withDefaults(
  defineProps<{
    splash: Splash
    /**
     * Online, the same short time on every phone, imposed by the server
     * (ms); by default, each moment's own time.
     */
    durationMs?: number | null
    /** Online, nobody skips: the game waits for everyone to have seen it. */
    skippable?: boolean
  }>(),
  { durationMs: null, skippable: true },
)

const emit = defineEmits<{
  done: []
}>()

let timer: ReturnType<typeof setTimeout> | null = null

const duration = computed(() => props.durationMs ?? SPLASH_DURATION_MS[props.splash.kind])
/** Bumped on every (re)start so the countdown bar restarts with the clock. */
const run = ref(0)

function schedule(): void {
  if (timer !== null) clearTimeout(timer)
  run.value += 1
  timer = setTimeout(() => {
    timer = null
    emit('done')
  }, duration.value)
}

onMounted(schedule)
// A new moment can replace the current one before it ends: restart the clock.
watch(() => props.splash, schedule)
onBeforeUnmount(() => {
  if (timer !== null) clearTimeout(timer)
})

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.skippable) emit('done')
})

const isTouch = useMediaQuery('(pointer: coarse)')

/** The Stop card itself, shown as it is drawn. */
const STOP_CARD: ActionCard = { id: createCardId('splash-stop'), kind: 'action', action: 'freeze' }

/** Jagged tear line shared by the two halves of the torn card. */
const TEAR_LEFT =
  'polygon(0 0, 52% 0, 46% 17%, 56% 33%, 45% 50%, 55% 67%, 46% 84%, 52% 100%, 0 100%)'
const TEAR_RIGHT =
  'polygon(52% 0, 100% 0, 100% 100%, 52% 100%, 46% 84%, 55% 67%, 45% 50%, 56% 33%, 46% 17%)'

const PALETTE = ['#4c8dff', '#ff5fa2', '#1fd1a0', '#ffc83d', '#8b6cff', '#ff8b2b']

/** The three face-down cards of Trois à la suite, dealt one after the other. */
const THREE_CARDS = [
  { transform: 'translateX(-96px) rotate(-12deg)', delay: '.15s' },
  { transform: 'translateX(0px) rotate(0deg)', delay: '.6s' },
  { transform: 'translateX(96px) rotate(12deg)', delay: '1.05s' },
] as const

const CONFETTI = Array.from({ length: 14 }, (_, i) => ({
  left: `${4 + i * 7}%`,
  color: PALETTE[i % PALETTE.length],
  delay: `${(0.6 + (i % 4) * 0.2).toFixed(2)}s`,
}))

const fan = computed(() => {
  if (props.splash.kind !== 'flip7') return []
  const cards = props.splash.cards.slice(0, 7)
  const middle = (cards.length - 1) / 2
  return cards.map((card, i) => ({
    card,
    transform: `rotate(${(i - middle) * 13}deg)`,
    delay: `${(0.05 + i * 0.08).toFixed(2)}s`,
  }))
})

/** Who ends up with a freshly drawn Seconde Chance, in words. */
const gained = computed(() => {
  if (props.splash.kind !== 'second-chance-gained') return null
  const { origin, target, originOut } = props.splash
  // Why it cannot stay with the player who drew it.
  const reason = originOut ? `${origin} n'est plus dans la manche` : `${origin} en a déjà une`
  if (target === null) {
    return {
      tag: 'Défaussée',
      discarded: true,
      lines: [`${reason} et personne d'autre ne peut la recevoir.`, 'La carte est défaussée.'],
    }
  }
  if (target === origin) {
    return {
      tag: 'Gardée',
      discarded: false,
      lines: [
        `${origin} pioche une Seconde Chance et la garde.`,
        'Elle annulera son prochain doublon.',
      ],
    }
  }
  return {
    tag: `Donnée à ${target}`,
    discarded: false,
    lines: [
      originOut
        ? `${reason} : sa Seconde Chance va à ${target}.`
        : `${reason} : celle-ci va à ${target}.`,
      `Elle annulera le prochain doublon de ${target}.`,
    ],
  }
})

/** "garde ses 12 points" / "garde son point" / nothing to keep yet. */
const stopDetail = computed(() => {
  if (props.splash.kind !== 'stop') return ''
  const { pseudo, points } = props.splash
  if (points === 0) return `${pseudo} sort de la manche, sans point pour cette fois.`
  if (points === 1) return `${pseudo} sort de la manche et garde son point.`
  return `${pseudo} sort de la manche et garde ses ${points} points.`
})
</script>

<template>
  <div
    class="fx fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#0a0818]/80 px-6 text-center backdrop-blur-[2px]"
    style="animation: fx-fade 0.2s ease-out both"
    role="status"
    aria-live="assertive"
    data-testid="event-splash"
    :data-kind="splash.kind"
  >
    <!-- Carte Stop: the card slams down on the target and its padlock snaps shut. -->
    <template v-if="splash.kind === 'stop'">
      <div
        class="absolute top-1/2 left-1/2 size-[620px] -translate-x-1/2 -translate-y-1/2"
        style="animation: fx-grow 0.5s ease-out 0.15s both"
        aria-hidden="true"
      >
        <div
          class="size-full rounded-full"
          style="
            background: repeating-conic-gradient(
              rgb(127 195 232 / 0.24) 0deg 9deg,
              transparent 9deg 18deg
            );
            animation: fx-spin 9s linear infinite;
          "
        />
      </div>
      <div
        class="relative h-[220px] w-[240px]"
        style="animation: fx-shake 0.35s ease-out 0.42s both"
        aria-hidden="true"
      >
        <div
          class="absolute top-[42px] left-[72px] scale-[1.45]"
          :style="{
            transform: 'rotate(-6deg)',
            animation: 'fx-slam 0.5s cubic-bezier(.2,.8,.3,1) 0.1s both',
          }"
        >
          <CardView :card="STOP_CARD" size="lg" />
        </div>
        <span
          class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#7fc3e8] opacity-0"
          style="animation: fx-ring 0.9s ease-out 0.7s both"
        />
        <span
          class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#7fc3e8] opacity-0"
          style="animation: fx-ring 0.9s ease-out 1s both"
        />
        <span
          class="absolute right-0 bottom-0 flex size-[92px] items-center justify-center rounded-full bg-[#f6eed8] ring-4 ring-[#e9b62c]"
          style="animation: fx-pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) 0.6s both"
        >
          <PadlockIcon class="h-[50px] w-[44px]" />
        </span>
      </div>
      <div class="relative mt-6" style="animation: fx-rise 0.35s ease-out 0.7s both">
        <p class="font-display text-[44px] leading-none font-black text-[#8fcbf0]">Carte Stop</p>
        <p class="mt-3 text-[15px] text-[#b9b5d6]">{{ stopDetail }}</p>
      </div>
    </template>

    <!-- Seconde Chance: the heart tears the duplicate card in two. -->
    <template v-else-if="splash.kind === 'second-chance'">
      <div class="relative h-[210px] w-[240px]" aria-hidden="true">
        <div
          class="absolute top-[34px] left-[72px] h-[137px] w-24"
          style="animation: fx-drop 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) 0.05s both"
        >
          <span
            class="absolute inset-0 block"
            :style="{
              clipPath: TEAR_LEFT,
              transform: 'translate(-34px, 26px) rotate(-16deg)',
              animation: 'fx-tear 0.55s cubic-bezier(.3,.7,.4,1) 1.15s both',
            }"
          >
            <CardView :card="splash.card" size="lg" />
          </span>
          <span
            class="absolute inset-0 block"
            :style="{
              clipPath: TEAR_RIGHT,
              transform: 'translate(34px, 34px) rotate(14deg)',
              animation: 'fx-tear 0.55s cubic-bezier(.3,.7,.4,1) 1.15s both',
            }"
          >
            <CardView :card="splash.card" size="lg" />
          </span>
        </div>
        <span
          class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#ff5fa2] opacity-0"
          style="animation: fx-ring 0.9s ease-out 0.6s both"
        />
        <span
          class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#ff5fa2] opacity-0"
          style="animation: fx-ring 0.9s ease-out 0.9s both"
        />
        <svg
          viewBox="0 0 24 24"
          class="absolute right-0 bottom-0 size-[92px]"
          style="animation: fx-pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) 0.5s both"
        >
          <path
            d="M12 21s-7.5-4.6-10-9.2C.4 8.6 2.1 4.5 6 4.1c2.3-.2 4.1 1.1 6 3.2 1.9-2.1 3.7-3.4 6-3.2 3.9.4 5.6 4.5 4 7.7C19.5 16.4 12 21 12 21z"
            fill="#ff5fa2"
            stroke="#ffffff"
            stroke-width="1.4"
          />
        </svg>
      </div>
      <div class="relative mt-6" style="animation: fx-rise 0.35s ease-out 0.9s both">
        <p class="font-display text-[44px] leading-none font-black text-[#ff8fbf]">
          Seconde Chance
        </p>
        <p class="mt-3 text-[15px] text-[#b9b5d6]">
          {{ splash.pseudo }} reste en jeu.<br />
          Le {{ splash.card.value }} pioché et la Seconde Chance sont défaussés.
        </p>
      </div>
    </template>

    <!-- Seconde Chance drawn: the card lands with a heart, kept or passed on. -->
    <template v-else-if="splash.kind === 'second-chance-gained' && gained">
      <div class="relative h-[210px] w-[240px]" aria-hidden="true">
        <span
          class="absolute top-1/2 left-1/2 size-[230px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style="
            background: radial-gradient(circle, rgb(255 95 162 / 0.38), rgb(255 95 162 / 0) 70%);
            animation: fx-grow 0.6s ease-out 0.35s both;
          "
        />
        <div
          class="absolute top-[34px] left-[72px]"
          :class="{ 'opacity-60 grayscale': gained.discarded }"
          style="animation: fx-drop 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) 0.05s both"
        >
          <CardView :card="splash.card" size="lg" />
        </div>
        <template v-if="!gained.discarded">
          <span
            class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#ff5fa2] opacity-0"
            style="animation: fx-ring 0.9s ease-out 0.6s both"
          />
          <span
            class="absolute right-1 bottom-1 size-[84px] rounded-full border-[3px] border-[#ff5fa2] opacity-0"
            style="animation: fx-ring 0.9s ease-out 0.9s both"
          />
          <svg
            viewBox="0 0 24 24"
            class="absolute right-0 bottom-0 size-[92px]"
            style="animation: fx-pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) 0.5s both"
          >
            <path
              d="M12 21s-7.5-4.6-10-9.2C.4 8.6 2.1 4.5 6 4.1c2.3-.2 4.1 1.1 6 3.2 1.9-2.1 3.7-3.4 6-3.2 3.9.4 5.6 4.5 4 7.7C19.5 16.4 12 21 12 21z"
              fill="#ff5fa2"
              stroke="#ffffff"
              stroke-width="1.4"
            />
          </svg>
        </template>
        <svg
          v-else
          viewBox="0 0 24 24"
          class="absolute right-2 bottom-2 size-[76px] rounded-full bg-[#4a4668] p-4 text-white ring-4 ring-[#0a0818]"
          style="animation: fx-pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) 0.5s both"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
        >
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      </div>
      <div class="relative mt-6" style="animation: fx-rise 0.35s ease-out 0.9s both">
        <span
          class="inline-block rounded-full bg-[#ff5fa2]/15 px-3 py-1 text-[13px] font-semibold text-[#ff8fbf]"
          >{{ gained.tag }}</span
        >
        <p class="mt-3 font-display text-[44px] leading-none font-black text-[#ff8fbf]">
          Seconde Chance
        </p>
        <p class="mt-3 text-[15px] text-[#b9b5d6]">
          {{ gained.lines[0] }}<br />
          {{ gained.lines[1] }}
        </p>
      </div>
    </template>

    <!-- Trois à la suite: three face-down cards, numbered, dealt one by one. -->
    <template v-else-if="splash.kind === 'three'">
      <div class="relative flex h-[200px] w-[300px] items-center justify-center" aria-hidden="true">
        <div
          v-for="(card, i) in THREE_CARDS"
          :key="i"
          class="absolute flex h-[124px] w-[88px] items-center justify-center rounded-xl bg-[#8b6cff] font-display text-[64px] font-black text-white shadow-[0_10px_30px_rgb(0_0_0/0.45)] ring-4 ring-white/25 ring-inset"
          :style="{
            transform: card.transform,
            animation: `fx-deal 0.45s cubic-bezier(.2,.8,.3,1) ${card.delay} both`,
          }"
        >
          ?
          <span
            class="absolute -top-2.5 -right-2.5 flex size-[30px] items-center justify-center rounded-full bg-white font-sans text-[15px] font-bold text-[#5537d0]"
            >{{ i + 1 }}</span
          >
        </div>
      </div>
      <div class="relative mt-8" style="animation: fx-rise 0.35s ease-out 1.2s both">
        <p class="font-display text-[44px] leading-none font-black text-[#a994ff]">
          Trois à la suite
        </p>
        <p class="mt-3 text-[15px] text-[#b9b5d6]">
          {{ splash.pseudo }} reçoit les 3 prochaines cartes,<br />sans pouvoir s'arrêter.
        </p>
      </div>
    </template>

    <!-- Éliminé: the two identical cards crash into each other. -->
    <template v-else-if="splash.kind === 'bust'">
      <div
        class="absolute inset-0 opacity-35"
        style="
          background: radial-gradient(
            circle at 50% 42%,
            rgb(240 68 74 / 0.55),
            rgb(240 68 74 / 0) 65%
          );
          animation: fx-flash 0.6s ease-out 0.45s both;
        "
        aria-hidden="true"
      />
      <div
        class="relative flex h-[150px] w-[300px] items-center justify-center"
        style="animation: fx-shake 0.35s ease-out 0.5s both"
        aria-hidden="true"
      >
        <span
          class="absolute rounded-xl ring-[3px] ring-[#f0444a]"
          style="
            transform: translateX(-34px) rotate(-8deg);
            animation: fx-left 0.45s cubic-bezier(0.3, 0.7, 0.4, 1) 0.05s both;
          "
        >
          <CardView :card="splash.cards[0]" size="lg" />
        </span>
        <span
          class="absolute rounded-xl ring-[3px] ring-[#f0444a]"
          style="
            transform: translateX(34px) rotate(8deg);
            animation: fx-right 0.45s cubic-bezier(0.3, 0.7, 0.4, 1) 0.05s both;
          "
        >
          <CardView :card="splash.cards[1]" size="lg" />
        </span>
      </div>
      <div class="relative mt-8">
        <p
          class="font-display text-[68px] leading-[0.9] font-black text-[#f0444a]"
          style="
            transform: rotate(-4deg);
            animation: fx-slam 0.45s cubic-bezier(0.2, 0.8, 0.3, 1) 0.55s both;
          "
          aria-hidden="true"
        >
          ÉLIMINÉ
        </p>
        <p
          class="mt-4 text-xl font-bold text-[#f3f1ff]"
          style="animation: fx-rise 0.35s ease-out 0.85s both"
        >
          {{ splash.pseudo }} sort de la manche
        </p>
        <p
          class="mt-1 text-[15px] text-[#b9b5d6]"
          style="animation: fx-rise 0.35s ease-out 0.9s both"
        >
          Deuxième {{ splash.cards[1].value }} : aucun point cette manche.
        </p>
      </div>
    </template>

    <!-- Flip 7: the seven cards fan out under a shower of confetti. -->
    <template v-else-if="splash.kind === 'flip7'">
      <div
        class="absolute top-1/2 left-1/2 size-[640px] -translate-x-1/2 -translate-y-[60%]"
        style="animation: fx-grow 0.6s ease-out both"
        aria-hidden="true"
      >
        <div
          class="size-full rounded-full"
          style="
            background: repeating-conic-gradient(
              rgb(255 200 61 / 0.24) 0deg 8deg,
              transparent 8deg 16deg
            );
            animation: fx-spin 12s linear infinite;
          "
        />
      </div>
      <span
        v-for="(piece, i) in CONFETTI"
        :key="i"
        class="absolute top-0 h-3.5 w-2.5 rounded-[2px] opacity-0"
        :style="{
          left: piece.left,
          background: piece.color,
          animation: `fx-fall 2.6s cubic-bezier(.3,.5,.6,1) ${piece.delay} both`,
        }"
        aria-hidden="true"
      />
      <div class="relative h-[180px] w-[320px]" aria-hidden="true">
        <span
          v-for="item in fan"
          :key="item.card.id"
          class="absolute top-[50px] left-[132px] block origin-[50%_230%]"
          :style="{
            transform: item.transform,
            animation: `fx-fan 0.4s cubic-bezier(.2,.8,.3,1.2) ${item.delay} both`,
          }"
        >
          <CardView :card="item.card" size="md" />
        </span>
      </div>
      <div class="relative flex items-center gap-3.5">
        <p
          class="font-display text-[84px] leading-[0.9] font-black text-[#ffc83d] [text-shadow:0_4px_0_#8a5f00]"
          style="
            transform: rotate(-3deg);
            animation: fx-slam 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) 0.8s both;
          "
        >
          FLIP 7
        </p>
        <span
          class="rounded-full bg-[#ffc83d] px-3 py-1.5 text-xl font-extrabold text-[#2a1e00]"
          style="animation: fx-pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) 1.15s both"
          >+15</span
        >
      </div>
      <p
        class="relative mt-4 text-[15px] text-[#b9b5d6]"
        style="animation: fx-rise 0.35s ease-out 1.25s both"
      >
        {{ splash.pseudo }} a 7 cartes différentes : la manche s'arrête.
      </p>
    </template>

    <!-- Time left before the table comes back, and how to skip the wait. -->
    <div
      class="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2.5 pb-[max(1.75rem,env(safe-area-inset-bottom))]"
      aria-hidden="true"
    >
      <p v-if="skippable" class="text-[13px] font-medium text-[#9591b6]">
        {{ isTouch ? "Touchez l'écran pour continuer" : 'Cliquez pour continuer' }}
      </p>
      <span class="block h-1 w-36 overflow-hidden rounded-full bg-white/12">
        <span
          :key="run"
          class="block h-full origin-left rounded-full bg-white/55"
          :style="{ animation: `fx-countdown ${duration}ms linear both` }"
          data-testid="splash-countdown"
        />
      </span>
    </div>

    <!-- Any tap skips the animation (online, a tap does nothing: everyone waits). -->
    <button
      v-if="skippable"
      type="button"
      class="absolute inset-0 z-10 cursor-pointer"
      aria-label="Passer l'animation"
      @click="emit('done')"
    />
  </div>
</template>

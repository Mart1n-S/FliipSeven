<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  rowScore,
  type Face,
  type MiniCard,
  type MiniRow,
  type RowStatus,
  type Scene,
  type Tone,
} from '@/presentation/components/howToPlayScenes'

/**
 * One example of "Comment jouer": a tiny round, shown finished, that plays
 * frame by frame only when asked to. Nothing moves on its own, so the page
 * stays calm and one example can be followed at a time.
 */
const props = defineProps<{
  scene: Scene
  /** Position in the list, shown before the title. */
  number: number
  /** Turns false when another example starts: this one then pauses. */
  current: boolean
}>()

const emit = defineEmits<{
  /** This example starts (or resumes) playing. */
  play: []
}>()

/** The end-of-game bars run from 0 to this, so 200 sits near the end. */
const BAR_MAX = 220
const WIN_THRESHOLD = 200

type Playback = 'still' | 'playing' | 'paused' | 'done'

const lastIndex = computed(() => props.scene.frames.length - 1)
/** Shown finished until played: the page reads as a set of examples. */
const index = ref(lastIndex.value)
const playback = ref<Playback>('still')
/** Bumped on every (re)start so the table is dealt again from scratch. */
const run = ref(0)
const frame = computed(() => props.scene.frames[index.value]!)

let timer: ReturnType<typeof setTimeout> | null = null

function clear(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

function scheduleNext(): void {
  const next = index.value + 1
  const following = props.scene.frames[next]
  if (following === undefined) {
    playback.value = 'done'
    return
  }
  timer = setTimeout(() => {
    timer = null
    index.value = next
    scheduleNext()
  }, following.delay)
}

function pause(): void {
  clear()
  playback.value = 'paused'
}

/** Lire / Reprendre / Rejouer, or Pause while it plays. */
function toggle(): void {
  if (playback.value === 'playing') {
    pause()
    return
  }
  if (playback.value !== 'paused') {
    run.value += 1
    index.value = 0
  }
  playback.value = 'playing'
  emit('play')
  scheduleNext()
}

watch(
  () => props.current,
  (isCurrent) => {
    if (!isCurrent && playback.value === 'playing') pause()
  },
)
onBeforeUnmount(clear)

const BUTTONS: Record<Playback, { text: string; verb: string; icon: 'play' | 'pause' | 'replay' }> =
  {
    still: { text: 'Lire', verb: 'Lire', icon: 'play' },
    playing: { text: 'Pause', verb: 'Mettre en pause', icon: 'pause' },
    paused: { text: 'Reprendre', verb: 'Reprendre', icon: 'play' },
    done: { text: 'Rejouer', verb: 'Rejouer', icon: 'replay' },
  }
const button = computed(() => BUTTONS[playback.value])

// --- Looks ---------------------------------------------------------------

const ROW_RING: Record<RowStatus, string> = {
  idle: 'ring-1 ring-surface-border',
  turn: 'ring-2 ring-status-active',
  stayed: 'ring-1 ring-surface-border',
  frozen: 'ring-2 ring-status-frozen',
  busted: 'ring-1 ring-surface-border',
  flip7: 'ring-2 ring-status-flip7',
  winner: 'ring-2 ring-status-flip7',
}

function scoreColor(row: MiniRow): string {
  switch (row.status) {
    case 'turn':
      return 'text-status-active-text'
    case 'flip7':
    case 'winner':
      return 'text-status-flip7-text'
    case 'frozen':
      return 'text-status-frozen-text'
    case 'busted':
      return 'text-text-tertiary'
    default:
      return 'text-text-primary'
  }
}

const TONES: Record<Tone, string> = {
  good: 'bg-status-active/15 text-status-active-text',
  bad: 'bg-status-busted/15 text-status-busted-text',
  gold: 'bg-status-flip7/20 text-status-flip7-text',
  second: 'bg-accent-second/15 text-accent-second-text',
  frozen: 'bg-status-frozen/15 text-status-frozen-text',
}

/** Background and text of a card face; number cards take a seat color. */
function faceClass(face: Face): string {
  if (typeof face === 'number') return 'bg-(--seat-bg) text-(--seat-fg)'
  switch (face) {
    case 'sc':
      return 'bg-accent-second text-white'
    case 'stop':
      return 'bg-status-frozen text-text-inverse'
    case 'three':
      return 'bg-accent-three text-white'
    default:
      return 'bg-status-active/20 text-status-active-text'
  }
}

/**
 * A card is two layers: the slot, dealt in once and faded when discarded,
 * and the card itself, which shakes or hops. Keeping the deal on its own
 * layer means a mark that comes and goes never deals the card again.
 */
function slotClass(card: MiniCard, row: MiniRow): string {
  if (card.mark === 'gone') return 'opacity-35 rotate-[-8deg] translate-y-1'
  if (row.status === 'busted' && card.mark !== 'dup') return 'opacity-35'
  return ''
}

function cardClass(card: MiniCard, row: MiniRow): string {
  const seat = typeof card.face === 'number' ? `seat-${card.face % 8}` : ''
  if (card.mark === 'dup') {
    return `${seat} ring-[3px] ring-status-busted shadow-[0_0_0_5px_rgb(240_68_74/0.22)]`
  }
  if (row.status === 'flip7') return `${seat} ring-2 ring-status-flip7`
  return `${seat} ring-1 ring-surface-border`
}

function cardStyle(card: MiniCard, row: MiniRow, position: number): Record<string, string> {
  if (card.mark === 'dup') return { animation: 'fx-shake 0.45s ease-out both' }
  if (row.status === 'flip7') {
    return { animation: `how-hop 0.4s ease-out ${(position * 0.05).toFixed(2)}s both` }
  }
  return {}
}

function barWidth(total: number): string {
  return `${Math.min(100, (total / BAR_MAX) * 100).toFixed(1)}%`
}

/** Points the round brought to a player of the end-of-game example. */
function gain(position: number): number {
  const start = props.scene.frames[0]?.rows[position]?.total ?? 0
  return (frame.value.rows[position]?.total ?? 0) - start
}
</script>

<template>
  <article
    class="fx flex h-full flex-col rounded-3xl bg-surface-raised/85 p-4 ring-1 ring-surface-border backdrop-blur lg:p-5"
    :aria-labelledby="`how-${scene.id}`"
    data-testid="how-to-play-scene"
  >
    <header class="flex items-center gap-2.5">
      <span
        class="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-overlay font-display text-base font-black text-text-secondary"
        aria-hidden="true"
        >{{ number }}</span
      >
      <h3
        :id="`how-${scene.id}`"
        class="min-w-0 flex-1 font-display text-[22px] leading-none font-black text-text-primary lg:text-[26px]"
      >
        {{ scene.title }}
      </h3>
      <button
        type="button"
        class="flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ring-1 transition lg:h-9 lg:px-3.5 lg:text-sm"
        :class="
          playback === 'playing'
            ? 'bg-status-active/15 text-status-active-text ring-status-active/40'
            : 'bg-surface-overlay text-text-primary ring-surface-border hover:ring-text-tertiary'
        "
        :aria-label="`${button.verb} l’exemple « ${scene.title} »`"
        data-testid="how-play"
        @click="toggle"
      >
        <svg
          v-if="button.icon === 'play'"
          viewBox="0 0 16 16"
          class="size-3"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            d="M4 2.5v11a.5.5 0 0 0 .77.42l8.5-5.5a.5.5 0 0 0 0-.84l-8.5-5.5A.5.5 0 0 0 4 2.5Z"
          />
        </svg>
        <svg
          v-else-if="button.icon === 'pause'"
          viewBox="0 0 16 16"
          class="size-3"
          fill="currentColor"
          aria-hidden="true"
        >
          <rect x="3" y="2.5" width="3.5" height="11" rx="1" />
          <rect x="9.5" y="2.5" width="3.5" height="11" rx="1" />
        </svg>
        <svg
          v-else
          viewBox="0 0 16 16"
          class="size-3.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4" />
          <path d="M2.5 2.5v3h3" />
        </svg>
        {{ button.text }}
      </button>
    </header>
    <p class="mt-2 text-[13px] leading-snug text-text-secondary lg:text-sm">{{ scene.caption }}</p>
    <p class="sr-only">{{ scene.summary }}</p>

    <!-- Still until played: no card deals in or shakes on its own. -->
    <div
      class="mt-auto pt-3"
      :class="playback === 'still' ? '[&_*]:animate-none!' : ''"
      aria-hidden="true"
    >
      <!-- Rows of cards, as on the table. -->
      <div v-if="scene.kind === 'cards'" :key="run" class="flex flex-col gap-1.5">
        <div
          v-for="(row, r) in frame.rows"
          :key="r"
          class="flex items-center gap-1.5 rounded-xl bg-surface-base/50 px-2 py-1.5 transition-shadow lg:gap-2 lg:px-2.5"
          :class="[ROW_RING[row.status], row.name ? `seat-${row.seat}` : '']"
        >
          <span
            v-if="row.name"
            class="w-8 shrink-0 text-xs font-bold text-(--seat-fg) lg:w-9 lg:text-[13px]"
            >{{ row.name }}</span
          >
          <span class="flex min-h-10 min-w-0 flex-1 items-center gap-1 lg:min-h-[52px] lg:gap-1.5">
            <span
              v-for="(card, c) in row.cards"
              :key="card.key"
              class="relative block h-10 w-7 min-w-5 shrink transition-[opacity,rotate,translate] duration-500 lg:h-[52px] lg:w-9"
              :class="slotClass(card, row)"
              style="animation: how-deal 0.35s cubic-bezier(0.2, 0.8, 0.3, 1.2) both"
              data-testid="how-card"
              :data-face="card.face"
              :data-mark="card.mark ?? undefined"
            >
              <span
                class="absolute inset-0 rounded-md bg-surface-raised shadow-sm lg:rounded-lg"
                :class="cardClass(card, row)"
                :style="cardStyle(card, row, c)"
              >
                <span
                  class="absolute inset-[2.5px] flex items-center justify-center rounded-[4px] font-display leading-none font-black lg:inset-[3px] lg:rounded-md"
                  :class="faceClass(card.face)"
                >
                  <span v-if="typeof card.face === 'number'" class="text-[20px] lg:text-[27px]">{{
                    card.face
                  }}</span>
                  <svg
                    v-else-if="card.face === 'sc'"
                    viewBox="0 0 24 24"
                    class="size-3.5 lg:size-[18px]"
                    fill="currentColor"
                  >
                    <path
                      d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.5.2.4.8.4 1 0 .7-1.3 2.2-2.5 4.3-2.5 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z"
                    />
                  </svg>
                  <span
                    v-else-if="card.face === 'stop'"
                    class="font-sans text-[8px] font-black tracking-tight lg:text-[10px]"
                    >STOP</span
                  >
                  <svg
                    v-else-if="card.face === 'three'"
                    viewBox="0 0 24 24"
                    class="size-4 lg:size-5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <!-- Three cards fanned out, the front one filled. -->
                    <rect
                      x="3"
                      y="8"
                      width="9"
                      height="13"
                      rx="1.5"
                      fill="var(--color-accent-three)"
                    />
                    <rect
                      x="8"
                      y="5.5"
                      width="9"
                      height="13"
                      rx="1.5"
                      fill="var(--color-accent-three)"
                    />
                    <rect x="13" y="3" width="9" height="13" rx="1.5" fill="currentColor" />
                  </svg>
                  <span v-else class="text-[15px] lg:text-[20px]">{{ card.face }}</span>
                </span>
              </span>
              <span
                v-if="card.badge"
                class="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-accent-three text-[10px] font-bold text-white ring-2 ring-surface-raised lg:size-[18px]"
                >{{ card.badge }}</span
              >
              <span
                v-if="card.mark === 'gone'"
                class="absolute top-[-6%] left-1/2 h-[112%] w-[3px] -translate-x-1/2 rotate-[30deg] rounded-full bg-status-busted"
              />
            </span>
          </span>
          <span
            class="w-9 shrink-0 text-right font-display text-[24px] leading-none font-extrabold tabular-nums lg:w-11 lg:text-[30px]"
            :class="scoreColor(row)"
            data-testid="how-score"
            >{{ rowScore(row) }}</span
          >
        </div>
      </div>

      <!-- End of the game: totals racing to 200. -->
      <div v-else :key="run" class="flex flex-col gap-1.5">
        <div
          v-for="(row, r) in frame.rows"
          :key="r"
          class="flex items-center gap-2 rounded-xl bg-surface-base/50 px-2 py-2 lg:px-2.5"
          :class="[ROW_RING[row.status], `seat-${row.seat}`]"
        >
          <span
            class="flex w-12 shrink-0 items-center gap-1 text-xs font-bold text-(--seat-fg) lg:w-14 lg:text-[13px]"
          >
            {{ row.name }}
            <svg
              v-if="row.status === 'winner'"
              viewBox="0 0 24 24"
              class="size-3.5 text-status-flip7"
              fill="currentColor"
              style="animation: fx-pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both"
            >
              <path d="M3 8l4.5 3.5L12 4l4.5 7.5L21 8l-2 11H5L3 8z" />
            </svg>
          </span>
          <span class="relative h-2.5 flex-1 rounded-full bg-surface-overlay">
            <span
              class="absolute inset-y-0 left-0 rounded-full bg-(--seat-fg) transition-[width] duration-700 ease-out motion-reduce:transition-none"
              :style="{ width: barWidth(row.total ?? 0) }"
            />
            <span
              class="absolute -inset-y-1.5 w-0.5 rounded-full bg-text-secondary"
              :style="{ left: barWidth(WIN_THRESHOLD) }"
            />
          </span>
          <span
            class="w-10 shrink-0 text-right font-display text-[24px] leading-none font-extrabold tabular-nums lg:text-[28px]"
            :class="scoreColor(row)"
            data-testid="how-score"
            >{{ row.total }}</span
          >
          <span class="w-7 shrink-0 text-xs font-semibold text-status-active-text tabular-nums">{{
            gain(r) > 0 ? `+${gain(r)}` : ''
          }}</span>
        </div>
        <p class="flex items-center gap-1.5 pl-1 text-[11px] text-text-tertiary">
          <span class="inline-block h-3 w-0.5 rounded-full bg-text-secondary" />
          200 points
        </p>
      </div>

      <div class="mt-2.5 flex min-h-[26px] items-center">
        <span
          v-if="frame.outcome"
          :key="`${run}-${frame.outcome.text}`"
          class="rounded-full px-3 py-1 text-[13px] font-semibold lg:text-sm"
          :class="TONES[frame.outcome.tone]"
          style="animation: fx-pop 0.35s cubic-bezier(0.2, 0.8, 0.3, 1.2) both"
          data-testid="how-to-play-outcome"
          >{{ frame.outcome.text }}</span
        >
      </div>
    </div>
  </article>
</template>

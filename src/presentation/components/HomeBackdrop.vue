<script setup lang="ts">
/**
 * Purely decorative backdrop for the home screen: soft color glows and
 * scattered geometric "confetti" (the hero card fan lives in HomeFan).
 * Theme-aware (uses the status/accent palette), lightweight (inline SVG,
 * no extra asset) and inert (pointer-events-none, aria-hidden).
 */

type ConfettiType = 'plus' | 'ring' | 'x' | 'sparkle' | 'dots'

interface Confetti {
  readonly type: ConfettiType
  /** Position in % of the container. */
  readonly top: number
  readonly left: number
  readonly size: number
  /** Tailwind text-color class (drives `currentColor`). */
  readonly color: string
  readonly rotate?: number
}

// The `*-text` variants are theme-aware: dark & saturated on the light
// theme (so the decor doesn't wash out), bright on the dark theme.
const LIME = 'text-status-flip7-text'
const PURPLE = 'text-accent-three-text'
const TEAL = 'text-accent-second-text'

// Kept to the edges (side columns, top and bottom bands) so they never sit
// on the title, the buttons or the card fan, on a phone as on a desktop.
const confetti: readonly Confetti[] = [
  // top band
  { type: 'plus', top: 5, left: 24, size: 16, color: LIME },
  { type: 'ring', top: 9, left: 38, size: 14, color: PURPLE },
  { type: 'x', top: 4, left: 56, size: 13, color: TEAL, rotate: 12 },
  { type: 'plus', top: 8, left: 70, size: 14, color: PURPLE },
  { type: 'sparkle', top: 14, left: 86, size: 16, color: TEAL },
  // side columns
  { type: 'dots', top: 24, left: 3, size: 24, color: PURPLE },
  { type: 'sparkle', top: 46, left: 3, size: 15, color: LIME },
  { type: 'ring', top: 64, left: 3, size: 13, color: TEAL },
  { type: 'plus', top: 36, left: 97, size: 14, color: TEAL },
  { type: 'x', top: 54, left: 97, size: 14, color: LIME, rotate: 20 },
  { type: 'sparkle', top: 72, left: 97, size: 17, color: PURPLE },
  // bottom band
  { type: 'dots', top: 93, left: 12, size: 24, color: LIME },
  { type: 'plus', top: 95, left: 30, size: 15, color: TEAL },
  { type: 'ring', top: 92, left: 46, size: 13, color: LIME },
  { type: 'x', top: 96, left: 58, size: 13, color: PURPLE, rotate: 15 },
  { type: 'sparkle', top: 93, left: 70, size: 15, color: TEAL },
  { type: 'dots', top: 95, left: 86, size: 24, color: LIME },
]

// 3x3 dot grid coordinates (viewBox 0 0 24 24).
const dotGrid = [4, 12, 20].flatMap((y) => [4, 12, 20].map((x) => ({ x, y })))

/** A subtle, type-appropriate ambient animation for each confetti. */
function animClass(type: ConfettiType): string {
  switch (type) {
    case 'plus':
      return 'anim-spin'
    case 'x':
      return 'anim-spin-rev'
    case 'ring':
      return 'anim-pulse'
    case 'dots':
      return 'anim-float'
    case 'sparkle':
      return 'anim-twinkle'
    default:
      return ''
  }
}
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    <!-- Soft color glows for depth. -->
    <div class="absolute -top-24 -left-20 size-72 rounded-full bg-status-flip7/10 blur-3xl" />
    <div class="absolute -right-24 -bottom-24 size-80 rounded-full bg-accent-three/10 blur-3xl" />
    <div
      class="absolute top-1/3 left-2/3 size-56 -translate-x-1/2 rounded-full bg-status-active/10 blur-3xl"
    />

    <!-- Geometric confetti. -->
    <span
      v-for="(c, i) in confetti"
      :key="`c-${i}`"
      class="absolute opacity-70"
      :class="c.color"
      :style="{
        top: `${c.top}%`,
        left: `${c.left}%`,
        transform: `translate(-50%, -50%) rotate(${c.rotate ?? 0}deg)`,
      }"
    >
      <svg
        :width="c.size"
        :height="c.size"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        class="block"
        :class="animClass(c.type)"
        :style="{ animationDelay: `${(i % 6) * 0.45}s` }"
      >
        <template v-if="c.type === 'plus'">
          <path d="M12 4v16M4 12h16" />
        </template>
        <template v-else-if="c.type === 'ring'">
          <circle cx="12" cy="12" r="7" />
        </template>
        <template v-else-if="c.type === 'x'">
          <path d="M6 6l12 12M18 6L6 18" />
        </template>
        <template v-else-if="c.type === 'sparkle'">
          <path
            d="M12 1.5 L13.9 10.1 L22.5 12 L13.9 13.9 L12 22.5 L10.1 13.9 L1.5 12 L10.1 10.1 Z"
            fill="currentColor"
            stroke="none"
          />
        </template>
        <template v-else>
          <circle
            v-for="(d, j) in dotGrid"
            :key="j"
            :cx="d.x"
            :cy="d.y"
            r="1.6"
            fill="currentColor"
            stroke="none"
          />
        </template>
      </svg>
    </span>
  </div>
</template>

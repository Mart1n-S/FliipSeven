<script setup lang="ts">
import { computed } from 'vue'
import { encode } from 'uqr'

/**
 * A QR code of `text`, drawn as one SVG path: black squares on white,
 * whatever the theme (not every camera reads a light-on-dark code), inside
 * the 4-square margin that scanners expect.
 */
const props = defineProps<{
  text: string
  /** What a screen reader says instead of the drawing. */
  label: string
}>()

const QUIET_ZONE = 4

const qr = computed(() => {
  const { data, size } = encode(props.text, { border: QUIET_ZONE, ecc: 'M' })
  let path = ''
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x} ${y}h1v1h-1z`
    }),
  )
  return { path, size }
})
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`0 0 ${qr.size} ${qr.size}`"
    shape-rendering="crispEdges"
    role="img"
    :aria-label="label"
    data-testid="qr-code"
  >
    <rect :width="qr.size" :height="qr.size" fill="#ffffff" />
    <path :d="qr.path" fill="#000000" />
  </svg>
</template>

<script setup lang="ts">
/**
 * The picture of a way to play: one phone passed around, a robot, or
 * phones in a circle (each player on their own, online). Drawn with the
 * text color so it follows the theme.
 */
defineProps<{ mode: 'one-phone' | 'robots' | 'online' }>()
</script>

<template>
  <svg
    v-if="mode === 'one-phone'"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M10.5 5.25h3M11 18.5h2" />
  </svg>

  <svg
    v-else-if="mode === 'robots'"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3.75V7" />
    <circle cx="12" cy="2.75" r="1" fill="currentColor" stroke="none" />
    <rect x="4.75" y="7" width="14.5" height="11.5" rx="3" />
    <path d="M2.75 11v3.5M21.25 11v3.5M9.5 15.25h5" />
    <circle cx="9.25" cy="11.5" r="1.35" fill="currentColor" stroke="none" />
    <circle cx="14.75" cy="11.5" r="1.35" fill="currentColor" stroke="none" />
    <path d="M8.5 18.5v2.75M15.5 18.5v2.75" />
  </svg>

  <svg
    v-else
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 32 32"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <!-- Three phones around a circle, linked by its arcs. -->
    <path
      d="M20.58 7.39A9.75 9.75 0 0 1 25.74 16.34M21.17 24.27A9.75 9.75 0 0 1 10.83 24.27M6.26 16.34A9.75 9.75 0 0 1 11.42 7.39"
      stroke-dasharray="1.5 2.25"
    />
    <rect x="12.5" y="0.75" width="7" height="11" rx="1.75" />
    <rect x="12.5" y="0.75" width="7" height="11" rx="1.75" transform="rotate(120 16 16)" />
    <rect x="12.5" y="0.75" width="7" height="11" rx="1.75" transform="rotate(240 16 16)" />
  </svg>
</template>

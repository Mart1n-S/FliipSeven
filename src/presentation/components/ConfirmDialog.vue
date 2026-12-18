<script setup lang="ts">
import { useEventListener } from '@vueuse/core'

const props = withDefaults(
  defineProps<{
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    /** Style the confirm button as destructive (red) instead of primary (mint). */
    destructive?: boolean
  }>(),
  {
    confirmLabel: 'Confirmer',
    cancelLabel: 'Annuler',
    destructive: false,
  },
)

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

// ESC = cancel (standard expectation for confirmation dialogs).
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  }
})

// Avoid an eslint warning while still using the typed props in template.
void props
</script>

<template>
  <div
    class="fixed inset-0 z-40 flex items-end justify-center bg-[#0a0818]/70 p-4 backdrop-blur-sm sm:items-center"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
  >
    <div
      class="w-full max-w-sm rounded-3xl bg-surface-raised p-5 shadow-2xl ring-1 ring-surface-border"
    >
      <h2 class="text-lg font-semibold text-text-primary">{{ title }}</h2>
      <p class="mt-2 text-sm text-text-secondary">{{ message }}</p>
      <!-- Optional extra choice, such as a checkbox. -->
      <slot />

      <div class="mt-5 flex gap-2">
        <button
          type="button"
          class="h-12 flex-1 rounded-2xl bg-surface-base px-4 text-base font-semibold text-text-primary ring-1 ring-surface-border transition hover:ring-text-tertiary active:scale-[0.98]"
          @click="emit('cancel')"
        >
          {{ cancelLabel }}
        </button>
        <button
          type="button"
          class="h-12 flex-1 rounded-2xl px-4 text-base font-bold shadow-lg transition active:scale-[0.98]"
          :class="
            destructive
              ? 'bg-status-busted text-text-inverse shadow-status-busted/25 hover:brightness-105'
              : 'bg-status-active text-text-inverse shadow-status-active/30 hover:brightness-105'
          "
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

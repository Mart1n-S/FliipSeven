<script setup lang="ts">
import { ref } from 'vue'
import HowToScene from '@/presentation/components/HowToScene.vue'
import { HOW_TO_PLAY_SCENES } from '@/presentation/components/howToPlayScenes'

/**
 * "Comment jouer" on the home screen: the main situations of the game as
 * tiny example rounds, one under the other (two per line on a wide screen).
 * Each one plays on demand, and only one at a time.
 */
const current = ref<string | null>(null)
</script>

<template>
  <section
    class="w-full max-w-sm lg:max-w-5xl"
    aria-labelledby="how-to-play-title"
    data-testid="how-to-play"
  >
    <div class="text-center lg:text-left">
      <h2
        id="how-to-play-title"
        class="font-display text-[32px] leading-none font-black text-text-primary lg:text-[44px]"
      >
        Comment jouer
      </h2>
      <p class="mt-1.5 text-sm text-text-secondary lg:text-base">
        {{ HOW_TO_PLAY_SCENES.length }} exemples, du premier tirage au vainqueur. Appuyez sur « Lire
        » pour en voir un se dérouler.
      </p>
    </div>

    <ol class="mt-4 grid gap-3 lg:mt-6 lg:grid-cols-2 lg:gap-4">
      <li v-for="(scene, i) in HOW_TO_PLAY_SCENES" :key="scene.id">
        <HowToScene
          :scene="scene"
          :number="i + 1"
          :current="current === scene.id"
          @play="current = scene.id"
        />
      </li>
    </ol>
  </section>
</template>

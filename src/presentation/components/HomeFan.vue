<script setup lang="ts">
/**
 * Hero of the home screen: seven different numbers fanned out like a
 * winning hand, the golden 7 dealt last on top. Pure CSS (no card image to
 * download before the first paint), theme-aware through the seat palette,
 * inert for assistive tech and still under reduced motion (`.fx`).
 */
const VALUES = [4, 11, 2, 7, 9, 0, 12] as const
const GOLD = 3
const middle = (VALUES.length - 1) / 2

const cards = VALUES.map((value, i) => {
  const gold = i === GOLD
  return {
    value,
    gold,
    seat: `seat-${i}`,
    transform: gold ? 'translateY(-18px)' : `rotate(${(i - middle) * 11}deg)`,
    // The others land left to right, the 7 comes last.
    delay: `${(gold ? 0.75 : 0.1 + (i > GOLD ? i - 1 : i) * 0.09).toFixed(2)}s`,
  }
})
</script>

<template>
  <div
    class="fx relative h-[170px] w-[300px] shrink-0 lg:h-[250px] lg:w-[400px] xl:h-[300px] xl:w-[480px]"
    aria-hidden="true"
    data-testid="home-fan"
  >
    <div
      class="absolute inset-0"
      style="animation: home-float 5s ease-in-out 1.4s infinite alternate"
    >
      <div
        v-for="card in cards"
        :key="card.value"
        class="absolute bottom-6 left-1/2 -ml-[39px] h-[112px] w-[78px] origin-[50%_240%] lg:bottom-8 lg:-ml-[50px] lg:h-[144px] lg:w-[100px] xl:bottom-10 xl:-ml-[62px] xl:h-[178px] xl:w-[124px]"
        :class="card.gold ? 'z-10' : ''"
        :style="{
          transform: card.transform,
          animation: `fx-fan 0.55s cubic-bezier(.2,.8,.3,1.2) ${card.delay} both`,
        }"
      >
        <div
          class="relative size-full overflow-hidden rounded-2xl shadow-lg ring-1 xl:rounded-3xl"
          :class="[
            'bg-surface-raised ring-surface-border',
            card.gold ? 'shadow-status-flip7/40' : card.seat,
          ]"
        >
          <!-- Same frame for every card; the 7 is filled with gold. -->
          <span
            class="absolute inset-[5px] rounded-xl xl:inset-2 xl:rounded-2xl"
            :class="card.gold ? 'bg-status-flip7' : 'bg-(--seat-bg)'"
          />
          <span
            class="absolute top-2 left-2.5 font-display text-sm leading-none font-black lg:text-base xl:top-3 xl:left-3.5 xl:text-xl"
            :class="card.gold ? 'text-[#3d2a00]' : 'text-(--seat-fg)'"
            >{{ card.value }}</span
          >
          <span
            class="absolute inset-0 flex items-center justify-center font-display text-[54px] leading-none font-black lg:text-[72px] xl:text-[92px]"
            :class="card.gold ? 'text-[#3d2a00]' : 'text-(--seat-fg)'"
            >{{ card.value }}</span
          >
          <span
            class="absolute right-2.5 bottom-2 rotate-180 font-display text-sm leading-none font-black lg:text-base xl:right-3.5 xl:bottom-3 xl:text-xl"
            :class="card.gold ? 'text-[#3d2a00]' : 'text-(--seat-fg)'"
            >{{ card.value }}</span
          >
        </div>
      </div>
    </div>
  </div>
</template>

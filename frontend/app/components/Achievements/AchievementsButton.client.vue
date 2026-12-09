<script setup lang="ts">
import { onMounted } from 'vue'
import { useAchievements } from '~/composables/useAchievements'

const { unlockedCount, totalCount, ensureLoaded, openModal } = useAchievements()

onMounted(() => {
  void ensureLoaded()
})
</script>

<template>
  <button
    type="button"
    data-gp-item
    class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#161d3d] px-2.5 py-1.5 font-mono text-[11px] font-black tracking-wider text-[#ffd60a] uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:border-[#ffd60a] hover:bg-[#1e2752]"
    title="Campus Achievements & Gerät-Sync"
    @click="openModal"
  >
    <UIcon
      name="i-lucide-award"
      class="size-3.5 text-[#ffd60a]"
    />
    <span class="hidden sm:inline">Achievements</span>
    <span class="border border-[#04060f] bg-[#ffd60a] px-1.5 py-0.2 text-[10px] font-black text-[#090b1a]">
      {{ unlockedCount }}/{{ totalCount }}
    </span>
  </button>
</template>

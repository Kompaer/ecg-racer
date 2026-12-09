<script setup lang="ts">
import { useAchievements } from '~/composables/useAchievements'
import { DIFFICULTY_META } from '~/types/achievements'
import AchievementBadgeIcon from './AchievementBadgeIcon.client.vue'

const { toastQueue, dismissToast, openModal } = useAchievements()
</script>

<template>
  <div
    v-if="toastQueue.length > 0"
    class="pointer-events-none fixed inset-x-0 top-4 z-[120] flex flex-col items-center gap-2.5 px-4"
  >
    <TransitionGroup
      name="ach-toast"
      tag="div"
      class="flex w-full max-w-md flex-col items-center gap-2.5"
    >
      <div
        v-for="item in toastQueue"
        :key="item.uid"
        class="pointer-events-auto flex w-full cursor-pointer items-center gap-3 border-2 bg-[#0b0f24]/96 p-3 shadow-[6px_6px_0_#04060f] backdrop-blur-md transition hover:-translate-y-0.5"
        :style="{ borderColor: item.achievement.color }"
        @click="dismissToast(item.uid); openModal()"
      >
        <AchievementBadgeIcon
          :achievement="item.achievement"
          unlocked
          size="md"
        />

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="px-1.5 py-0.5 font-mono text-[9px] font-black tracking-widest uppercase"
              :style="{
                backgroundColor: item.achievement.color,
                color: '#090b1a'
              }"
            >
              ACHIEVEMENT FREIGESCHALTET!
            </span>
            <span
              class="border px-1.5 py-0.5 font-mono text-[9px] font-black tracking-wider uppercase"
              :style="{
                backgroundColor: DIFFICULTY_META[item.achievement.difficulty].bg,
                color: DIFFICULTY_META[item.achievement.difficulty].text,
                borderColor: DIFFICULTY_META[item.achievement.difficulty].border
              }"
            >
              {{ DIFFICULTY_META[item.achievement.difficulty].label }}
            </span>
            <span class="font-mono text-[10px] font-black text-[#ffd60a]">
              +{{ item.achievement.points }} CR
            </span>
          </div>

          <p class="mt-1 truncate font-display text-lg leading-tight font-black tracking-wide text-white uppercase italic">
            {{ item.achievement.title }}
          </p>
          <p class="line-clamp-2 text-xs text-slate-300">
            {{ item.achievement.description }}
          </p>
        </div>

        <button
          type="button"
          class="shrink-0 p-1 text-slate-400 hover:text-white"
          title="Schließen"
          @click.stop="dismissToast(item.uid)"
        >
          <UIcon
            name="i-lucide-x"
            class="size-4"
          />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.ach-toast-enter-active,
.ach-toast-leave-active {
  transition: all 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}
.ach-toast-enter-from {
  opacity: 0;
  transform: translateY(-24px) scale(0.92);
}
.ach-toast-leave-to {
  opacity: 0;
  transform: translateY(-14px) scale(0.95);
}
</style>

<script setup lang="ts">
import { getAvatarFace } from '~/types/avatar'
import type { RaceFeedEvent } from '~/types/items'

/**
 * Lower-center live event feed & overtake trash-talk ticker.
 * Visible to both active racers and couch spectators in Local Splitscreen & Online races.
 */
defineProps<{
  events: RaceFeedEvent[]
}>()

function accentClasses(accent: RaceFeedEvent['accent']): { border: string, badge: string } {
  switch (accent) {
    case 'yellow':
      return { border: 'border-[#ffd60a]', badge: 'bg-[#ffd60a] text-[#090b1a]' }
    case 'cyan':
      return { border: 'border-[#00e5ff]', badge: 'bg-[#00e5ff] text-[#090b1a]' }
    case 'magenta':
      return { border: 'border-[#ff2e63]', badge: 'bg-[#ff2e63] text-white' }
    case 'green':
      return { border: 'border-[#4ade80]', badge: 'bg-[#4ade80] text-[#090b1a]' }
    case 'violet':
      return { border: 'border-[#a855f7]', badge: 'bg-[#a855f7] text-white' }
  }
}
</script>

<template>
  <div class="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-full max-w-xl -translate-x-1/2 flex-col items-center gap-1.5 px-3">
    <TransitionGroup
      name="feed-pop"
      tag="div"
      class="flex w-full flex-col items-center gap-1.5"
    >
      <div
        v-for="ev in events"
        :key="ev.id"
        class="flex max-w-full items-center gap-2 border-2 bg-[#0b0e1f]/95 px-3 py-1.5 shadow-[4px_4px_0_#04060f]"
        :class="accentClasses(ev.accent).border"
      >
        <img
          v-if="ev.faceId"
          :src="getAvatarFace(ev.faceId).texture"
          :alt="ev.badge"
          class="size-6 shrink-0 border border-[#04060f] object-cover"
        >
        <span
          class="inline-flex shrink-0 items-center gap-1 border border-[#04060f] px-1.5 py-0.5 font-mono text-[9px] font-black tracking-wider uppercase"
          :class="accentClasses(ev.accent).badge"
        >
          <UIcon
            :name="ev.icon"
            class="size-3"
          />
          <span>{{ ev.badge }}</span>
        </span>
        <span class="truncate text-xs font-extrabold text-white sm:text-sm">
          {{ ev.text }}
        </span>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.feed-pop-enter-active,
.feed-pop-leave-active {
  transition: all 0.24s cubic-bezier(0.22, 1.28, 0.36, 1);
}

.feed-pop-enter-from {
  opacity: 0;
  transform: translateY(16px) scale(0.92);
}

.feed-pop-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.94);
}
</style>

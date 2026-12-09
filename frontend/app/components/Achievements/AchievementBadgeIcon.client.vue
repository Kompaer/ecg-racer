<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { AchievementDefinition } from '~/types/achievements'

const props = withDefaults(
  defineProps<{
    achievement: AchievementDefinition
    unlocked?: boolean
    size?: 'sm' | 'md' | 'lg'
  }>(),
  {
    unlocked: true,
    size: 'md'
  }
)

const imageFailed = ref(false)

watch(
  () => props.achievement.image,
  () => {
    imageFailed.value = false
  }
)

const showImage = computed(() => {
  return Boolean(props.achievement.image && props.achievement.image.trim().length > 0 && !imageFailed.value)
})

const boxClass = computed(() => {
  if (props.size === 'sm') return 'size-10'
  if (props.size === 'lg') return 'size-14'
  return 'size-12'
})

const iconClass = computed(() => {
  if (props.size === 'sm') return 'size-5'
  if (props.size === 'lg') return 'size-7'
  return 'size-6'
})
</script>

<template>
  <div
    class="relative flex shrink-0 items-center justify-center overflow-hidden border-2 transition-all"
    :class="[
      boxClass,
      unlocked ? 'shadow-[3px_3px_0_#04060f]' : 'opacity-60 grayscale'
    ]"
    :style="{
      borderColor: unlocked ? achievement.color : '#2b3663',
      backgroundColor: unlocked ? `${achievement.color}22` : '#111632'
    }"
  >
    <!-- Custom .png / image path if configured in achievements.json -->
    <img
      v-if="showImage && !(achievement.secret && !unlocked)"
      :src="achievement.image"
      :alt="achievement.title"
      class="h-full w-full object-contain p-1"
      @error="imageFailed = true"
    >
    <!-- Secret locked mystery icon -->
    <UIcon
      v-else-if="achievement.secret && !unlocked"
      name="i-lucide-help-circle"
      class="text-slate-400"
      :class="iconClass"
    />
    <!-- Lucide Icon fallback -->
    <UIcon
      v-else
      :name="achievement.icon || 'i-lucide-trophy'"
      :class="iconClass"
      :style="{ color: unlocked ? achievement.color : '#64748b' }"
    />
  </div>
</template>

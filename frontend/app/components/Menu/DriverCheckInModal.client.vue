<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { AVATAR_FACES, getAvatarFace } from '~/types/avatar'

const props = defineProps<{
  open: boolean
  modelValue: string
  faceId: string
  nameNudge: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'select-face': [faceId: string, ev: MouseEvent]
  'roll-name': [ev: MouseEvent]
  'confirm': []
}>()

const inputRef = ref<HTMLInputElement | null>(null)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      void nextTick(() => inputRef.value?.focus())
    }
  },
  { immediate: true }
)

watch(
  () => props.nameNudge,
  (nudged) => {
    if (nudged && props.open) {
      inputRef.value?.focus()
    }
  }
)
</script>

<template>
  <Transition name="fade">
    <div
      v-if="open"
      class="fixed inset-0 z-[70] flex items-center justify-center bg-[#060816]/86 p-4"
    >
      <form
        class="party-card-yellow relative w-full max-w-lg overflow-hidden"
        @submit.prevent="emit('confirm')"
      >
        <div class="party-rainbow-bar h-2 w-full" />

        <div class="p-6 sm:p-7">
          <div class="flex items-start justify-between gap-3">
            <div>
              <span
                class="inline-block -skew-x-10 bg-[#ff2e63] px-2.5 py-0.5 font-mono text-[10px] font-extrabold tracking-[0.22em] text-white uppercase shadow-[3px_3px_0_#04060f]"
              >
                <span class="inline-block skew-x-10">DRIVER CHECK-IN</span>
              </span>
              <h2
                class="font-display mt-2 text-4xl leading-none font-black tracking-wide text-white uppercase italic sm:text-5xl"
              >
                WHO'S <span class="text-[#ffd60a]">DRIVING?</span>
              </h2>
              <p class="mt-1 text-xs font-semibold text-slate-300">
                Pick your racer face and drop your callsign for the grid.
              </p>
            </div>
            <div
              class="size-16 shrink-0 -rotate-3 overflow-hidden border-3 border-[#ffd60a] bg-[#0b0e1f] shadow-[4px_4px_0_#ff2e63]"
            >
              <img
                :src="getAvatarFace(faceId).thumbnail || getAvatarFace(faceId).texture"
                :alt="getAvatarFace(faceId).name"
                class="size-full object-cover"
              >
            </div>
          </div>

          <!-- Big Playful Face Picker Row -->
          <div class="mt-5">
            <div
              class="mb-2 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
            >
              <span>1. Pick Your Face</span>
              <span class="text-[#ffd60a]">{{ getAvatarFace(faceId).name }}</span>
            </div>
            <div class="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              <button
                v-for="face in AVATAR_FACES"
                :key="`checkin-face-${face.id}`"
                type="button"
                :aria-label="face.name"
                class="roster-tile aspect-square cursor-pointer overflow-hidden border-2 bg-[#0c1024] p-0.5"
                :class="
                  faceId === face.id
                    ? 'roster-tile-active border-[#ffd60a]'
                    : 'border-[#2b3663] opacity-85 hover:border-white hover:opacity-100'
                "
                @click="emit('select-face', face.id, $event)"
              >
                <img
                  :src="face.thumbnail || face.texture"
                  :alt="face.name"
                  class="size-full object-cover"
                >
              </button>
            </div>
          </div>

          <!-- Driver Name Input + Random Dice -->
          <div
            class="mt-5"
            :class="{ 'name-nudge-shake': nameNudge }"
          >
            <label
              for="checkin-driver-name"
              class="mb-2 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
            >
              <span>2. Enter Your Name</span>
              <span
                v-if="nameNudge"
                class="text-[#ff2e63]"
              >
                Type a name or roll the dice!
              </span>
            </label>

            <div class="flex items-stretch gap-2">
              <input
                id="checkin-driver-name"
                ref="inputRef"
                :value="modelValue"
                type="text"
                maxlength="24"
                autocomplete="nickname"
                placeholder="e.g. Marius, Turbo-Lisa..."
                class="font-display min-w-0 flex-1 border-3 bg-[#090c1c] px-4 py-3 text-2xl font-black tracking-wide text-white uppercase placeholder-slate-500 shadow-[4px_4px_0_#04060f] transition focus:outline-none"
                :class="
                  nameNudge
                    ? 'border-[#ff2e63]'
                    : 'border-[#2b3663] focus:border-[#ffd60a]'
                "
                @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
              >
              <button
                type="button"
                title="Roll a funny random name"
                class="btn-party-chip flex shrink-0 cursor-pointer items-center gap-1.5 px-3.5 text-xs font-extrabold tracking-wider text-[#00e5ff] uppercase"
                @click="emit('roll-name', $event)"
              >
                <UIcon
                  name="i-lucide-dices"
                  class="size-5"
                />
                <span class="hidden sm:inline">Random</span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            class="btn-arcade-cta font-display mt-6 flex w-full cursor-pointer items-center justify-center gap-2.5 px-5 py-3.5 text-3xl font-black tracking-wider uppercase italic"
          >
            <UIcon
              name="i-lucide-flag"
              class="size-6"
            />
            <span>Hit The Grid!</span>
          </button>
        </div>
      </form>
    </div>
  </Transition>
</template>

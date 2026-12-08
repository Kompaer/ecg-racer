<script setup lang="ts">
import { ref } from 'vue'
import { TresCanvas } from '@tresjs/core'
import KartPreview from '~/components/Kart/KartPreview.client.vue'
import { addShowroomSwipeVelocity } from '~/composables/useTouchControls'
import { animatePulseFlash, animateSlam } from '~/utils/uiMotion'
import {
  AVATAR_FACES,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo
} from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type { CarData } from '~/types/car'

const props = defineProps<{
  playerName: string
  car: CarData
  avatar: AvatarSelection
  preset: 'play' | 'garage'
  showQuickDock: boolean
}>()

const emit = defineEmits<{
  'select-face': [faceId: string, ev: MouseEvent]
  'select-suit': [comboId: string, ev: MouseEvent]
  'taunt': [ev: MouseEvent]
  'shuffle': [ev: MouseEvent]
}>()

const driverPlateRef = ref<HTMLElement | null>(null)
const kartTitleRef = ref<HTMLElement | null>(null)
const stageFlashRef = ref<HTMLElement | null>(null)

let dragPointerId: number | null = null
let dragLastX = 0

function onPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement | null)?.closest('button, input, a')) return
  dragPointerId = e.pointerId
  dragLastX = e.clientX
}

function onPointerMove(e: PointerEvent) {
  if (e.pointerId !== dragPointerId) return
  const dx = e.clientX - dragLastX
  dragLastX = e.clientX
  addShowroomSwipeVelocity(dx * 0.012)
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== dragPointerId) return
  dragPointerId = null
}

const statPercent = (val: number, max: number) => Math.max(12, Math.min(100, Math.round((val / max) * 100)))

function triggerDriverSlam(angle = -6) {
  animateSlam(driverPlateRef.value, angle, 320)
}
function triggerKartSlam() {
  animateSlam(kartTitleRef.value, -4, 300)
}
function triggerFlash(dur = 420) {
  animatePulseFlash(stageFlashRef.value, dur)
}

defineExpose({ triggerDriverSlam, triggerKartSlam, triggerFlash })
</script>

<template>
  <section
    data-anim-item
    class="party-card relative flex min-h-[430px] flex-col overflow-hidden bg-[#0c1022] lg:col-span-7 lg:min-h-[600px]"
  >
    <!-- Ambient suit-colored halo glow -->
    <div
      class="stage-glow-pulse pointer-events-none absolute inset-0 z-10 transition-colors duration-500"
      :style="{
        background: `radial-gradient(circle at 50% 42%, ${getSuitCombo(avatar.suitComboId).suit1}30 0%, transparent 58%)`
      }"
    />

    <!-- Selection Impact Flash -->
    <div
      ref="stageFlashRef"
      class="pointer-events-none absolute inset-0 z-20 opacity-0"
      :style="{
        background: `radial-gradient(circle at 50% 46%, ${getSuitCombo(avatar.suitComboId).suit1}66 0%, transparent 68%)`
      }"
    />

    <!-- 3D Viewport (supports drag-to-spin) -->
    <div
      class="relative flex-1 touch-pan-y select-none"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <ClientOnly>
        <TresCanvas shadows>
          <Suspense>
            <KartPreview
              :car="car"
              :avatar="avatar"
              :accent-color="getSuitCombo(avatar.suitComboId).suit1"
              :secondary-color="getSuitCombo(avatar.suitComboId).suit2"
              :preset="preset"
            />
          </Suspense>
        </TresCanvas>
      </ClientOnly>

      <!-- Top-left Driver Splash Sticker -->
      <div
        ref="driverPlateRef"
        class="pointer-events-none absolute top-4 left-4 z-20 -skew-x-8 border-2 border-[#04060f] bg-[#131832] px-4 py-2 shadow-[5px_5px_0_#04060f] transition-colors duration-300"
        :style="{ borderLeftWidth: '8px', borderLeftColor: getSuitCombo(avatar.suitComboId).suit1 }"
      >
        <div class="skew-x-8 leading-none">
          <div class="font-display text-3xl font-black tracking-wide text-white uppercase italic">
            {{ playerName.trim() || 'YOUR NAME' }}
          </div>
          <div class="mt-1 flex items-center gap-2 font-mono text-[11px] font-extrabold tracking-widest uppercase">
            <span :style="{ color: getSuitCombo(avatar.suitComboId).suit1 }">
              {{ getAvatarFace(avatar.faceId).name }}
            </span>
            <span class="text-slate-500">//</span>
            <span class="text-[#00e5ff]">{{ car.meta.name }}</span>
          </div>
        </div>
      </div>

      <!-- Top-right Interactive Party Stage Buttons -->
      <div class="absolute top-4 right-4 z-20 flex items-center gap-2">
        <button
          type="button"
          data-gp-item
          title="Play character voice taunt & spin kart!"
          class="flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-1.5 font-display text-sm font-black tracking-wider text-white uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778] active:translate-y-0.5"
          @click="emit('taunt', $event)"
        >
          <UIcon
            name="i-lucide-megaphone"
            class="size-4"
          />
          <span>Taunt!</span>
        </button>
        <button
          type="button"
          data-gp-item
          title="Randomize character, suit & kart!"
          class="flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#00e5ff] px-3 py-1.5 font-display text-sm font-black tracking-wider text-[#090b1a] uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#4df0ff] active:translate-y-0.5"
          @click="emit('shuffle', $event)"
        >
          <UIcon
            name="i-lucide-shuffle"
            class="size-4"
          />
          <span class="hidden sm:inline">Shuffle</span>
        </button>
      </div>

      <!-- On-Stage Character & Suit Quick Dock -->
      <div
        v-if="showQuickDock"
        class="absolute bottom-24 left-4 z-20 flex flex-col gap-2.5"
      >
        <div class="flex items-center gap-2.5">
          <button
            v-for="face in AVATAR_FACES"
            :key="`dock-face-${face.id}`"
            type="button"
            data-gp-item
            :aria-label="face.name"
            class="roster-tile size-16 cursor-pointer overflow-hidden border-2 bg-[#131832] p-0.5"
            :class="
              avatar.faceId === face.id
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

        <div class="flex flex-wrap items-center gap-2 border-2 border-[#2b3663] bg-[#0e1228] px-2.5 py-2 shadow-[4px_4px_0_#04060f]">
          <button
            v-for="combo in SUIT_COLOR_COMBOS"
            :key="`dock-suit-${combo.id}`"
            type="button"
            data-gp-item
            :aria-label="combo.name"
            class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
            :class="avatar.suitComboId === combo.id ? 'suit-chip-active' : 'opacity-85 hover:opacity-100'"
            @click="emit('select-suit', combo.id, $event)"
          >
            <span
              class="block size-full"
              :style="{ background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)` }"
            />
          </button>
        </div>
      </div>

      <!-- Bottom Kart Name & Telemetry Bars -->
      <div class="pointer-events-none absolute inset-x-0 bottom-0 z-20 border-t-2 border-[#2b3663] bg-[#0c1024]/95 px-5 py-3.5">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div ref="kartTitleRef">
            <div class="font-mono text-[10px] font-extrabold tracking-widest text-[#ffd60a] uppercase">
              Active Ride
            </div>
            <h2 class="font-display text-4xl leading-none font-black tracking-wide text-white uppercase italic">
              {{ car.meta.name }}
            </h2>
          </div>

          <div class="grid w-full max-w-xs grid-cols-3 gap-3">
            <div>
              <div class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase">
                <span>SPD</span>
                <span class="font-mono-num text-[#ffd60a]">{{ car.meta.stats.maxSpeed }}</span>
              </div>
              <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                <div
                  class="h-full bg-[#ffd60a] transition-all duration-500 ease-out"
                  :style="{ width: `${statPercent(car.meta.stats.maxSpeed, 35)}%` }"
                />
              </div>
            </div>

            <div>
              <div class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase">
                <span>ACC</span>
                <span class="font-mono-num text-[#ff2e63]">{{ car.meta.stats.acceleration }}</span>
              </div>
              <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                <div
                  class="h-full bg-[#ff2e63] transition-all duration-500 ease-out"
                  :style="{ width: `${statPercent(car.meta.stats.acceleration, 45)}%` }"
                />
              </div>
            </div>

            <div>
              <div class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase">
                <span>GRP</span>
                <span class="font-mono-num text-[#00e5ff]">{{ car.meta.stats.turnSpeed }}</span>
              </div>
              <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                <div
                  class="h-full bg-[#00e5ff] transition-all duration-500 ease-out"
                  :style="{ width: `${statPercent(car.meta.stats.turnSpeed, 4.2)}%` }"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

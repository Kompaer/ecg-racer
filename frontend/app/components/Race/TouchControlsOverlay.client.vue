<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import {
  resetTouchControls,
  setTouchDrift,
  setTouchReverse,
  setTouchSteer,
  setTouchThrottle,
  setTouchUseItem,
  triggerMobileVibration,
  useTouchControls
} from '~/composables/useTouchControls'

const props = withDefaults(
  defineProps<{
    heldItem?: string | null
    driftTier?: 0 | 1 | 2 | 3
    boostActive?: boolean
  }>(),
  {
    heldItem: null,
    driftTier: 0,
    boostActive: false
  }
)

const { autoAccelerate, toggleAutoAccelerate } = useTouchControls()

const steerPadRef = ref<HTMLElement | null>(null)
const steerVisual = ref(0) // -1 (left on screen) .. +1 (right on screen)
const isGasDown = ref(false)
const isBrakeDown = ref(false)
const isDriftDown = ref(false)
const isItemDown = ref(false)

let steerPointerId: number | null = null
let gasPointerId: number | null = null
let brakePointerId: number | null = null
let driftPointerId: number | null = null
let itemPointerId: number | null = null

const updateSteerFromEvent = (e: PointerEvent) => {
  const pad = steerPadRef.value
  if (!pad) return
  const rect = pad.getBoundingClientRect()
  const half = Math.max(1, rect.width * 0.42)
  const rel = (e.clientX - (rect.left + rect.width * 0.5)) / half
  const clamped = Math.max(-1, Math.min(1, rel))

  steerVisual.value = clamped

  const abs = Math.abs(clamped)
  if (abs < 0.08) {
    setTouchSteer(0)
    return
  }
  const normalized = (abs - 0.08) / 0.92
  const curved = Math.sign(clamped) * Math.pow(normalized, 1.15)
  // Three.js yaw sign: +1 turns LEFT, -1 turns RIGHT
  setTouchSteer(-curved)
}

const onSteerDown = (e: PointerEvent) => {
  if (steerPointerId !== null) return
  steerPointerId = e.pointerId
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
  updateSteerFromEvent(e)
  triggerMobileVibration(10)
}

const onSteerMove = (e: PointerEvent) => {
  if (e.pointerId !== steerPointerId) return
  updateSteerFromEvent(e)
}

const onSteerUp = (e: PointerEvent) => {
  if (e.pointerId !== steerPointerId) return
  steerPointerId = null
  steerVisual.value = 0
  setTouchSteer(0)
}

const onGasDown = (e: PointerEvent) => {
  if (gasPointerId !== null) return
  gasPointerId = e.pointerId
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
  isGasDown.value = true
  setTouchThrottle(1)
  triggerMobileVibration(12)
}

const onGasUp = (e: PointerEvent) => {
  if (e.pointerId !== gasPointerId) return
  gasPointerId = null
  isGasDown.value = false
  setTouchThrottle(0)
}

const onBrakeDown = (e: PointerEvent) => {
  if (brakePointerId !== null) return
  brakePointerId = e.pointerId
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
  isBrakeDown.value = true
  setTouchReverse(1)
  triggerMobileVibration(12)
}

const onBrakeUp = (e: PointerEvent) => {
  if (e.pointerId !== brakePointerId) return
  brakePointerId = null
  isBrakeDown.value = false
  setTouchReverse(0)
}

const onDriftDown = (e: PointerEvent) => {
  if (driftPointerId !== null) return
  driftPointerId = e.pointerId
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
  isDriftDown.value = true
  setTouchDrift(true)
  triggerMobileVibration(16)
}

const onDriftUp = (e: PointerEvent) => {
  if (e.pointerId !== driftPointerId) return
  driftPointerId = null
  isDriftDown.value = false
  setTouchDrift(false)
}

const onItemDown = (e: PointerEvent) => {
  if (itemPointerId !== null) return
  itemPointerId = e.pointerId
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
  isItemDown.value = true
  setTouchUseItem(true)
  triggerMobileVibration(20)
}

const onItemUp = (e: PointerEvent) => {
  if (e.pointerId !== itemPointerId) return
  itemPointerId = null
  isItemDown.value = false
  setTouchUseItem(false)
}

const clearAllPointers = () => {
  steerPointerId = null
  gasPointerId = null
  brakePointerId = null
  driftPointerId = null
  itemPointerId = null
  steerVisual.value = 0
  isGasDown.value = false
  isBrakeDown.value = false
  isDriftDown.value = false
  isItemDown.value = false
  resetTouchControls()
}

onMounted(() => {
  window.addEventListener('blur', clearAllPointers)
})

onUnmounted(() => {
  window.removeEventListener('blur', clearAllPointers)
  clearAllPointers()
})

const driftRingStyle = computed(() => {
  if (!isDriftDown.value) return {}
  if (props.driftTier === 3) {
    return { borderColor: '#f43f5e', boxShadow: '0 0 24px rgba(244,63,94,0.65)' }
  }
  if (props.driftTier === 2) {
    return { borderColor: '#fb923c', boxShadow: '0 0 22px rgba(251,146,60,0.6)' }
  }
  if (props.driftTier === 1) {
    return { borderColor: '#38bdf8', boxShadow: '0 0 20px rgba(56,189,248,0.55)' }
  }
  return { borderColor: '#7dd3fc', boxShadow: '0 0 14px rgba(56,189,248,0.35)' }
})
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-between gap-3 px-4 pb-4 select-none"
    style="padding-bottom: max(1rem, env(safe-area-inset-bottom)); padding-left: max(1rem, env(safe-area-inset-left)); padding-right: max(1rem, env(safe-area-inset-right));"
    @contextmenu.prevent
  >
    <!-- LEFT: Dual-mode Analog Thumb Steering Slider / Tap Pad -->
    <div class="pointer-events-auto flex flex-col items-start gap-2">
      <div
        ref="steerPadRef"
        class="relative flex h-24 w-44 touch-none items-center justify-between overflow-hidden rounded-2xl border-2 bg-[#0e1015]/70 px-3 backdrop-blur-md transition-colors sm:h-28 sm:w-52"
        :class="steerVisual !== 0 ? 'border-[#f5b700]/80' : 'border-white/20'"
        @pointerdown.prevent="onSteerDown"
        @pointermove.prevent="onSteerMove"
        @pointerup="onSteerUp"
        @pointercancel="onSteerUp"
        @lostpointercapture="onSteerUp"
      >
        <!-- Track Center Notch -->
        <div class="pointer-events-none absolute top-3 bottom-3 left-1/2 w-0.5 -translate-x-1/2 bg-white/15" />

        <!-- Left / Right Directional Chevrons -->
        <UIcon
          name="i-lucide-chevron-left"
          class="pointer-events-none size-8 transition-colors"
          :class="steerVisual < -0.15 ? 'text-[#f5b700]' : 'text-white/40'"
        />
        <UIcon
          name="i-lucide-chevron-right"
          class="pointer-events-none size-8 transition-colors"
          :class="steerVisual > 0.15 ? 'text-[#f5b700]' : 'text-white/40'"
        />

        <!-- Floating Analog Steering Thumb Puck -->
        <div
          class="pointer-events-none absolute top-1/2 left-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 transition-colors"
          :class="steerVisual !== 0
            ? 'border-[#f5b700] bg-[#f5b700]/30 shadow-[0_0_20px_rgba(245,183,0,0.45)]'
            : 'border-white/35 bg-white/12'"
          :style="{
            transform: `translate(calc(-50% + ${Math.round(steerVisual * 54)}px), -50%)`
          }"
        >
          <div class="size-3 rounded-full bg-white/80" />
        </div>
      </div>
    </div>

    <!-- RIGHT: Arcade Action Buttons (Item, Drift, Brake, Gas + Auto-Gas toggle) -->
    <div class="pointer-events-auto flex flex-col items-end gap-2.5">
      <!-- Top Row: Auto-Gas Pill, Item Boost, Drift/Hop -->
      <div class="flex items-center gap-2.5">
        <!-- Auto-Gas Toggle -->
        <button
          type="button"
          class="font-display touch-none rounded-lg border px-2.5 py-1.5 text-xs font-extrabold tracking-wider uppercase backdrop-blur-md transition active:scale-95"
          :class="autoAccelerate
            ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
            : 'border-white/20 bg-[#0e1015]/70 text-stone-300'"
          @pointerdown.prevent="toggleAutoAccelerate"
        >
          Auto {{ autoAccelerate ? 'On' : 'Off' }}
        </button>

        <!-- Use Held Item / Mushroom Boost -->
        <button
          type="button"
          class="font-display flex h-14 min-w-16 touch-none flex-col items-center justify-center rounded-xl border-2 px-3 backdrop-blur-md transition-transform active:scale-92"
          :class="props.heldItem
            ? 'animate-pulse border-[#f5b700] bg-[#f5b700]/30 text-[#fde047] shadow-[0_0_24px_rgba(245,183,0,0.55)]'
            : 'border-white/15 bg-[#0e1015]/60 text-stone-500'"
          @pointerdown.prevent="onItemDown"
          @pointerup="onItemUp"
          @pointercancel="onItemUp"
          @lostpointercapture="onItemUp"
        >
          <UIcon
            name="i-lucide-zap"
            class="size-5"
          />
          <span class="text-[10px] leading-none font-black tracking-wider uppercase">
            {{ props.heldItem ? 'BOOST' : 'ITEM' }}
          </span>
        </button>

        <!-- Drift / Hop Button -->
        <button
          type="button"
          class="font-display flex h-14 w-20 touch-none flex-col items-center justify-center rounded-xl border-2 backdrop-blur-md transition-transform active:scale-95"
          :class="isDriftDown
            ? 'scale-95 bg-sky-500/30 text-white'
            : 'border-sky-400/50 bg-[#0e1015]/75 text-sky-300'"
          :style="driftRingStyle"
          @pointerdown.prevent="onDriftDown"
          @pointerup="onDriftUp"
          @pointercancel="onDriftUp"
          @lostpointercapture="onDriftUp"
        >
          <span class="text-base leading-none font-black tracking-wider uppercase italic">DRIFT</span>
          <span class="mt-0.5 text-[9px] font-bold tracking-widest opacity-75 uppercase">HOP</span>
        </button>
      </div>

      <!-- Bottom Row: Brake / Reverse + Big Gas Pedal -->
      <div class="flex items-end gap-2.5">
        <button
          type="button"
          class="font-display flex h-16 w-18 touch-none flex-col items-center justify-center rounded-xl border-2 backdrop-blur-md transition-transform"
          :class="isBrakeDown
            ? 'scale-94 border-red-400 bg-red-500/35 text-white shadow-[0_0_18px_rgba(239,68,68,0.45)]'
            : 'border-red-500/40 bg-[#0e1015]/75 text-red-300'"
          @pointerdown.prevent="onBrakeDown"
          @pointerup="onBrakeUp"
          @pointercancel="onBrakeUp"
          @lostpointercapture="onBrakeUp"
        >
          <span class="text-sm leading-none font-black tracking-wider uppercase italic">BRAKE</span>
          <span class="mt-0.5 text-[9px] font-bold opacity-75 uppercase">REV</span>
        </button>

        <button
          type="button"
          class="font-display flex h-20 w-24 touch-none flex-col items-center justify-center rounded-2xl border-2 backdrop-blur-md transition-transform"
          :class="isGasDown || autoAccelerate
            ? 'scale-95 border-[#f5b700] bg-[#f5b700]/35 text-white shadow-[0_0_24px_rgba(245,183,0,0.5)]'
            : 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'"
          @pointerdown.prevent="onGasDown"
          @pointerup="onGasUp"
          @pointercancel="onGasUp"
          @lostpointercapture="onGasUp"
        >
          <span class="text-2xl leading-none font-black tracking-wider uppercase italic">GAS</span>
          <span
            v-if="autoAccelerate && !isGasDown"
            class="mt-0.5 text-[9px] font-bold tracking-widest text-emerald-300 uppercase"
          >
            AUTO
          </span>
        </button>
      </div>
    </div>
  </div>
</template>

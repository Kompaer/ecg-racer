<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'

const props = withDefaults(
  defineProps<{
    speedRatio?: number
    boostActive?: boolean
    boostIntensity?: number
    impactFlash?: number
    driftDir?: -1 | 0 | 1
    driftTier?: 0 | 1 | 2 | 3
    driftCharge?: number
    touchActive?: boolean
  }>(),
  {
    speedRatio: 0,
    boostActive: false,
    boostIntensity: 0,
    impactFlash: 0,
    driftDir: 0,
    driftTier: 0,
    driftCharge: 0,
    touchActive: false
  }
)

const canvasRef = ref<HTMLCanvasElement | null>(null)

interface SpeedLine {
  angle: number
  phase: number
  speed: number
  width: number
  innerScale: number
  isAccent: boolean
}

const LINE_COUNT = 64
const lines: SpeedLine[] = Array.from({ length: LINE_COUNT }, (_, i) => ({
  angle: (i / LINE_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.09,
  phase: Math.random(),
  speed: 1.5 + Math.random() * 2.2,
  width: 1.2 + Math.random() * 2.4,
  innerScale: 0.58 + Math.random() * 0.22,
  isAccent: i % 3 === 0
}))

let rafId: number | null = null
let smoothedIntensity = 0
let lastTime = 0
let width = 0
let height = 0

const resizeCanvas = () => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  width = window.innerWidth
  height = window.innerHeight
  canvas.width = Math.floor(width * dpr)
  canvas.height = Math.floor(height * dpr)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
}

const renderLoop = (now: number) => {
  rafId = window.requestAnimationFrame(renderLoop)
  const dt = lastTime > 0 ? Math.min((now - lastTime) / 1000, 0.05) : 1 / 60
  lastTime = now

  const speedFactor = Math.max(0, Math.min(1, (props.speedRatio - 0.72) / 0.45))
  const boostFactor = props.boostActive
    ? Math.max(0.85, props.boostIntensity)
    : props.boostIntensity * 0.85
  const targetIntensity = Math.min(1, Math.max(speedFactor * 0.52, boostFactor))

  const lerpRate = targetIntensity > smoothedIntensity ? 12 : 6
  smoothedIntensity += (targetIntensity - smoothedIntensity) * (1 - Math.exp(-lerpRate * dt))

  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, width, height)
  if (smoothedIntensity < 0.02 || width < 10 || height < 10) return

  const cx = width * 0.5
  const cy = height * 0.5
  const maxR = Math.hypot(cx, cy) * 1.05
  const activeCount = Math.floor(LINE_COUNT * (0.35 + 0.65 * smoothedIntensity))
  const isBoosting = props.boostActive || props.boostIntensity > 0.35

  ctx.lineCap = 'round'

  for (let i = 0; i < activeCount; i++) {
    const line = lines[i]!
    line.phase = (line.phase + dt * line.speed * (0.8 + smoothedIntensity * 1.8)) % 1

    const jitter = Math.sin(now * 0.015 + i * 1.7) * 0.012
    const a = line.angle + jitter
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)

    // Keep center of viewport completely clear; animate streaks racing outward to the edges
    const innerR = maxR * (line.innerScale - smoothedIntensity * 0.14 + line.phase * 0.14)
    const outerR = Math.min(maxR, innerR + maxR * (0.14 + smoothedIntensity * 0.24))

    const alpha = Math.sin(line.phase * Math.PI) * smoothedIntensity * (isBoosting ? 0.62 : 0.34)
    if (alpha < 0.02) continue

    ctx.beginPath()
    ctx.moveTo(cx + cosA * innerR, cy + sinA * innerR)
    ctx.lineTo(cx + cosA * outerR, cy + sinA * outerR)
    ctx.lineWidth = line.width * (0.75 + smoothedIntensity * 0.75)

    if (line.isAccent && isBoosting) {
      ctx.strokeStyle = `rgba(245, 183, 0, ${alpha.toFixed(3)})`
    } else {
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`
    }
    ctx.stroke()
  }
}

onMounted(() => {
  resizeCanvas()
  window.addEventListener('resize', resizeCanvas)
  rafId = window.requestAnimationFrame(renderLoop)
})

onUnmounted(() => {
  window.removeEventListener('resize', resizeCanvas)
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
})

const driftTierLabel = computed(() => {
  if (props.driftTier === 3) return 'ULTRA TURBO'
  if (props.driftTier === 2) return 'SUPER TURBO'
  if (props.driftTier === 1) return 'MINI-TURBO'
  return 'DRIFTING'
})

const driftTierColor = computed(() => {
  if (props.driftTier === 3) return '#f43f5e'
  if (props.driftTier === 2) return '#fb923c'
  if (props.driftTier === 1) return '#38bdf8'
  return '#a8a29e'
})

const boostVignetteOpacity = computed(() => {
  const level = props.boostActive ? Math.max(0.75, props.boostIntensity) : props.boostIntensity
  return Math.min(0.65, level * 0.55)
})

const impactVignetteOpacity = computed(() => {
  return Math.min(0.75, props.impactFlash * 0.7)
})
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-30 overflow-hidden">
    <!-- Radial Anime/Arcade Speedlines Canvas -->
    <canvas
      ref="canvasRef"
      class="h-full w-full"
    />

    <!-- Warm Turbo Boost Edge Vignette -->
    <div
      class="absolute inset-0 transition-opacity duration-150"
      :style="{
        opacity: boostVignetteOpacity,
        background: 'radial-gradient(ellipse at center, transparent 54%, rgba(245, 183, 0, 0.28) 88%, rgba(255, 123, 0, 0.45) 100%)'
      }"
    />

    <!-- Wall Collision Impact Edge Flash -->
    <div
      class="absolute inset-0"
      :style="{
        opacity: impactVignetteOpacity,
        background: 'radial-gradient(ellipse at center, transparent 52%, rgba(239, 68, 68, 0.35) 85%, rgba(255, 255, 255, 0.42) 100%)'
      }"
    />

    <!-- Drift Mini-Turbo Charge Indicator (lifts above touch controls on mobile) -->
    <div
      v-if="driftDir !== 0"
      class="absolute left-1/2 -translate-x-1/2"
      :class="touchActive ? 'bottom-44 sm:bottom-36' : 'bottom-7'"
    >
      <div class="flex flex-col items-center gap-1 rounded border border-white/15 bg-[#0e1015]/85 px-4 py-2 backdrop-blur-sm">
        <div
          class="font-display text-sm leading-none font-black tracking-widest uppercase italic"
          :style="{ color: driftTierColor }"
        >
          {{ driftTierLabel }}
        </div>
        <div class="h-1.5 w-44 overflow-hidden rounded-xs bg-white/12">
          <div
            class="h-full transition-all duration-75"
            :style="{
              width: `${Math.min(100, Math.round(driftCharge * 100))}%`,
              backgroundColor: driftTierColor
            }"
          />
        </div>
      </div>
    </div>
  </div>
</template>

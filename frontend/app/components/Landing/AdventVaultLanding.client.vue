<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { TresCanvas } from '@tresjs/core'
import AdventCalendarScene from '~/components/Landing/AdventCalendarScene.client.vue'
import type { VaultPhase } from '~/components/Landing/AdventCalendarScene.client.vue'
import { useVaultAudio } from '~/composables/useVaultAudio'
import { useVaultAuth } from '~/composables/useVaultAuth'
import { triggerGamepadRumble, useGamepadMenuNav } from '~/composables/useGamepad'

const _props = withDefaults(
  defineProps<{
    pinLength?: number
  }>(),
  {
    pinLength: 6
  }
)

const emit = defineEmits<{
  unlocked: []
}>()

const { verifyPin } = useVaultAuth()
const {
  isMuted,
  toggleMute,
  unlockAudioContext,
  playIntroOverture,
  playKeyPress,
  playKeyClear,
  playAccessDenied,
  playUnlockCinematic
} = useVaultAudio()

const keypadContainerRef = ref<HTMLElement | null>(null)
const startContainerRef = ref<HTMLElement | null>(null)
const speedCanvasRef = ref<HTMLCanvasElement | null>(null)
const phase = ref<VaultPhase>('ready')
const dialPulse = ref(0)
const errorPulse = ref(0)

const enteredPin = ref('')
const isVerifying = ref(false)
const statusMode = ref<'locked' | 'checking' | 'error' | 'accepted'>('locked')
const displayMsg = ref('')
const keypadShake = ref(false)

// Cinematic overlay states
const letterboxActive = ref(false)
const doorBlastFlash = ref(0)
const introBeat = ref<'none' | 'chalet' | 'lock07'>('none')
const tunnelBeat = ref<'none' | 'bolts' | 'door07' | 'vollgas' | 'title'>('none')
const whiteoutOpacity = ref(0)

const timeouts: number[] = []
function schedule(fn: () => void, ms: number) {
  const id = window.setTimeout(fn, ms)
  timeouts.push(id)
}
function clearAllTimers() {
  for (const id of timeouts) window.clearTimeout(id)
  timeouts.length = 0
}

// 2D radial arcade speedlines loop during the hyperspace tunnel run
let speedRaf = 0
let tunnelStartMs = 0
let speedlinesActive = false

interface SpeedLine {
  angle: number
  dist: number
  speed: number
  width: number
  len: number
  color: string
}
const speedLines: SpeedLine[] = []

function initSpeedLines() {
  speedLines.length = 0
  const colors = ['#fff5cc', '#f5b700', '#ff9e22', '#38bdf8']
  for (let i = 0; i < 90; i++) {
    speedLines.push({
      angle: Math.random() * Math.PI * 2,
      dist: 0.12 + Math.random() * 0.9,
      speed: 1.4 + Math.random() * 2.4,
      width: 1.2 + Math.random() * 2.6,
      len: 0.14 + Math.random() * 0.34,
      color: colors[i % colors.length]!
    })
  }
}

function stopSpeedLines() {
  speedlinesActive = false
  if (speedRaf) {
    window.cancelAnimationFrame(speedRaf)
    speedRaf = 0
  }
  const canvas = speedCanvasRef.value
  if (canvas) {
    const ctx = canvas.getContext('2d')
    ctx?.clearRect(0, 0, canvas.width, canvas.height)
  }
}

function startSpeedLines() {
  stopSpeedLines()
  initSpeedLines()
  speedlinesActive = true
  tunnelStartMs = performance.now()
  let prev = tunnelStartMs

  const tick = (now: number) => {
    if (!speedlinesActive) return
    const dt = Math.min(0.05, (now - prev) / 1000)
    prev = now

    const canvas = speedCanvasRef.value
    if (canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.floor(window.innerWidth * dpr)
      const h = Math.floor(window.innerHeight * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }

      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, w, h)
        const elapsedSec = (now - tunnelStartMs) / 1000
        // Ramp intensity smoothly across the full 8.3s warp tunnel & 5s SUPER MASUCH KART finale
        const intensity = Math.min(1, Math.max(0, elapsedSec / 5.8))
        const cx = w * 0.5
        const cy = h * 0.5
        const maxR = Math.hypot(cx, cy)

        ctx.save()
        ctx.globalCompositeOperation = 'lighter'

        for (const l of speedLines) {
          l.dist += l.speed * (0.75 + intensity * 2.2) * dt
          if (l.dist > 1.35) {
            l.dist = 0.08 + Math.random() * 0.25
            l.angle = Math.random() * Math.PI * 2
          }
          const innerR = Math.max(maxR * 0.24, l.dist * maxR * 0.72)
          const outerR = innerR + l.len * maxR * (0.35 + intensity * 0.95)

          const x1 = cx + Math.cos(l.angle) * innerR
          const y1 = cy + Math.sin(l.angle) * innerR
          const x2 = cx + Math.cos(l.angle) * outerR
          const y2 = cy + Math.sin(l.angle) * outerR

          ctx.strokeStyle = l.color
          ctx.globalAlpha = Math.min(0.85, (0.18 + intensity * 0.68) * (1 - Math.abs(l.dist - 0.7) * 0.45))
          ctx.lineWidth = l.width * dpr * (0.7 + intensity * 0.65)
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
        ctx.restore()
      }
    }

    speedRaf = window.requestAnimationFrame(tick)
  }

  speedRaf = window.requestAnimationFrame(tick)
}

const effectivePinLength = computed(() => 6)

const digitSlots = computed(() => {
  const len = effectivePinLength.value
  return Array.from({ length: len }, (_, i) => ({
    index: i,
    char: enteredPin.value[i] ?? '',
    filled: i < enteredPin.value.length,
    active: i === enteredPin.value.length && statusMode.value === 'locked'
  }))
})

const showKeypad = computed(() => phase.value === 'pinEntry')

function startIntroSequence() {
  clearAllTimers()
  stopSpeedLines()
  phase.value = 'intro'
  enteredPin.value = ''
  statusMode.value = 'locked'
  displayMsg.value = ''
  introBeat.value = 'chalet'
  tunnelBeat.value = 'none'
  doorBlastFlash.value = 0
  whiteoutOpacity.value = 0
  letterboxActive.value = true

  playIntroOverture()

  // 1.18s: Premiere searchlights SNAP onto Türchen 7 -> banking hero dive!
  schedule(() => {
    introBeat.value = 'lock07'
    triggerGamepadRumble(115, 0.38, 0.24)
  }, 1180)

  // Clear intro title right before Door 7 begins shaking
  schedule(() => {
    introBeat.value = 'none'
  }, 2350)

  // 2.55s: Door 7 rattles frantically in anticipation
  schedule(() => {
    phase.value = 'doorOpening'
    triggerGamepadRumble(90, 0.3, 0.2)
  }, 2550)

  // 2.89s: BAM! Door 7 flings wide open with dust burst & warm impact flash!
  schedule(() => {
    doorBlastFlash.value = 0.42
    triggerGamepadRumble(220, 0.65, 0.5)
  }, 2890)
  schedule(() => {
    doorBlastFlash.value = 0
  }, 3070)

  // 4.35s: Letterbox bars retract, cast-iron safe keypad snaps in!
  schedule(() => {
    phase.value = 'pinEntry'
    letterboxActive.value = false
  }, 4350)
}

async function submitPin(pin: string) {
  if (isVerifying.value || phase.value !== 'pinEntry') return
  isVerifying.value = true
  statusMode.value = 'checking'
  displayMsg.value = 'PRÜFE...'

  const res = await verifyPin(pin)
  if (res.ok) {
    statusMode.value = 'accepted'
    displayMsg.value = 'OFFEN'
    isVerifying.value = false
    runUnlockCinematic()
    return
  }

  // Wrong PIN — tactile iron console slam & red nixie flash
  isVerifying.value = false
  statusMode.value = 'error'
  displayMsg.value = 'FALSCH'
  errorPulse.value += 1
  keypadShake.value = true
  playAccessDenied()
  triggerGamepadRumble(240, 0.68, 0.55)

  schedule(() => {
    keypadShake.value = false
  }, 440)

  schedule(() => {
    if (phase.value === 'pinEntry' && statusMode.value === 'error') {
      enteredPin.value = ''
      statusMode.value = 'locked'
      displayMsg.value = ''
    }
  }, 700)
}

function runUnlockCinematic() {
  clearAllTimers()
  phase.value = 'unlocking'
  letterboxActive.value = true
  tunnelBeat.value = 'none'
  playUnlockCinematic()

  // Beat 1: Wheel spin & 4 heavy steel bolts slamming open
  triggerGamepadRumble(180, 0.45, 0.25)
  schedule(() => triggerGamepadRumble(380, 0.42, 0.24), 260)
  schedule(() => {
    tunnelBeat.value = 'bolts'
    triggerGamepadRumble(100, 0.64, 0.58)
  }, 680)
  schedule(() => triggerGamepadRumble(100, 0.68, 0.62), 840)
  schedule(() => triggerGamepadRumble(100, 0.74, 0.68), 1000)
  schedule(() => triggerGamepadRumble(115, 0.8, 0.75), 1160)

  // Beat 2 (1.38s): Vault door blows open + impact flash + spark burst!
  schedule(() => {
    tunnelBeat.value = 'none'
    doorBlastFlash.value = 0.75
    triggerGamepadRumble(380, 0.95, 0.88)
  }, 1380)
  schedule(() => {
    doorBlastFlash.value = 0
  }, 1580)

  // Beat 3 (1.65s): Launch into the 132-unit 3D Hyperspace Racing Tunnel + radial speedlines!
  schedule(() => {
    startSpeedLines()
  }, 1650)

  // Launch boost-pad gate haptic punches synced to audio whooshes
  ;[2220, 2850, 3450, 4050].forEach((ms, idx) => {
    schedule(() => {
      triggerGamepadRumble(130 + idx * 14, 0.5 + idx * 0.07, 0.35 + idx * 0.07)
    }, ms)
  })

  // High-energy kinetic tunnel title beats
  schedule(() => {
    tunnelBeat.value = 'door07'
  }, 2480)

  schedule(() => {
    tunnelBeat.value = 'vollgas'
  }, 3560)

  // Beat 4 (4.72s -> 9.75s, ~5.0 FULL SECONDS!): MASSIVE "SUPER MASUCH KART" GRAND FINALE!
  schedule(() => {
    tunnelBeat.value = 'title'
    doorBlastFlash.value = 0.68
    triggerGamepadRumble(400, 1.0, 0.95)
  }, 4720)
  schedule(() => {
    doorBlastFlash.value = 0
  }, 4940)

  // Chorus overdrive haptic punches & mini flash hits during the 5s title hold
  ;[6400, 7720, 8850].forEach((ms, idx) => {
    schedule(() => {
      triggerGamepadRumble(180 + idx * 30, 0.72 + idx * 0.08, 0.58 + idx * 0.1)
    }, ms)
  })
  schedule(() => {
    doorBlastFlash.value = 0.28
  }, 7180)
  schedule(() => {
    doorBlastFlash.value = 0
  }, 7340)

  // Beat 5 (9.74s): Supernova golden-white warp exit into the game!
  schedule(() => {
    triggerGamepadRumble(400, 1.0, 1.0)
    whiteoutOpacity.value = 1
  }, 9740)

  schedule(() => {
    stopSpeedLines()
    phase.value = 'revealed'
    emit('unlocked')
  }, 10360)
}

function pressDigit(digit: number) {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  if (statusMode.value === 'error') {
    enteredPin.value = ''
    statusMode.value = 'locked'
    displayMsg.value = ''
  }
  if (enteredPin.value.length >= effectivePinLength.value) return

  enteredPin.value += String(digit)
  dialPulse.value += 1
  playKeyPress(digit)
  triggerGamepadRumble(36, 0.24, 0.12)

  if (enteredPin.value.length === effectivePinLength.value) {
    const pinToVerify = enteredPin.value
    schedule(() => {
      void submitPin(pinToVerify)
    }, 115)
  }
}

function pressBackspace() {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  if (enteredPin.value.length === 0) return
  enteredPin.value = enteredPin.value.slice(0, -1)
  statusMode.value = 'locked'
  displayMsg.value = ''
  playKeyClear()
  triggerGamepadRumble(26, 0.18, 0.08)
}

function pressClear() {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  enteredPin.value = ''
  statusMode.value = 'locked'
  displayMsg.value = ''
  playKeyClear()
  triggerGamepadRumble(32, 0.2, 0.1)
}

function handleStartExperience() {
  if (phase.value !== 'ready') return
  // Synchronously unlock Web Audio inside this real user gesture so the entire overture plays!
  unlockAudioContext()
  triggerGamepadRumble(60, 0.3, 0.18)
  startIntroSequence()
}

function handleKeyDown(e: KeyboardEvent) {
  if (phase.value === 'ready') {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleStartExperience()
    }
    return
  }
  if (phase.value !== 'pinEntry') return
  if (e.key >= '0' && e.key <= '9') {
    e.preventDefault()
    pressDigit(Number(e.key))
  } else if (e.key === 'Backspace') {
    e.preventDefault()
    pressBackspace()
  } else if (e.key === 'Escape' || e.key === 'Delete') {
    e.preventDefault()
    pressClear()
  } else if (e.key === 'Enter' && enteredPin.value.length === effectivePinLength.value) {
    e.preventDefault()
    void submitPin(enteredPin.value)
  }
}

function handlePointerUnlock() {
  unlockAudioContext()
}

useGamepadMenuNav({
  enabled: () => phase.value === 'ready',
  containerRef: startContainerRef,
  onStart: () => handleStartExperience()
})

useGamepadMenuNav({
  enabled: () => phase.value === 'pinEntry' && !isVerifying.value,
  containerRef: keypadContainerRef,
  onBack: () => pressBackspace()
})

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  clearAllTimers()
  stopSpeedLines()
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<template>
  <div
    class="relative h-dvh w-screen overflow-hidden bg-[#070b15] text-stone-100 select-none"
    @pointerdown="handlePointerUnlock"
  >
    <!-- Full-viewport 3D Advent Calendar, Armored Safe & 70-Unit Hyperspace Tunnel -->
    <div class="absolute inset-0">
      <TresCanvas
        shadows
        clear-color="#070b15"
        :dpr="[1, 2]"
      >
        <AdventCalendarScene
          :phase="phase"
          :dial-pulse="dialPulse"
          :error-pulse="errorPulse"
        />
      </TresCanvas>
    </div>

    <!-- 2D High-FPS Radial Arcade Speedlines Overlay (active during hyperspace tunnel run) -->
    <canvas
      ref="speedCanvasRef"
      class="pointer-events-none absolute inset-0 z-10 h-full w-full"
    />

    <!-- Subtle optical lens vignette -->
    <div
      class="pointer-events-none absolute inset-0 z-10"
      style="background: radial-gradient(circle at 46% 48%, transparent 38%, rgba(3, 5, 10, 0.72) 100%);"
    />

    <!-- Widescreen Cinema Letterbox Bars (frame the intro sweep & hyperspace tunnel run) -->
    <div
      class="pointer-events-none fixed inset-x-0 top-0 z-30 bg-[#040508] transition-[height] duration-500 ease-out"
      :style="{ height: letterboxActive ? '7.5vh' : '0px' }"
    />
    <div
      class="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-[#040508] transition-[height] duration-500 ease-out"
      :style="{ height: letterboxActive ? '7.5vh' : '0px' }"
    />

    <!-- Minimal Diegetic Corner Stamp & Utility Controls (zero glassmorphic pills) -->
    <header class="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between px-5 py-4 sm:px-7 sm:py-5">
      <Transition name="fade-fast">
        <div
          v-if="phase === 'pinEntry'"
          class="pointer-events-auto flex items-center gap-3.5"
        >
          <div class="border-r border-[#c89a3e]/50 pr-3.5 font-display text-3xl leading-none font-black tracking-tight text-[#e8bf63] italic">
            07
          </div>
          <div class="leading-tight">
            <div class="font-mono text-[10px] font-bold tracking-[0.26em] text-stone-400 uppercase">
              ECG Adventskalender
            </div>
            <div class="font-display text-lg font-extrabold tracking-[0.14em] text-stone-100 uppercase">
              Tresor-Verriegelung
            </div>
          </div>
        </div>
      </Transition>

      <div
        class="pointer-events-auto ml-auto flex items-center gap-1.5"
        @pointerdown.stop
      >
        <button
          v-if="phase === 'pinEntry'"
          type="button"
          class="utility-btn"
          title="Intro erneut abspielen"
          @click="startIntroSequence"
        >
          <UIcon
            name="i-lucide-rotate-ccw"
            class="h-4 w-4"
          />
        </button>

        <button
          type="button"
          class="utility-btn"
          :title="isMuted ? 'Ton einschalten' : 'Ton ausschalten'"
          @click="toggleMute"
        >
          <UIcon
            :name="isMuted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
            class="h-4 w-4"
          />
        </button>
      </div>
    </header>

    <!-- Start Screen Overlay over Live 3D Snowy Chalet (guarantees unlocked Web Audio on click/tap/Enter) -->
    <Transition name="start-exit">
      <div
        v-if="phase === 'ready'"
        ref="startContainerRef"
        class="absolute inset-0 z-20 flex flex-col items-center justify-end bg-gradient-to-t from-[#05070e]/92 via-[#05070e]/28 to-transparent px-6 pb-12 sm:pb-16"
      >
        <div class="flex flex-col items-center text-center">
          <p class="font-mono text-[11px] font-bold tracking-[0.42em] text-[#e8bf63] uppercase drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] sm:text-xs">
            ECG Adventskalender
          </p>
          <h1 class="mt-1 font-display -skew-x-8 text-5xl leading-none font-black tracking-wider text-white uppercase italic drop-shadow-[0_10px_28px_rgba(0,0,0,0.95)] sm:text-7xl">
            Türchen <span class="text-[#f5b700]">07</span>
          </h1>

          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="brass-start-btn mt-6 flex items-center gap-3 px-8 py-3.5 touch-manipulation sm:px-10 sm:py-4"
            @click="handleStartExperience"
          >
            <UIcon
              name="i-lucide-volume-2"
              class="h-5 w-5 text-[#2a1a05]"
            />
            <span class="font-display text-xl font-black tracking-[0.16em] text-[#1a1004] uppercase italic sm:text-2xl">
              Türchen 7 öffnen
            </span>
          </button>

          <p class="mt-3.5 font-mono text-[10px] font-bold tracking-[0.28em] text-stone-400 uppercase">
            Mit Sound • Klick oder Enter
          </p>
        </div>
      </div>
    </Transition>

    <!-- Physical Cast-Iron & Engraved Brass Safe Pin-Pad (bolted industrial hardware, zero AI glassmorphism) -->
    <Transition name="pad-engage">
      <div
        v-if="showKeypad"
        ref="keypadContainerRef"
        class="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-3 pb-4 sm:p-6 md:items-center md:justify-end md:pr-10 lg:pr-16"
      >
        <section
          class="iron-keypad pointer-events-auto relative w-full max-w-[318px] sm:max-w-[336px]"
          :class="{ 'iron-shake': keypadShake }"
        >
          <!-- 4 Slotted Brass Flathead Mounting Screws -->
          <span class="brass-screw top-2.5 left-2.5 rotate-25" />
          <span class="brass-screw top-2.5 right-2.5 -rotate-40" />
          <span class="brass-screw bottom-2.5 left-2.5 rotate-65" />
          <span class="brass-screw bottom-2.5 right-2.5 -rotate-15" />

          <!-- Riveted Brushed Brass Nameplate -->
          <div class="brass-plate mb-3.5 flex items-center justify-between px-3 py-1.5">
            <span class="font-display text-sm font-black tracking-[0.22em] text-[#1c1306] uppercase">
              TÜRCHEN 07
            </span>
            <span class="font-mono text-[10px] font-bold tracking-[0.18em] text-[#3a260a] uppercase">
              ZAHLENSCHLOSS
            </span>
          </div>

          <!-- Recessed Smoky-Glass Nixie / Amber LED Window -->
          <div class="nixie-window mb-4 px-3 py-2.5">
            <div class="mb-1.5 flex items-center justify-between font-mono text-[10px] font-bold tracking-[0.18em] uppercase">
              <span
                :class="{
                  'text-[#d89e36]': statusMode === 'locked' || statusMode === 'checking',
                  'text-[#ff4545]': statusMode === 'error',
                  'text-[#3ae078]': statusMode === 'accepted'
                }"
              >
                {{ displayMsg || 'CODE EINGEBEN' }}
              </span>
              <span class="text-stone-500">
                {{ enteredPin.length }}/{{ effectivePinLength }}
              </span>
            </div>

            <div class="flex items-center justify-center gap-1.5">
              <div
                v-for="slot in digitSlots"
                :key="slot.index"
                class="nixie-digit flex h-11 min-w-0 flex-1 items-center justify-center font-mono text-2xl font-bold sm:h-12"
                :class="{
                  'nixie-digit-error': statusMode === 'error',
                  'nixie-digit-ok': statusMode === 'accepted',
                  'nixie-digit-filled': statusMode === 'locked' && slot.filled,
                  'nixie-digit-cursor': statusMode === 'locked' && slot.active
                }"
              >
                <span v-if="slot.filled">*</span>
                <span
                  v-else-if="slot.active"
                  class="nixie-blink"
                >_</span>
                <span
                  v-else
                  class="opacity-20"
                >-</span>
              </div>
            </div>
          </div>

          <!-- Heavy Mechanical Cast-Steel Pushbuttons -->
          <div class="grid grid-cols-3 gap-2">
            <button
              v-for="n in [1, 2, 3, 4, 5, 6, 7, 8, 9]"
              :key="n"
              type="button"
              :disabled="isVerifying"
              class="steel-key touch-manipulation"
              @click="pressDigit(n)"
            >
              <span class="font-mono text-xl font-bold sm:text-2xl">{{ n }}</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="steel-key steel-key-red touch-manipulation"
              title="Eingabe löschen"
              @click="pressClear"
            >
              <span class="font-mono text-sm font-bold tracking-wider uppercase">C</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="steel-key touch-manipulation"
              @click="pressDigit(0)"
            >
              <span class="font-mono text-xl font-bold sm:text-2xl">0</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="steel-key steel-key-muted touch-manipulation"
              title="Zurück"
              @click="pressBackspace"
            >
              <UIcon
                name="i-lucide-delete"
                class="h-5 w-5"
              />
            </button>
          </div>
        </section>
      </div>
    </Transition>

    <!-- Raw Cinema Title Beats During Intro Sweep & Hyperspace Tunnel -->
    <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden px-6">
      <Transition
        name="slam-cut"
        mode="out-in"
      >
        <div
          v-if="introBeat === 'chalet'"
          key="chalet"
          class="mt-[44vh] text-center"
        >
          <p class="font-mono text-[11px] font-bold tracking-[0.46em] text-[#e8bf63] uppercase drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] sm:text-xs">
            ECG ADVENTSKALENDER
          </p>
        </div>

        <div
          v-else-if="introBeat === 'lock07'"
          key="lock07"
          class="mt-[44vh] text-center"
        >
          <p class="font-display -skew-x-10 text-3xl font-black tracking-[0.22em] text-[#ffe28a] uppercase italic drop-shadow-[0_6px_22px_rgba(0,0,0,0.95)] sm:text-5xl">
            TÜRCHEN 07
          </p>
        </div>

        <div
          v-else-if="tunnelBeat === 'bolts'"
          key="bolts"
          class="text-center"
        >
          <p class="font-mono text-xs font-bold tracking-[0.42em] text-[#f5b700] uppercase drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] sm:text-sm">
            VERRIEGELUNG WIRD GELÖST
          </p>
        </div>

        <div
          v-else-if="tunnelBeat === 'door07'"
          key="door07"
          class="tunnel-callout text-center"
        >
          <div class="font-mono text-xs font-bold tracking-[0.5em] text-[#ffe599] uppercase sm:text-sm">
            ECG ADVENTSKALENDER
          </div>
          <div class="font-display -skew-x-10 text-6xl font-black tracking-wider text-white uppercase italic drop-shadow-[0_10px_30px_rgba(0,0,0,0.9)] sm:text-8xl">
            TÜRCHEN <span class="text-[#f5b700]">07</span>
          </div>
        </div>

        <div
          v-else-if="tunnelBeat === 'vollgas'"
          key="vollgas"
          class="tunnel-callout text-center"
        >
          <div class="font-display -skew-x-12 text-6xl font-black tracking-[0.08em] text-[#38bdf8] uppercase italic drop-shadow-[0_0_32px_rgba(56,189,248,0.65)] sm:text-8xl">
            VOLLGAS!
          </div>
        </div>

        <div
          v-else-if="tunnelBeat === 'title'"
          key="title"
          class="hero-title-stage relative flex w-full max-w-5xl flex-col items-center text-center"
        >
          <!-- Dual expanding shockwave rings (gold + plasma cyan) + mid-hold second burst -->
          <span class="title-shockwave" />
          <span class="title-shockwave-cyan" />
          <span class="title-shockwave-encore" />

          <!-- Horizontal anamorphic gold lens-flare slash behind the logo -->
          <span class="title-anamorphic-flare" />

          <!-- Top Motorsport Eyebrow -->
          <div class="hero-eyebrow mb-3 flex items-center gap-3">
            <span class="checkered-bar h-2 w-12 -skew-x-12 sm:w-24" />
            <span class="font-mono text-[11px] font-bold tracking-[0.42em] text-[#ffe599] uppercase drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] sm:text-xs">
              TÜRCHEN 07 • GRAND PRIX
            </span>
            <span class="checkered-bar h-2 w-12 -skew-x-12 sm:w-24" />
          </div>

          <!-- Staggered 3-Tier Championship Arcade Logo -->
          <h2 class="relative flex flex-col items-center uppercase">
            <span class="hero-word-super font-display -skew-x-10 text-3xl leading-none font-black tracking-[0.26em] text-white italic sm:text-5xl md:text-6xl">
              SUPER
            </span>

            <span class="hero-word-masuch font-display -skew-x-10 text-6xl leading-[0.86] font-black tracking-wide italic sm:text-8xl md:text-[8.5rem]">
              MASUCH
            </span>

            <span class="hero-word-kart mt-2 inline-flex items-center gap-3 sm:mt-3 sm:gap-5">
              <span class="checkered-bar h-3 w-10 -skew-x-12 sm:h-4 sm:w-24" />
              <span class="kart-badge font-display -skew-x-12 px-5 py-0.5 text-4xl leading-none font-black tracking-[0.2em] text-white italic sm:px-8 sm:py-1 sm:text-6xl md:text-7xl">
                KART
              </span>
              <span class="checkered-bar h-3 w-10 -skew-x-12 sm:h-4 sm:w-24" />
            </span>
          </h2>
        </div>
      </Transition>
    </div>

    <!-- Brief Impact Flash on Vault Blast & Title Slam -->
    <div
      class="pointer-events-none absolute inset-0 z-30 bg-[#fff3c4] transition-opacity duration-200 ease-out"
      :style="{ opacity: doorBlastFlash }"
    />

    <!-- Supernova Golden-White Portal Exit Bloom -->
    <div
      class="pointer-events-none absolute inset-0 z-40 transition-opacity duration-600 ease-in"
      :style="{
        opacity: whiteoutOpacity,
        background: 'radial-gradient(circle at center, #ffffff 0%, #fff4c2 45%, #f5b700 100%)'
      }"
    />
  </div>
</template>

<style scoped>
.utility-btn {
  display: flex;
  height: 36px;
  width: 36px;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(12, 14, 20, 0.72);
  color: #d6d3d1;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
  cursor: pointer;
}
.utility-btn:hover {
  border-color: #d9a441;
  color: #f7d279;
  background: rgba(20, 22, 30, 0.92);
}

/* Heavy Engraved Brushed-Brass Start Button */
.brass-start-btn {
  border: 2px solid #6b4b13;
  border-top-color: #ffe8a3;
  border-radius: 3px;
  background:
    repeating-linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.04) 0px,
      rgba(255, 255, 255, 0.04) 1px,
      transparent 1px,
      transparent 4px
    ),
    linear-gradient(180deg, #f3ce72 0%, #d49d35 58%, #ab761a 100%);
  box-shadow:
    0 5px 0 #3f2907,
    0 14px 32px rgba(0, 0, 0, 0.72),
    inset 0 1px 0 rgba(255, 250, 220, 0.8);
  transition: transform 70ms ease, box-shadow 70ms ease, filter 140ms ease;
  cursor: pointer;
}
.brass-start-btn:hover,
.brass-start-btn:focus-visible {
  filter: brightness(1.08);
  outline: none;
}
.brass-start-btn:active {
  transform: translateY(4px);
  box-shadow:
    0 1px 0 #3f2907,
    0 4px 12px rgba(0, 0, 0, 0.65),
    inset 0 2px 5px rgba(40, 24, 4, 0.45);
}

.start-exit-leave-active {
  transition: opacity 280ms ease-out, transform 320ms ease-in;
}
.start-exit-leave-to {
  opacity: 0;
  transform: translateY(18px);
}

/* Bolted Cast-Iron & Brushed-Brass Physical Safe Keypad */
.iron-keypad {
  border: 2px solid #484d58;
  border-radius: 4px;
  padding: 20px 18px 18px;
  background:
    repeating-linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.018) 0px,
      rgba(255, 255, 255, 0.018) 1px,
      transparent 1px,
      transparent 4px
    ),
    linear-gradient(175deg, #272b33 0%, #1a1d24 55%, #12151b 100%);
  box-shadow:
    0 24px 55px rgba(0, 0, 0, 0.85),
    0 0 0 1px #090a0e,
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    inset 0 -2px 0 rgba(0, 0, 0, 0.65);
}

.brass-screw {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 9999px;
  background: radial-gradient(circle at 32% 30%, #f5d887 0%, #a57724 68%, #54380c 100%);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.9), inset 0 0 1px rgba(255, 245, 200, 0.5);
}
.brass-screw::after {
  content: '';
  position: absolute;
  left: 1px;
  right: 1px;
  top: 4px;
  height: 1.5px;
  background: #2f1f06;
}

.brass-plate {
  border: 1px solid #6b4b13;
  border-radius: 2px;
  background:
    linear-gradient(180deg, #e7c067 0%, #c69435 52%, #a2721e 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 244, 198, 0.65),
    0 2px 4px rgba(0, 0, 0, 0.55);
}

.nixie-window {
  border: 2px solid #090b0f;
  border-bottom-color: #363b45;
  border-radius: 2px;
  background:
    repeating-linear-gradient(
      0deg,
      rgba(255, 200, 90, 0.028) 0px,
      rgba(255, 200, 90, 0.028) 1px,
      transparent 1px,
      transparent 3px
    ),
    #07080b;
  box-shadow: inset 0 5px 14px rgba(0, 0, 0, 0.95);
}

.nixie-digit {
  border: 1px solid #1b1f27;
  background: #0b0d12;
  color: #57534e;
  border-radius: 2px;
}
.nixie-digit-cursor {
  border-color: rgba(216, 158, 54, 0.45);
  color: #e2a83d;
}
.nixie-digit-filled {
  border-color: rgba(245, 183, 0, 0.65);
  color: #ffcf5c;
  text-shadow: 0 0 10px rgba(255, 188, 40, 0.65);
}
.nixie-digit-error {
  border-color: rgba(239, 68, 68, 0.75);
  color: #ff4a4a;
  text-shadow: 0 0 10px rgba(255, 65, 65, 0.65);
}
.nixie-digit-ok {
  border-color: rgba(58, 224, 120, 0.75);
  color: #4ade80;
  text-shadow: 0 0 10px rgba(74, 222, 128, 0.65);
}

.nixie-blink {
  animation: nixie-cursor-blink 900ms steps(2, start) infinite;
}
@keyframes nixie-cursor-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.15; }
}

/* Solid Sculpted Mechanical Steel Keys */
.steel-key {
  display: flex;
  height: 48px;
  align-items: center;
  justify-content: center;
  border: 1px solid #4c5360;
  border-top-color: #6b7382;
  border-radius: 3px;
  background: linear-gradient(180deg, #3c424f 0%, #2a2f39 60%, #21252e 100%);
  color: #f1f5f9;
  box-shadow:
    0 4px 0 #0c0e13,
    0 5px 8px rgba(0, 0, 0, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);
  transition: transform 60ms ease, box-shadow 60ms ease, border-color 120ms ease, color 120ms ease;
  cursor: pointer;
}
.steel-key:hover:not(:disabled),
.steel-key:focus-visible:not(:disabled) {
  border-color: #d9a441;
  color: #ffe294;
  outline: none;
}
.steel-key:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow:
    0 1px 0 #0c0e13,
    0 2px 3px rgba(0, 0, 0, 0.5),
    inset 0 2px 4px rgba(0, 0, 0, 0.45);
}
.steel-key:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.steel-key-red {
  border-top-color: #8f3b3b;
  background: linear-gradient(180deg, #5c2328 0%, #3d161a 100%);
  color: #fecaca;
}
.steel-key-muted {
  background: linear-gradient(180deg, #2e333d 0%, #1c2028 100%);
  color: #cbd5e1;
}

@media (min-width: 640px) {
  .steel-key {
    height: 52px;
  }
}

.iron-shake {
  animation: iron-console-shake 420ms cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
}
@keyframes iron-console-shake {
  0%, 100% { transform: translateX(0); }
  16% { transform: translateX(-11px); }
  32% { transform: translateX(10px); }
  48% { transform: translateX(-8px); }
  64% { transform: translateX(6px); }
  80% { transform: translateX(-3px); }
}

/* Checkered racing stripes for hero title slam */
.checkered-bar {
  background-image:
    linear-gradient(45deg, #f5b700 25%, #0a0c12 25%, #0a0c12 50%, #f5b700 50%, #f5b700 75%, #0a0c12 75%);
  background-size: 20px 20px;
  box-shadow: 0 0 24px rgba(245, 183, 0, 0.55);
}

.tunnel-callout {
  animation: tunnel-zoom-in 900ms cubic-bezier(0.12, 0.85, 0.25, 1) forwards;
}
@keyframes tunnel-zoom-in {
  0% {
    opacity: 0;
    transform: scale(0.55) translateY(10px);
    letter-spacing: 0.35em;
  }
  22% {
    opacity: 1;
    transform: scale(1.03) translateY(0);
  }
  100% {
    opacity: 1;
    transform: scale(1.16) translateY(0);
  }
}

/* 5-SECOND EPIC "SUPER MASUCH KART" GRAND FINALE ANIMATIONS */
.hero-title-stage {
  animation: hero-stage-push 5.15s cubic-bezier(0.14, 0.85, 0.25, 1) forwards;
}
@keyframes hero-stage-push {
  0% {
    opacity: 0;
    transform: scale(2.35);
    filter: brightness(2.2);
  }
  7% {
    opacity: 1;
    transform: scale(0.94);
    filter: brightness(1.35);
  }
  12% {
    transform: scale(1.01);
    filter: brightness(1);
  }
  92% {
    opacity: 1;
    transform: scale(1.13);
    filter: brightness(1.08);
  }
  100% {
    opacity: 1;
    transform: scale(1.24);
    filter: brightness(1.6);
  }
}

.hero-eyebrow {
  animation: eyebrow-spread 4.8s cubic-bezier(0.16, 0.85, 0.25, 1) forwards;
}
@keyframes eyebrow-spread {
  0% {
    opacity: 0;
    transform: translateY(-18px) scaleX(0.6);
  }
  12% {
    opacity: 1;
    transform: translateY(0) scaleX(1);
  }
  100% {
    opacity: 1;
    transform: translateY(-4px) scaleX(1.08);
  }
}

.hero-word-super {
  text-shadow:
    0 4px 0 #1b1f2a,
    0 8px 24px rgba(0, 0, 0, 0.92),
    -4px 0 0 rgba(56, 189, 248, 0.45),
    4px 0 0 rgba(239, 68, 68, 0.45);
  animation: super-drop 550ms cubic-bezier(0.14, 0.92, 0.22, 1.08) both;
}
@keyframes super-drop {
  0% {
    opacity: 0;
    transform: translateY(-45px) skewX(-10deg) scale(1.4);
  }
  100% {
    opacity: 1;
    transform: translateY(0) skewX(-10deg) scale(1);
  }
}

.hero-word-masuch {
  background: linear-gradient(
    112deg,
    #fff7d1 0%,
    #f5b700 22%,
    #ffdf6b 38%,
    #ffffff 47%,
    #f59e0b 56%,
    #ffd75e 78%,
    #fff3b8 100%
  );
  background-size: 240% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter:
    drop-shadow(0 5px 0 #3f2200)
    drop-shadow(0 12px 26px rgba(0, 0, 0, 0.96))
    drop-shadow(0 0 38px rgba(245, 183, 0, 0.65));
  animation:
    masuch-detonate 620ms cubic-bezier(0.12, 0.94, 0.2, 1.06) both,
    gold-sheen-sweep 2.35s ease-in-out 0.35s infinite;
}
@keyframes masuch-detonate {
  0% {
    opacity: 0;
    transform: skewX(-10deg) scale(1.85);
    filter:
      drop-shadow(0 0 65px rgba(255, 240, 170, 1))
      drop-shadow(-10px 0 0 rgba(56, 189, 248, 0.8))
      drop-shadow(10px 0 0 rgba(239, 68, 68, 0.8));
  }
  65% {
    opacity: 1;
    transform: skewX(-10deg) scale(0.96);
  }
  100% {
    opacity: 1;
    transform: skewX(-10deg) scale(1);
    filter:
      drop-shadow(0 5px 0 #3f2200)
      drop-shadow(0 12px 26px rgba(0, 0, 0, 0.96))
      drop-shadow(0 0 38px rgba(245, 183, 0, 0.65));
  }
}
@keyframes gold-sheen-sweep {
  0% { background-position: 140% 0; }
  55% { background-position: -40% 0; }
  100% { background-position: -40% 0; }
}

.hero-word-kart {
  animation: kart-punch-up 580ms cubic-bezier(0.14, 0.95, 0.22, 1.08) 140ms both;
}
@keyframes kart-punch-up {
  0% {
    opacity: 0;
    transform: translateY(48px) scale(0.75);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.kart-badge {
  border: 2px solid #ffd86b;
  background: linear-gradient(180deg, #dc2626 0%, #991b1b 100%);
  box-shadow:
    0 5px 0 #3f0909,
    0 12px 32px rgba(0, 0, 0, 0.88),
    0 0 28px rgba(239, 68, 68, 0.55);
  text-shadow: 0 3px 0 #3f0909;
}

.title-anamorphic-flare {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 110vw;
  height: 6px;
  transform: translate(-50%, -50%);
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(245, 183, 0, 0.25) 22%,
    rgba(255, 250, 215, 0.98) 50%,
    rgba(245, 183, 0, 0.25) 78%,
    transparent 100%
  );
  box-shadow: 0 0 36px 8px rgba(245, 183, 0, 0.55);
  animation: flare-slash 4.9s ease-out forwards;
}
@keyframes flare-slash {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scaleX(0.1) scaleY(3.5);
  }
  12% {
    opacity: 0.95;
    transform: translate(-50%, -50%) scaleX(1.15) scaleY(1.2);
  }
  45% {
    opacity: 0.45;
    transform: translate(-50%, -50%) scaleX(0.92) scaleY(0.8);
  }
  52% {
    opacity: 0.92;
    transform: translate(-50%, -50%) scaleX(1.18) scaleY(1.4);
  }
  100% {
    opacity: 0.35;
    transform: translate(-50%, -50%) scaleX(1.3) scaleY(0.7);
  }
}

.title-shockwave {
  position: absolute;
  width: 240px;
  height: 240px;
  border-radius: 9999px;
  border: 5px solid rgba(245, 183, 0, 0.92);
  box-shadow: 0 0 48px rgba(245, 183, 0, 0.78);
  animation: shockwave-burst 850ms cubic-bezier(0.12, 0.8, 0.2, 1) forwards;
}
.title-shockwave-cyan {
  position: absolute;
  width: 210px;
  height: 210px;
  border-radius: 9999px;
  border: 3px solid rgba(56, 189, 248, 0.85);
  box-shadow: 0 0 36px rgba(56, 189, 248, 0.65);
  animation: shockwave-burst 920ms cubic-bezier(0.12, 0.8, 0.2, 1) 120ms both;
}
.title-shockwave-encore {
  position: absolute;
  width: 220px;
  height: 220px;
  border-radius: 9999px;
  border: 4px solid rgba(255, 232, 140, 0.88);
  box-shadow: 0 0 42px rgba(245, 183, 0, 0.75);
  animation: shockwave-burst 950ms cubic-bezier(0.12, 0.8, 0.2, 1) 2.46s both;
}
@keyframes shockwave-burst {
  0% {
    opacity: 0.95;
    transform: scale(0.32);
  }
  100% {
    opacity: 0;
    transform: scale(6.2);
  }
}

/* Mechanical slide-in/out transitions */
.pad-engage-enter-active {
  transition: opacity 260ms ease, transform 340ms cubic-bezier(0.16, 0.92, 0.24, 1);
}
.pad-engage-leave-active {
  transition: opacity 220ms ease, transform 240ms ease-in;
}
.pad-engage-enter-from {
  opacity: 0;
  transform: translateY(36px);
}
.pad-engage-leave-to {
  opacity: 0;
  transform: translateY(42px);
}

.fade-fast-enter-active,
.fade-fast-leave-active {
  transition: opacity 260ms ease;
}
.fade-fast-enter-from,
.fade-fast-leave-to {
  opacity: 0;
}

.slam-cut-enter-active {
  transition: opacity 120ms ease;
}
.slam-cut-leave-active {
  transition: opacity 140ms ease-in, transform 140ms ease-in;
}
.slam-cut-enter-from {
  opacity: 0;
}
.slam-cut-leave-to {
  opacity: 0;
  transform: scale(1.35);
}
</style>

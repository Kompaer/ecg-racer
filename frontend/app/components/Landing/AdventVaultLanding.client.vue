<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { TresCanvas } from '@tresjs/core'
import AdventCalendarScene from '~/components/Landing/AdventCalendarScene.client.vue'
import type { VaultPhase } from '~/components/Landing/AdventCalendarScene.client.vue'
import { useVaultAudio } from '~/composables/useVaultAudio'
import { useVaultAuth } from '~/composables/useVaultAuth'
import { triggerGamepadRumble, useGamepadMenuNav } from '~/composables/useGamepad'

const props = withDefaults(
  defineProps<{
    pinLength?: number
  }>(),
  {
    pinLength: 4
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
  playDoorOpen,
  playKeyPress,
  playKeyClear,
  playAccessDenied,
  playUnlockCinematic
} = useVaultAudio()

const keypadContainerRef = ref<HTMLElement | null>(null)
const phase = ref<VaultPhase>('intro')
const dialPulse = ref(0)
const errorPulse = ref(0)

const enteredPin = ref('')
const isVerifying = ref(false)
const statusMode = ref<'locked' | 'checking' | 'error' | 'accepted'>('locked')
const statusText = ref('GESPERRT • CODE EINGEBEN')
const keypadShake = ref(false)
const unlockBanner = ref('')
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

const effectivePinLength = computed(() => Math.max(1, Math.min(12, props.pinLength || 4)))

const digitSlots = computed(() => {
  const len = effectivePinLength.value
  return Array.from({ length: len }, (_, i) => ({
    index: i,
    filled: i < enteredPin.value.length,
    active: i === enteredPin.value.length && statusMode.value === 'locked'
  }))
})

const showKeypad = computed(() => phase.value === 'pinEntry')

function startIntroSequence() {
  clearAllTimers()
  phase.value = 'intro'
  enteredPin.value = ''
  statusMode.value = 'locked'
  statusText.value = 'GESPERRT • CODE EINGEBEN'
  unlockBanner.value = ''
  whiteoutOpacity.value = 0

  // Focus on Türchen 7 -> swing open dramatically -> frame the armored safe
  schedule(() => {
    phase.value = 'doorOpening'
    playDoorOpen()
    triggerGamepadRumble(110, 0.28, 0.16)
  }, 820)

  schedule(() => {
    phase.value = 'pinEntry'
  }, 2250)
}

async function submitPin(pin: string) {
  if (isVerifying.value || phase.value !== 'pinEntry') return
  isVerifying.value = true
  statusMode.value = 'checking'
  statusText.value = 'CODE WIRD GEPRÜFT...'

  const res = await verifyPin(pin)
  if (res.ok) {
    statusMode.value = 'accepted'
    statusText.value = 'CODE AKZEPTIERT!'
    isVerifying.value = false
    runUnlockCinematic()
    return
  }

  // Wrong PIN — intense metallic denial feedback
  isVerifying.value = false
  statusMode.value = 'error'
  statusText.value = (res.message || 'Falscher Code').toUpperCase()
  errorPulse.value += 1
  keypadShake.value = true
  playAccessDenied()
  triggerGamepadRumble(230, 0.65, 0.52)

  schedule(() => {
    keypadShake.value = false
  }, 440)

  schedule(() => {
    if (phase.value === 'pinEntry' && statusMode.value === 'error') {
      enteredPin.value = ''
      statusMode.value = 'locked'
      statusText.value = 'GESPERRT • CODE EINGEBEN'
    }
  }, 720)
}

function runUnlockCinematic() {
  clearAllTimers()
  phase.value = 'unlocking'
  unlockBanner.value = 'CODE AKZEPTIERT'
  playUnlockCinematic()

  // Synced haptic / controller rumble timeline matching 3D bolts & door blast
  triggerGamepadRumble(180, 0.45, 0.25)
  schedule(() => triggerGamepadRumble(380, 0.42, 0.22), 300)
  schedule(() => {
    unlockBanner.value = 'VERRIEGELUNG WIRD GELÖST...'
    triggerGamepadRumble(95, 0.62, 0.55)
  }, 820)
  schedule(() => triggerGamepadRumble(95, 0.66, 0.6), 980)
  schedule(() => triggerGamepadRumble(95, 0.72, 0.65), 1140)
  schedule(() => triggerGamepadRumble(110, 0.78, 0.72), 1300)

  // Heavy vault door swings wide open + golden spark eruption!
  schedule(() => {
    unlockBanner.value = 'TÜRCHEN 7 • TRESOR GEÖFFNET!'
    triggerGamepadRumble(360, 0.95, 0.85)
  }, 1460)

  // Blazing golden-white camera rush transition peak
  schedule(() => {
    whiteoutOpacity.value = 1
  }, 2050)

  // Hand off cleanly to the game underneath the white-gold bloom
  schedule(() => {
    phase.value = 'revealed'
    emit('unlocked')
  }, 2560)
}

function pressDigit(digit: number) {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  if (statusMode.value === 'error') {
    enteredPin.value = ''
    statusMode.value = 'locked'
    statusText.value = 'GESPERRT • CODE EINGEBEN'
  }
  if (enteredPin.value.length >= effectivePinLength.value) return

  enteredPin.value += String(digit)
  dialPulse.value += 1
  playKeyPress(digit)
  triggerGamepadRumble(34, 0.22, 0.1)

  if (enteredPin.value.length === effectivePinLength.value) {
    const pinToVerify = enteredPin.value
    schedule(() => {
      void submitPin(pinToVerify)
    }, 110)
  }
}

function pressBackspace() {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  if (enteredPin.value.length === 0) return
  enteredPin.value = enteredPin.value.slice(0, -1)
  statusMode.value = 'locked'
  statusText.value = 'GESPERRT • CODE EINGEBEN'
  playKeyClear()
  triggerGamepadRumble(25, 0.16, 0.08)
}

function pressClear() {
  unlockAudioContext()
  if (phase.value !== 'pinEntry' || isVerifying.value) return
  enteredPin.value = ''
  statusMode.value = 'locked'
  statusText.value = 'GESPERRT • CODE EINGEBEN'
  playKeyClear()
  triggerGamepadRumble(30, 0.18, 0.1)
}

function handleKeyDown(e: KeyboardEvent) {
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

// Xbox / PlayStation Controller D-Pad + A/B navigation on the keypad
useGamepadMenuNav({
  enabled: () => phase.value === 'pinEntry' && !isVerifying.value,
  containerRef: keypadContainerRef,
  onBack: () => pressBackspace()
})

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  startIntroSequence()
})

onUnmounted(() => {
  clearAllTimers()
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<template>
  <div
    class="vault-landing relative h-dvh w-screen overflow-hidden bg-[#070b15] text-stone-100 select-none"
    @pointerdown="handlePointerUnlock"
  >
    <!-- Full-viewport 3D Advent Calendar & Armored Vault Safe -->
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

    <!-- Subtle theatrical vignette & warm holiday atmospheric glow -->
    <div
      class="pointer-events-none absolute inset-0"
      style="background: radial-gradient(circle at 44% 48%, transparent 32%, rgba(4, 6, 13, 0.72) 100%);"
    />

    <!-- Top Festive Header Bar -->
    <header class="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between p-4 sm:p-6">
      <div class="pointer-events-auto flex flex-col gap-1">
        <div class="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-[#121622]/80 px-3 py-1 backdrop-blur-md">
          <span class="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-400 shadow-[0_0_10px_#f5b700]" />
          <span class="font-mono text-[11px] font-bold tracking-[0.22em] text-amber-300 uppercase">
            ECG Adventskalender • Türchen 7
          </span>
        </div>
        <h1 class="font-display text-2xl font-extrabold tracking-wider text-amber-50 uppercase italic drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)] sm:text-3xl">
          Geheimer <span class="text-[#f5b700]">Tresor</span>
        </h1>
      </div>

      <div class="pointer-events-auto flex items-center gap-2">
        <button
          v-if="phase === 'pinEntry'"
          type="button"
          class="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#121622]/80 px-3 text-xs font-semibold tracking-wider text-stone-200 uppercase backdrop-blur-md transition hover:border-amber-400/50 hover:text-amber-200 active:scale-95"
          title="Türchen-7-Sequenz erneut abspielen"
          @click="startIntroSequence"
        >
          <UIcon
            name="i-lucide-rotate-ccw"
            class="h-4 w-4"
          />
          <span class="hidden sm:inline">Intro</span>
        </button>

        <button
          type="button"
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-[#121622]/80 text-stone-200 backdrop-blur-md transition hover:border-amber-400/50 hover:text-amber-300 active:scale-95"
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

    <!-- Intro Subtitle Prompt -->
    <Transition name="fade-up">
      <div
        v-if="phase === 'intro' || phase === 'doorOpening'"
        class="pointer-events-none absolute inset-x-0 bottom-8 z-20 flex justify-center px-4"
      >
        <div class="rounded-full border border-amber-400/35 bg-[#0f131e]/80 px-5 py-2 text-center backdrop-blur-md shadow-[0_10px_35px_rgba(0,0,0,0.65)]">
          <span class="font-display text-sm font-bold tracking-[0.22em] text-amber-200 uppercase sm:text-base">
            {{ phase === 'intro' ? 'Türchen 7 wird geöffnet...' : 'Ein gesicherter Tresor verbirgt sich dahinter!' }}
          </span>
        </div>
      </div>
    </Transition>

    <!-- Interactive Bolted-Steel & Brass PIN Keypad Console -->
    <Transition name="keypad-enter">
      <div
        v-if="showKeypad"
        ref="keypadContainerRef"
        class="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-3 pb-4 sm:p-6 md:items-center md:justify-end md:pr-10 lg:pr-16"
      >
        <section
          class="vault-console pointer-events-auto relative w-full max-w-[332px] overflow-hidden rounded-2xl border border-amber-400/35 bg-[#10141e]/88 p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,220,130,0.2)] backdrop-blur-xl sm:max-w-[356px] sm:p-5"
          :class="{ 'vault-shake': keypadShake }"
        >
          <!-- Corner brass rivets -->
          <span class="rivet top-2.5 left-2.5" />
          <span class="rivet top-2.5 right-2.5" />
          <span class="rivet bottom-2.5 left-2.5" />
          <span class="rivet bottom-2.5 right-2.5" />

          <!-- Status LED Header -->
          <div class="mb-3.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div class="flex items-center gap-2">
              <span
                class="inline-block h-2.5 w-2.5 rounded-full transition-colors duration-200"
                :class="{
                  'bg-amber-400 shadow-[0_0_12px_#f5b700]': statusMode === 'locked' || statusMode === 'checking',
                  'bg-red-500 shadow-[0_0_14px_#ef4444]': statusMode === 'error',
                  'bg-emerald-400 shadow-[0_0_14px_#22c55e]': statusMode === 'accepted'
                }"
              />
              <span
                class="font-mono text-[11px] font-bold tracking-[0.16em] uppercase transition-colors"
                :class="{
                  'text-amber-200': statusMode === 'locked' || statusMode === 'checking',
                  'text-red-400': statusMode === 'error',
                  'text-emerald-300': statusMode === 'accepted'
                }"
              >
                {{ statusText }}
              </span>
            </div>
            <span class="font-mono text-[10px] tracking-widest text-stone-400 uppercase">
              SEC-07
            </span>
          </div>

          <!-- Glowing LED PIN Readout Slots -->
          <div class="mb-4 rounded-xl border border-white/10 bg-[#070a10]/90 px-3 py-3 shadow-[inset_0_3px_14px_rgba(0,0,0,0.85)]">
            <div class="flex items-center justify-center gap-2 sm:gap-2.5">
              <div
                v-for="slot in digitSlots"
                :key="slot.index"
                class="flex h-11 w-10 items-center justify-center rounded-lg border font-mono text-xl font-bold transition-all duration-150 sm:h-12 sm:w-11"
                :class="{
                  'border-red-500/80 bg-red-950/50 text-red-300 shadow-[0_0_14px_rgba(239,68,68,0.45)]': statusMode === 'error',
                  'border-emerald-400/80 bg-emerald-950/45 text-emerald-300 shadow-[0_0_14px_rgba(34,197,94,0.45)]': statusMode === 'accepted',
                  'border-amber-400/75 bg-amber-500/12 text-amber-200 shadow-[0_0_14px_rgba(245,183,0,0.28)] scale-105': statusMode === 'locked' && slot.filled,
                  'border-amber-400/45 bg-white/[0.04] text-stone-400': statusMode === 'locked' && slot.active,
                  'border-white/10 bg-white/[0.02] text-stone-600': statusMode === 'locked' && !slot.filled && !slot.active,
                  'border-amber-400/60 bg-amber-500/10 text-amber-300 animate-pulse': statusMode === 'checking'
                }"
              >
                <span
                  v-if="slot.filled"
                  class="inline-block h-3 w-3 rounded-full bg-current shadow-[0_0_10px_currentColor]"
                />
                <span
                  v-else-if="slot.active"
                  class="h-4 w-0.5 animate-pulse rounded-full bg-amber-300/80"
                />
                <span
                  v-else
                  class="text-xs opacity-35"
                >•</span>
              </div>
            </div>
          </div>

          <!-- 3x4 Metallic Tactile PIN Keypad -->
          <div class="grid grid-cols-3 gap-2 sm:gap-2.5">
            <button
              v-for="n in [1, 2, 3, 4, 5, 6, 7, 8, 9]"
              :key="n"
              type="button"
              :disabled="isVerifying"
              class="vault-key touch-manipulation"
              @click="pressDigit(n)"
            >
              <span class="font-mono text-xl font-bold sm:text-2xl">{{ n }}</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="vault-key vault-key-action touch-manipulation"
              title="Eingabe löschen"
              @click="pressClear"
            >
              <span class="font-mono text-xs font-bold tracking-wider uppercase">CLR</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="vault-key touch-manipulation"
              @click="pressDigit(0)"
            >
              <span class="font-mono text-xl font-bold sm:text-2xl">0</span>
            </button>

            <button
              type="button"
              :disabled="isVerifying"
              class="vault-key vault-key-action touch-manipulation"
              title="Letzte Ziffer entfernen"
              @click="pressBackspace"
            >
              <UIcon
                name="i-lucide-delete"
                class="h-5 w-5"
              />
            </button>
          </div>

          <p class="mt-3 text-center text-[11px] tracking-wide text-stone-400">
            PIN-Code eingeben, um das Spiel freizuschalten
          </p>
        </section>
      </div>
    </Transition>

    <!-- Hype Cinematic Unlock Beat Banner -->
    <Transition
      name="banner-pop"
      mode="out-in"
    >
      <div
        v-if="phase === 'unlocking' && unlockBanner"
        :key="unlockBanner"
        class="pointer-events-none absolute inset-x-0 bottom-12 z-30 flex justify-center px-4"
      >
        <div class="rounded-xl border border-amber-300/60 bg-[#10141f]/80 px-6 py-2.5 backdrop-blur-md shadow-[0_0_40px_rgba(245,183,0,0.45)]">
          <span class="font-display text-lg font-extrabold tracking-[0.24em] text-amber-200 uppercase italic sm:text-2xl">
            {{ unlockBanner }}
          </span>
        </div>
      </div>
    </Transition>

    <!-- Blazing Golden-White Reveal Bloom Overlay -->
    <div
      class="pointer-events-none absolute inset-0 z-40 transition-opacity duration-500 ease-in"
      :style="{
        opacity: whiteoutOpacity,
        background: 'radial-gradient(circle at center, #ffffff 0%, #fff4c2 45%, #f5b700 100%)'
      }"
    />
  </div>
</template>

<style scoped>
.rivet {
  position: absolute;
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: radial-gradient(circle at 30% 30%, #ffe699, #9e6f18);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
}

.vault-key {
  display: flex;
  height: 50px;
  align-items: center;
  justify-content: center;
  border-radius: 0.75rem;
  border: 1px solid rgba(255, 224, 150, 0.16);
  background: linear-gradient(180deg, rgba(44, 52, 68, 0.92) 0%, rgba(22, 27, 38, 0.96) 100%);
  color: #f8fafc;
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
  transition: transform 90ms ease, border-color 140ms ease, background 140ms ease, box-shadow 140ms ease;
  cursor: pointer;
}

.vault-key:hover:not(:disabled),
.vault-key:focus-visible:not(:disabled) {
  border-color: rgba(245, 183, 0, 0.7);
  background: linear-gradient(180deg, rgba(64, 72, 92, 0.96) 0%, rgba(30, 36, 48, 0.98) 100%);
  color: #fde68a;
  box-shadow:
    0 0 18px rgba(245, 183, 0, 0.25),
    inset 0 1px 0 rgba(255, 232, 160, 0.3);
  outline: none;
}

.vault-key:active:not(:disabled) {
  transform: scale(0.94) translateY(1px);
  background: linear-gradient(180deg, rgba(245, 183, 0, 0.35) 0%, rgba(160, 108, 12, 0.35) 100%);
}

.vault-key:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.vault-key-action {
  color: #cbd5e1;
  background: linear-gradient(180deg, rgba(35, 38, 48, 0.9) 0%, rgba(17, 20, 28, 0.95) 100%);
}

@media (min-width: 640px) {
  .vault-key {
    height: 54px;
  }
}

.vault-shake {
  animation: vault-console-shake 420ms cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
}

@keyframes vault-console-shake {
  0%, 100% { transform: translateX(0); }
  16% { transform: translateX(-10px); }
  32% { transform: translateX(9px); }
  48% { transform: translateX(-7px); }
  64% { transform: translateX(6px); }
  80% { transform: translateX(-3px); }
}

.keypad-enter-enter-active {
  transition: opacity 420ms ease, transform 480ms cubic-bezier(0.18, 0.9, 0.25, 1.05);
}
.keypad-enter-leave-active {
  transition: opacity 280ms ease, transform 280ms ease-in;
}
.keypad-enter-enter-from {
  opacity: 0;
  transform: translateY(24px) scale(0.95);
}
.keypad-enter-leave-to {
  opacity: 0;
  transform: translateX(28px) scale(0.94);
}

.fade-up-enter-active,
.fade-up-leave-active {
  transition: opacity 320ms ease, transform 320ms ease;
}
.fade-up-enter-from,
.fade-up-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

.banner-pop-enter-active {
  transition: opacity 220ms ease, transform 280ms cubic-bezier(0.18, 0.9, 0.25, 1.12);
}
.banner-pop-leave-active {
  transition: opacity 180ms ease;
}
.banner-pop-enter-from {
  opacity: 0;
  transform: translateY(12px) scale(0.92);
}
.banner-pop-leave-to {
  opacity: 0;
}
</style>

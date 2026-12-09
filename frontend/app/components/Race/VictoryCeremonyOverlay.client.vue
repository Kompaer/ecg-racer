<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getAvatarFace, getSuitCombo } from '~/types/avatar'
import type { FaceSoundEvent } from '~/types/avatar'
import { formatMmsHoldTime, formatRaceTime, ordinal } from '~/types/race'
import type { RaceResultEntry, RaceResults } from '~/types/race'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { triggerGamepadRumble, useGamepadMenuNav } from '~/composables/useGamepad'

const props = defineProps<{
  results: RaceResults
  myPeerId: string | null
  carNameById: (kartId?: string | null) => string
}>()

const emit = defineEmits<{
  close: []
}>()

const rootRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const { playPodiumStep, playFireworkPop, playUiSelect } = useRaceAudio()
const { playFaceSound } = useFaceSounds()

// Staggered ceremony reveal flags
const showSlash = ref(true)
const showStage = ref(false)
const showThird = ref(false)
const showSecond = ref(false)
const showFirst = ref(false)
const showField = ref(false)
const showActions = ref(false)
const impactFlash = ref(0)
const bouncedPlayerId = ref<string | null>(null)

const sortedEntries = computed<RaceResultEntry[]>(() => {
  return [...props.results.entries].sort((a, b) => a.position - b.position)
})

const isMmsMode = computed(() => props.results.gameMode === 'mms_klausur')

function formatEntryPrimaryStat(entry: RaceResultEntry): string {
  if (entry.scoreLabel) {
    return entry.scoreLabel
  }
  if (isMmsMode.value) {
    return `${formatMmsHoldTime(entry.mmsHoldMs ?? entry.timeMs)} gehalten`
  }
  return entry.finished ? formatRaceTime(entry.timeMs) : 'DNF'
}

function formatEntryScoreBadge(entry: RaceResultEntry): string {
  if (isMmsMode.value) {
    return `NOTE ${entry.grade || '4,0'}`
  }
  return `+${entry.points} PTS`
}

const firstEntry = computed(() => sortedEntries.value[0] ?? null)
const secondEntry = computed(() => sortedEntries.value[1] ?? null)
const thirdEntry = computed(() => sortedEntries.value[2] ?? null)
const restEntries = computed(() => sortedEntries.value.slice(3))

const myEntry = computed(() =>
  sortedEntries.value.find(e => e.playerId === props.myPeerId) ?? null
)
const didLocalWin = computed(() => myEntry.value?.position === 1)

const winnerSuit = computed(() =>
  getSuitCombo(firstEntry.value?.avatar.suitComboId)
)

const getFaceImgSrc = (entry: RaceResultEntry): string => {
  const face = getAvatarFace(entry.avatar.faceId)
  return face.thumbnail || face.texture
}

// =========================================================================
// HIGH-FPS 2D CELEBRATION CANVAS: SPOTLIGHTS, CONFETTI, FIREWORKS & FLYING FACES!
// =========================================================================
interface ConfettiPiece {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  vrot: number
  color: string
  life: number
  maxLife: number
}

interface FireworkSpark {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  color: string
  life: number
  maxLife: number
}

interface FlyingFace {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  rot: number
  vrot: number
  img: HTMLImageElement
  borderColor: string
  life: number
  maxLife: number
}

const confetti: ConfettiPiece[] = []
const sparks: FireworkSpark[] = []
const flyingFaces: FlyingFace[] = []
const loadedImages = new Map<string, HTMLImageElement>()

let rafId = 0
let fireworkIntervalId: number | null = null
const timers: number[] = []

function schedule(fn: () => void, ms: number) {
  const id = window.setTimeout(fn, ms)
  timers.push(id)
}

function clearTimers() {
  for (const id of timers) window.clearTimeout(id)
  timers.length = 0
  if (fireworkIntervalId !== null) {
    window.clearInterval(fireworkIntervalId)
    fireworkIntervalId = null
  }
}

function getCachedFaceImage(src: string): HTMLImageElement {
  let img = loadedImages.get(src)
  if (!img) {
    img = new Image()
    img.src = src
    loadedImages.set(src, img)
  }
  return img
}

function spawnConfettiBurst(originXFrac: number, originYFrac: number, count: number, spreadUp = true) {
  const w = window.innerWidth
  const h = window.innerHeight
  const ox = w * originXFrac
  const oy = h * originYFrac
  const palette = [
    '#f5b700',
    '#ffe58f',
    '#ffffff',
    winnerSuit.value.suit1,
    winnerSuit.value.suit2,
    '#38bdf8',
    '#fb7185'
  ]
  for (let i = 0; i < count; i++) {
    const angle = spreadUp
      ? (-Math.PI * 0.85 + Math.random() * Math.PI * 0.7)
      : (Math.random() * Math.PI * 2)
    const spd = spreadUp ? (360 + Math.random() * 680) : (220 + Math.random() * 520)
    confetti.push({
      x: ox + (Math.random() - 0.5) * 40,
      y: oy + (Math.random() - 0.5) * 30,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - (spreadUp ? 120 : 0),
      w: 6 + Math.random() * 8,
      h: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 14,
      color: palette[i % palette.length]!,
      life: 0,
      maxLife: 2.6 + Math.random() * 2.2
    })
  }
}

function spawnFaceCannonBurst(entry: RaceResultEntry, count = 14) {
  const w = window.innerWidth
  const h = window.innerHeight
  const img = getCachedFaceImage(getFaceImgSrc(entry))
  const borderColor = getSuitCombo(entry.avatar.suitComboId).suit1

  for (let i = 0; i < count; i++) {
    const fromLeft = i % 2 === 0
    const ox = fromLeft ? w * 0.08 : w * 0.92
    const oy = h * (0.72 + Math.random() * 0.18)
    const vx = (fromLeft ? 1 : -1) * (240 + Math.random() * 440)
    const vy = -(480 + Math.random() * 460)
    flyingFaces.push({
      x: ox,
      y: oy,
      vx,
      vy,
      size: 38 + Math.random() * 26,
      rot: (Math.random() - 0.5) * 0.6,
      vrot: (fromLeft ? 1 : -1) * (2.5 + Math.random() * 5.0),
      img,
      borderColor,
      life: 0,
      maxLife: 2.8 + Math.random() * 1.4
    })
  }
}

function spawnFirework(xFrac: number, yFrac: number, playAudio = true) {
  const w = window.innerWidth
  const h = window.innerHeight
  const ox = w * xFrac
  const oy = h * yFrac
  const palette = ['#ffe58f', '#f5b700', winnerSuit.value.suit1, '#38bdf8', '#ffffff']
  const baseCol = palette[Math.floor(Math.random() * palette.length)]!

  if (playAudio) playFireworkPop()

  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2 + (Math.random() - 0.5) * 0.14
    const spd = 90 + Math.random() * 260
    sparks.push({
      x: ox,
      y: oy,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r: 2 + Math.random() * 2.8,
      color: i % 3 === 0 ? '#ffffff' : baseCol,
      life: 0,
      maxLife: 0.75 + Math.random() * 0.55
    })
  }
}

function startCanvasLoop() {
  let prev = performance.now()
  let clock = 0

  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - prev) / 1000)
    prev = now
    clock += dt

    const canvas = canvasRef.value
    if (canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = window.innerWidth
      const h = window.innerHeight
      const pw = Math.floor(w * dpr)
      const ph = Math.floor(h * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)

        // 1. Sweeping golden & winner-suit stadium spotlights
        if (showStage.value) {
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          const beams = [
            { ox: w * 0.12, ang: -0.45 + Math.sin(clock * 1.15) * 0.22, col: 'rgba(245, 183, 0, 0.13)' },
            { ox: w * 0.88, ang: 0.45 - Math.cos(clock * 1.05) * 0.22, col: 'rgba(245, 183, 0, 0.13)' },
            { ox: w * 0.5, ang: Math.sin(clock * 0.85) * 0.14, col: 'rgba(255, 240, 175, 0.09)' }
          ]
          for (const b of beams) {
            ctx.save()
            ctx.translate(b.ox, h * 1.05)
            ctx.rotate(b.ang)
            const grad = ctx.createLinearGradient(0, 0, 0, -h * 1.35)
            grad.addColorStop(0, b.col)
            grad.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = grad
            ctx.beginPath()
            ctx.moveTo(-26, 0)
            ctx.lineTo(26, 0)
            ctx.lineTo(w * 0.2, -h * 1.35)
            ctx.lineTo(-w * 0.2, -h * 1.35)
            ctx.closePath()
            ctx.fill()
            ctx.restore()
          }
          ctx.restore()
        }

        // 2. Firework sparks
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i]!
          s.life += dt
          if (s.life >= s.maxLife) {
            sparks.splice(i, 1)
            continue
          }
          s.vx *= 1 - dt * 1.8
          s.vy = s.vy * (1 - dt * 1.8) + 190 * dt
          s.x += s.vx * dt
          s.y += s.vy * dt
          const alpha = 1 - s.life / s.maxLife
          ctx.globalAlpha = alpha
          ctx.fillStyle = s.color
          ctx.beginPath()
          ctx.arc(s.x, s.y, s.r * (0.4 + alpha * 0.7), 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()

        // 3. Flying spinning Winner Face cutouts!!
        for (let i = flyingFaces.length - 1; i >= 0; i--) {
          const f = flyingFaces[i]!
          f.life += dt
          if (f.life >= f.maxLife || f.y > h + 90) {
            flyingFaces.splice(i, 1)
            continue
          }
          f.vx *= 1 - dt * 0.35
          f.vy += 640 * dt
          f.x += f.vx * dt
          f.y += f.vy * dt
          f.rot += f.vrot * dt

          const fade = f.life > f.maxLife * 0.72
            ? Math.max(0, 1 - (f.life - f.maxLife * 0.72) / (f.maxLife * 0.28))
            : 1

          ctx.save()
          ctx.globalAlpha = fade * 0.94
          ctx.translate(f.x, f.y)
          ctx.rotate(f.rot)
          const r = f.size * 0.5

          // Circular clipped face medallion
          ctx.beginPath()
          ctx.arc(0, 0, r, 0, Math.PI * 2)
          ctx.closePath()
          ctx.save()
          ctx.clip()
          if (f.img.complete && f.img.naturalWidth > 0) {
            ctx.drawImage(f.img, -r, -r, f.size, f.size)
          } else {
            ctx.fillStyle = '#f5b700'
            ctx.fillRect(-r, -r, f.size, f.size)
          }
          ctx.restore()

          ctx.lineWidth = 3
          ctx.strokeStyle = f.borderColor
          ctx.stroke()
          ctx.restore()
        }

        // 4. Metallic confetti ribbons
        for (let i = confetti.length - 1; i >= 0; i--) {
          const c = confetti[i]!
          c.life += dt
          if (c.life >= c.maxLife || c.y > h + 40) {
            confetti.splice(i, 1)
            continue
          }
          c.vx *= 1 - dt * 1.15
          c.vy = Math.min(280, c.vy + 420 * dt)
          c.x += c.vx * dt + Math.sin(clock * 6 + i) * 28 * dt
          c.y += c.vy * dt
          c.rot += c.vrot * dt

          const alpha = c.life > c.maxLife * 0.75
            ? Math.max(0, 1 - (c.life - c.maxLife * 0.75) / (c.maxLife * 0.25))
            : 1

          ctx.save()
          ctx.globalAlpha = alpha
          ctx.translate(c.x, c.y)
          ctx.rotate(c.rot)
          ctx.scale(1, Math.cos(c.rot * 1.6))
          ctx.fillStyle = c.color
          ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h)
          ctx.restore()
        }
      }
    }

    rafId = window.requestAnimationFrame(tick)
  }

  rafId = window.requestAnimationFrame(tick)
}

function runCeremonySequence() {
  clearTimers()
  confetti.length = 0
  sparks.length = 0
  flyingFaces.length = 0

  showSlash.value = true
  showStage.value = false
  showThird.value = false
  showSecond.value = false
  showFirst.value = false
  showField.value = false
  showActions.value = false
  impactFlash.value = 0

  // Preload all participating player face portraits into canvas cache
  for (const e of sortedEntries.value) {
    getCachedFaceImage(getFaceImgSrc(e))
  }

  const count = sortedEntries.value.length
  const hasThird = count >= 3
  const hasSecond = count >= 2

  // 0.00s: Checkered slash impact rumble
  triggerGamepadRumble(160, 0.45, 0.35)

  // 0.85s: Transition from slash banner into podium arena
  schedule(() => {
    showSlash.value = false
    showStage.value = true
  }, 850)

  let cursor = 1050

  if (hasThird) {
    const t3 = cursor
    schedule(() => {
      showThird.value = true
      playPodiumStep(3)
      triggerGamepadRumble(110, 0.35, 0.28)
      spawnConfettiBurst(0.76, 0.75, 22, true)
    }, t3)
    cursor += 680
  }

  if (hasSecond) {
    const t2 = cursor
    schedule(() => {
      showSecond.value = true
      playPodiumStep(2)
      triggerGamepadRumble(150, 0.5, 0.42)
      spawnConfettiBurst(0.24, 0.72, 30, true)
    }, t2)
    cursor += 760
  }

  // CHAMPION DETONATION (1st place!)
  const t1 = cursor
  schedule(() => {
    showFirst.value = true
    impactFlash.value = 0.72
    playPodiumStep(1)
    triggerGamepadRumble(380, 0.95, 0.85)

    // Play the Winner's signature face victory sound!
    if (firstEntry.value) {
      playFaceSound(firstEntry.value.avatar.faceId, 'win')
      spawnFaceCannonBurst(firstEntry.value, 18)
    }

    // Twin confetti cannons + triple fireworks!
    spawnConfettiBurst(0.14, 0.88, 65, true)
    spawnConfettiBurst(0.86, 0.88, 65, true)
    spawnConfettiBurst(0.5, 0.42, 45, false)
    spawnFirework(0.22, 0.24, true)
    schedule(() => spawnFirework(0.78, 0.22, true), 260)
    schedule(() => spawnFirework(0.5, 0.16, true), 540)
  }, t1)

  schedule(() => {
    impactFlash.value = 0
  }, t1 + 220)

  // Reveal remaining racers (4th+) & Continue controls
  schedule(() => {
    showField.value = true
    showActions.value = true
  }, t1 + 780)

  // Ongoing festive fireworks + gentle confetti drizzle while player admires the podium
  schedule(() => {
    fireworkIntervalId = window.setInterval(() => {
      spawnFirework(0.14 + Math.random() * 0.72, 0.14 + Math.random() * 0.26, true)
      if (firstEntry.value && Math.random() < 0.45) {
        spawnFaceCannonBurst(firstEntry.value, 4)
      }
    }, 1850)
  }, t1 + 1500)
}

function celebratePlayerClick(entry: RaceResultEntry) {
  bouncedPlayerId.value = entry.playerId
  const soundEvent: FaceSoundEvent = entry.position === 1 ? 'win' : 'select'
  const played = playFaceSound(entry.avatar.faceId, soundEvent)
  if (!played && soundEvent !== 'select') {
    playFaceSound(entry.avatar.faceId, 'select')
  }
  spawnFaceCannonBurst(entry, entry.position === 1 ? 10 : 6)
  spawnConfettiBurst(0.5, 0.48, 24, false)
  triggerGamepadRumble(90, 0.35, 0.22)
  schedule(() => {
    if (bouncedPlayerId.value === entry.playerId) {
      bouncedPlayerId.value = null
    }
  }, 420)
}

function handleContinue() {
  playUiSelect()
  emit('close')
}

function handleKeyDown(e: KeyboardEvent) {
  if (!showActions.value && e.key !== 'Escape') return
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
    e.preventDefault()
    handleContinue()
  }
}

useGamepadMenuNav({
  enabled: () => showActions.value,
  containerRef: rootRef,
  onStart: () => handleContinue(),
  onBack: () => handleContinue()
})

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  startCanvasLoop()
  runCeremonySequence()
})

onUnmounted(() => {
  clearTimers()
  if (rafId) window.cancelAnimationFrame(rafId)
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<template>
  <div
    ref="rootRef"
    class="victory-overlay theme-dark-surface fixed inset-0 z-[75] flex flex-col overflow-hidden bg-[#080a1c]/95 text-white select-none"
  >
    <!-- Diagonal Scrolling Participating-Player Face Ticker Backdrop -->
    <div class="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.14]">
      <div class="face-marquee-band -rotate-6">
        <div
          v-for="row in 3"
          :key="`marquee-row-${row}`"
          class="face-marquee-track flex items-center gap-10 py-6"
          :class="row % 2 === 0 ? 'face-marquee-reverse' : ''"
        >
          <template
            v-for="rep in 6"
            :key="`rep-${row}-${rep}`"
          >
            <div
              v-for="entry in sortedEntries"
              :key="`bg-${row}-${rep}-${entry.playerId}`"
              class="flex shrink-0 items-center gap-3"
            >
              <img
                :src="getFaceImgSrc(entry)"
                :alt="entry.name"
                class="size-16 rounded-full border-2 object-cover sm:size-20"
                :style="{ borderColor: getSuitCombo(entry.avatar.suitComboId).suit1 }"
              >
              <span class="font-display text-3xl font-black tracking-wider text-white uppercase italic">
                {{ entry.name }}
              </span>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- High-FPS Spotlights, Fireworks, Confetti & Flying Winner Faces Canvas -->
    <canvas
      ref="canvasRef"
      class="pointer-events-none absolute inset-0 z-10 h-full w-full"
    />

    <!-- Top-Right Replay & Skip Controls -->
    <div class="absolute top-4 right-4 z-30 flex items-center gap-2 sm:top-6 sm:right-6">
      <button
        v-if="showActions"
        type="button"
        class="flex h-9 cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-[#121622]/85 px-3 font-mono text-[11px] font-bold tracking-wider text-stone-300 uppercase transition hover:border-[#f5b700]/60 hover:text-amber-200"
        title="Replay victory ceremony"
        @click="runCeremonySequence"
      >
        <UIcon
          name="i-lucide-rotate-ccw"
          class="size-3.5"
        />
        <span class="hidden sm:inline">Replay</span>
      </button>

      <button
        type="button"
        class="flex h-9 cursor-pointer items-center gap-1 rounded border border-white/15 bg-[#121622]/85 px-3 font-mono text-[11px] font-bold tracking-wider text-stone-300 uppercase transition hover:border-white/35 hover:text-white"
        @click="handleContinue"
      >
        <span>Skip</span>
        <UIcon
          name="i-lucide-x"
          class="size-3.5"
        />
      </button>
    </div>

    <!-- PHASE 1: CHECKERED FINISH SLASH INTRO -->
    <Transition name="slash-exit">
      <div
        v-if="showSlash"
        class="relative z-20 flex flex-1 flex-col items-center justify-center px-6 text-center"
      >
        <div class="finish-ribbon mb-4 h-4 w-[120vw] -rotate-3" />
        <h1 class="finish-slam font-display -skew-x-12 text-7xl leading-none font-black tracking-wider text-white uppercase italic drop-shadow-[8px_8px_0_#ff2e63] sm:text-9xl">
          {{ isMmsMode ? 'ABGABE' : 'FINISH' }}<span class="text-[#ffd60a]">!</span>
        </h1>
        <p class="mt-3 font-mono text-xs font-extrabold tracking-[0.38em] text-[#00e5ff] uppercase sm:text-sm">
          {{ results.courseName }} &bull; {{ isMmsMode ? 'MMS-KLAUSUR AUSWERTUNG' : `${results.laps} LAPS` }}
        </p>
        <div class="finish-ribbon mt-4 h-4 w-[120vw] -rotate-3" />
      </div>
    </Transition>

    <!-- PHASE 2 & 3: EPIC ANIMATED PLAYER-FACE PODIUM STAGE -->
    <div
      v-if="showStage"
      class="relative z-20 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-between px-4 pt-12 pb-6 sm:px-8 sm:pt-10 sm:pb-8"
    >
      <!-- Top Course & Personal Placement Header -->
      <div class="text-center">
        <div class="inline-flex items-center gap-2.5">
          <span class="checkered-stripe h-2.5 w-10 -skew-x-12 sm:w-16" />
          <span class="font-mono text-[11px] font-bold tracking-[0.36em] text-amber-300 uppercase sm:text-xs">
            {{ results.courseName }} &bull; {{ isMmsMode ? 'MMS-KLAUSUR (MINIGAME)' : `${results.laps} LAPS` }}
          </span>
          <span class="checkered-stripe h-2.5 w-10 -skew-x-12 sm:w-16" />
        </div>
        <h2 class="mt-1 font-display -skew-x-10 text-4xl leading-none font-black tracking-wider text-white uppercase italic drop-shadow-[0_8px_28px_rgba(0,0,0,0.9)] sm:text-6xl">
          <template v-if="isMmsMode && didLocalWin">
            KLAUSUR <span class="text-[#f5b700]">BESTANDEN!</span>
          </template>
          <template v-else-if="didLocalWin">
            VICTORY <span class="text-[#f5b700]">CHAMPION!</span>
          </template>
          <template v-else-if="firstEntry">
            {{ firstEntry.name }} <span class="text-[#f5b700]">{{ isMmsMode ? 'BESTE NOTE!' : 'WINS!' }}</span>
          </template>
          <template v-else>
            {{ isMmsMode ? 'MMS-KLAUSUR' : 'RACE' }} <span class="text-[#f5b700]">RESULTS</span>
          </template>
        </h2>
        <p
          v-if="myEntry && !didLocalWin && showFirst"
          class="mt-1.5 font-mono text-xs font-bold tracking-[0.22em] text-stone-300 uppercase"
        >
          You finished {{ ordinal(myEntry.position) }}
          <span v-if="isMmsMode || myEntry.finished">&bull; {{ formatEntryPrimaryStat(myEntry) }}</span>
          &bull; {{ formatEntryScoreBadge(myEntry) }}
        </p>
      </div>

      <!-- 3-STEP CHAMPIONSHIP PODIUM (2nd Left | 1st Center | 3rd Right) -->
      <div class="my-auto flex w-full max-w-4xl items-end justify-center gap-2.5 pt-8 sm:gap-5">
        <!-- 2ND PLACE (SILVER - LEFT) -->
        <div
          v-if="secondEntry"
          class="relative z-20 flex w-[30%] max-w-[230px] flex-col items-center"
        >
          <Transition name="podium-rise">
            <div
              v-if="showSecond"
              class="flex w-full flex-col items-center"
            >
              <!-- Interactive Bouncing Face Medallion -->
              <button
                type="button"
                class="podium-face-btn runner-bob group relative mb-3 cursor-pointer"
                :class="{ 'face-click-pop': bouncedPlayerId === secondEntry.playerId }"
                :title="`Click ${secondEntry.name}!`"
                @click="celebratePlayerClick(secondEntry)"
              >
                <div
                  class="relative size-20 overflow-hidden rounded-full border-4 bg-[#121622] shadow-[0_12px_30px_rgba(0,0,0,0.8)] transition group-hover:scale-105 sm:size-28"
                  :style="{ borderColor: getSuitCombo(secondEntry.avatar.suitComboId).suit1 }"
                >
                  <img
                    :src="getFaceImgSrc(secondEntry)"
                    :alt="secondEntry.name"
                    class="size-full object-cover"
                  >
                </div>
                <span class="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded border border-white/30 bg-stone-200 px-2 py-0.5 font-display text-xs font-black tracking-wider text-zinc-950 uppercase shadow">
                  2ND
                </span>
              </button>

              <div class="mb-2 max-w-full text-center leading-tight">
                <div class="truncate font-display text-lg font-extrabold tracking-wide text-white uppercase italic sm:text-2xl">
                  {{ secondEntry.name }}
                </div>
                <div class="font-mono text-[10px] font-bold text-stone-300 sm:text-xs">
                  {{ formatEntryPrimaryStat(secondEntry) }}
                </div>
              </div>

              <!-- Silver Pedestal Block -->
              <div class="pedestal-silver flex h-24 w-full flex-col items-center justify-between rounded-t border-t-4 border-stone-200 px-2 py-2.5 sm:h-32">
                <span class="font-display text-4xl leading-none font-black text-stone-200/85 italic sm:text-5xl">2</span>
                <span class="font-mono text-[11px] font-bold text-stone-200">{{ formatEntryScoreBadge(secondEntry) }}</span>
              </div>
            </div>
          </Transition>
        </div>

        <!-- 1ST PLACE CHAMPION (GOLD - CENTER, TOWERING!) -->
        <div
          v-if="firstEntry"
          class="relative z-20 flex w-[38%] max-w-[290px] flex-col items-center"
        >
          <Transition name="champion-slam">
            <div
              v-if="showFirst"
              class="relative flex w-full flex-col items-center"
            >
              <!-- Dual Expanding Championship Shockwaves + Spinning Sunburst Rays -->
              <span class="champ-shockwave pointer-events-none" />
              <span class="champ-sunburst pointer-events-none" />

              <!-- Interactive Dancing Champion Face + Tilted Golden Crown -->
              <button
                type="button"
                class="winner-dance group relative z-10 mb-3 cursor-pointer"
                :class="{ 'face-click-pop': bouncedPlayerId === firstEntry.playerId }"
                :title="`Click Champion ${firstEntry.name}!`"
                @click="celebratePlayerClick(firstEntry)"
              >
                <!-- Bouncing Golden Crown -->
                <div class="crown-bounce pointer-events-none absolute -top-8 left-1/2 z-20 -translate-x-1/2 text-4xl drop-shadow-[0_6px_14px_rgba(0,0,0,0.9)] sm:-top-10 sm:text-5xl">
                  <UIcon
                    name="i-lucide-crown"
                    class="size-10 text-[#ffd84d] drop-shadow-[0_0_18px_rgba(245,183,0,0.95)] sm:size-12"
                  />
                </div>

                <div
                  class="relative size-28 overflow-hidden rounded-full border-[5px] bg-[#121622] shadow-[0_0_50px_rgba(245,183,0,0.65),0_16px_40px_rgba(0,0,0,0.9)] transition group-hover:scale-105 sm:size-36"
                  :style="{ borderColor: '#f5b700' }"
                >
                  <img
                    :src="getFaceImgSrc(firstEntry)"
                    :alt="firstEntry.name"
                    class="size-full object-cover"
                  >
                </div>

                <span class="absolute -bottom-2.5 left-1/2 -translate-x-1/2 -skew-x-10 border border-amber-200 bg-[#f5b700] px-3 py-0.5 font-display text-sm font-black tracking-widest text-zinc-950 uppercase shadow-[0_4px_16px_rgba(245,183,0,0.7)]">
                  CHAMPION
                </span>
              </button>

              <div class="relative z-10 mb-2 max-w-full text-center leading-tight">
                <div class="truncate font-display text-2xl font-black tracking-wider text-[#ffe58f] uppercase italic drop-shadow-[0_4px_14px_rgba(0,0,0,0.95)] sm:text-4xl">
                  {{ firstEntry.name }}
                </div>
                <div class="font-mono text-[11px] font-bold text-white sm:text-xs">
                  {{ formatEntryPrimaryStat(firstEntry) }}
                  <span
                    v-if="!isMmsMode && firstEntry.bestLapMs"
                    class="text-amber-300"
                  >
                    &bull; Best {{ formatRaceTime(firstEntry.bestLapMs) }}
                  </span>
                </div>
                <div class="truncate text-[10px] font-semibold tracking-wider text-stone-400 uppercase">
                  {{ carNameById(firstEntry.kartId) }}
                </div>
              </div>

              <!-- Towering Gold Championship Pedestal -->
              <div class="pedestal-gold relative z-10 flex h-32 w-full flex-col items-center justify-between rounded-t border-t-4 border-[#ffe58f] px-3 py-3 sm:h-44">
                <span class="font-display text-5xl leading-none font-black text-[#fff3bf] italic drop-shadow-[0_4px_12px_rgba(0,0,0,0.6)] sm:text-7xl">1</span>
                <span class="font-mono text-xs font-extrabold tracking-wider text-[#fff3bf] sm:text-sm">{{ formatEntryScoreBadge(firstEntry) }}</span>
              </div>
            </div>
          </Transition>
        </div>

        <!-- 3RD PLACE (BRONZE - RIGHT) -->
        <div
          v-if="thirdEntry"
          class="flex w-[30%] max-w-[230px] flex-col items-center"
        >
          <Transition name="podium-rise">
            <div
              v-if="showThird"
              class="flex w-full flex-col items-center"
            >
              <button
                type="button"
                class="podium-face-btn runner-bob-alt group relative mb-3 cursor-pointer"
                :class="{ 'face-click-pop': bouncedPlayerId === thirdEntry.playerId }"
                :title="`Click ${thirdEntry.name}!`"
                @click="celebratePlayerClick(thirdEntry)"
              >
                <div
                  class="relative size-20 overflow-hidden rounded-full border-4 bg-[#121622] shadow-[0_12px_30px_rgba(0,0,0,0.8)] transition group-hover:scale-105 sm:size-24"
                  :style="{ borderColor: getSuitCombo(thirdEntry.avatar.suitComboId).suit1 }"
                >
                  <img
                    :src="getFaceImgSrc(thirdEntry)"
                    :alt="thirdEntry.name"
                    class="size-full object-cover"
                  >
                </div>
                <span class="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded border border-amber-300/40 bg-amber-700 px-2 py-0.5 font-display text-xs font-black tracking-wider text-amber-50 uppercase shadow">
                  3RD
                </span>
              </button>

              <div class="mb-2 max-w-full text-center leading-tight">
                <div class="truncate font-display text-lg font-extrabold tracking-wide text-white uppercase italic sm:text-xl">
                  {{ thirdEntry.name }}
                </div>
                <div class="font-mono text-[10px] font-bold text-stone-300 sm:text-xs">
                  {{ formatEntryPrimaryStat(thirdEntry) }}
                </div>
              </div>

              <!-- Bronze Pedestal Block -->
              <div class="pedestal-bronze flex h-18 w-full flex-col items-center justify-between rounded-t border-t-4 border-amber-500/80 px-2 py-2 sm:h-24">
                <span class="font-display text-3xl leading-none font-black text-amber-200/85 italic sm:text-4xl">3</span>
                <span class="font-mono text-[11px] font-bold text-amber-200">{{ formatEntryScoreBadge(thirdEntry) }}</span>
              </div>
            </div>
          </Transition>
        </div>
      </div>

      <!-- Runners-Up / Remaining Racers Face Strip (4th+ Place) -->
      <Transition name="fade-up">
        <div
          v-if="showField && restEntries.length > 0"
          class="mt-3 flex w-full max-w-3xl flex-wrap items-center justify-center gap-2"
        >
          <button
            v-for="entry in restEntries"
            :key="entry.playerId"
            type="button"
            class="flex cursor-pointer items-center gap-2 rounded border border-white/12 bg-[#121622]/90 px-2.5 py-1.5 transition hover:border-white/30"
            :class="{ 'border-[#f5b700]/60 bg-[#f5b700]/12': entry.playerId === myPeerId }"
            @click="celebratePlayerClick(entry)"
          >
            <span class="font-display text-sm font-black text-stone-400 italic">
              {{ ordinal(entry.position) }}
            </span>
            <img
              :src="getFaceImgSrc(entry)"
              :alt="entry.name"
              class="loser-wobble size-8 rounded-full border-2 object-cover"
              :style="{ borderColor: getSuitCombo(entry.avatar.suitComboId).suit1 }"
            >
            <div class="text-left leading-tight">
              <div class="text-xs font-bold text-white">
                {{ entry.name }}
              </div>
              <div class="font-mono text-[10px] text-stone-400">
                {{ formatEntryPrimaryStat(entry) }} &bull; {{ formatEntryScoreBadge(entry) }}
              </div>
            </div>
          </button>
        </div>
      </Transition>

      <!-- Bottom Continue CTA -->
      <Transition name="fade-up">
        <div
          v-if="showActions"
          class="mt-4 flex flex-col items-center gap-2"
        >
          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="continue-btn flex cursor-pointer items-center gap-2.5 px-8 py-3 font-display text-xl font-black tracking-wider text-zinc-950 uppercase italic sm:text-2xl"
            @click="handleContinue"
          >
            <span>Continue to Stats &amp; Lobby</span>
            <UIcon
              name="i-lucide-arrow-right"
              class="size-5"
            />
          </button>
          <p class="font-mono text-[10px] font-bold tracking-[0.26em] text-stone-400 uppercase">
            Click any racer face to celebrate &bull; Enter / A to continue
          </p>
        </div>
      </Transition>
    </div>

    <!-- Brief Championship Detonation Flash -->
    <div
      class="pointer-events-none absolute inset-0 z-40 bg-[#fff5cc] transition-opacity duration-200 ease-out"
      :style="{ opacity: impactFlash }"
    />
  </div>
</template>

<style scoped>
.finish-ribbon,
.checkered-stripe {
  background-image: linear-gradient(
    45deg,
    #f5b700 25%,
    #0b0d14 25%,
    #0b0d14 50%,
    #f5b700 50%,
    #f5b700 75%,
    #0b0d14 75%
  );
  background-size: 26px 26px;
}

.finish-slam {
  animation: finish-impact 760ms cubic-bezier(0.12, 0.94, 0.22, 1.06) forwards;
}
@keyframes finish-impact {
  0% {
    opacity: 0;
    transform: skewX(-12deg) scale(2.5);
  }
  26% {
    opacity: 1;
    transform: skewX(-12deg) scale(0.94);
  }
  44% {
    transform: skewX(-12deg) scale(1.03);
  }
  100% {
    opacity: 1;
    transform: skewX(-12deg) scale(1.08);
  }
}

.face-marquee-band {
  position: absolute;
  inset: -20%;
  display: flex;
  flex-direction: column;
  justify-content: space-around;
}
.face-marquee-track {
  width: max-content;
  animation: face-scroll-left 28s linear infinite;
}
.face-marquee-reverse {
  animation: face-scroll-right 32s linear infinite;
}
@keyframes face-scroll-left {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}
@keyframes face-scroll-right {
  0% { transform: translateX(-50%); }
  100% { transform: translateX(0); }
}

/* Pedestal Gradients */
.pedestal-gold {
  background: linear-gradient(180deg, rgba(245, 183, 0, 0.42) 0%, rgba(161, 98, 7, 0.22) 55%, rgba(15, 18, 28, 0.92) 100%);
  box-shadow: 0 -10px 40px rgba(245, 183, 0, 0.28), inset 0 1px 0 rgba(255, 240, 170, 0.45);
}
.pedestal-silver {
  background: linear-gradient(180deg, rgba(214, 211, 209, 0.28) 0%, rgba(87, 83, 78, 0.2) 55%, rgba(15, 18, 28, 0.92) 100%);
  box-shadow: 0 -6px 26px rgba(255, 255, 255, 0.12);
}
.pedestal-bronze {
  background: linear-gradient(180deg, rgba(217, 119, 6, 0.28) 0%, rgba(120, 53, 15, 0.22) 55%, rgba(15, 18, 28, 0.92) 100%);
  box-shadow: 0 -6px 24px rgba(217, 119, 6, 0.16);
}

/* Joyous Champion Head-Bob Dance + Crown Bounce */
.winner-dance {
  animation: champ-wobble 920ms ease-in-out infinite;
}
@keyframes champ-wobble {
  0%, 100% { transform: translateY(0) rotate(-4deg) scale(1); }
  25% { transform: translateY(-10px) rotate(4deg) scale(1.04); }
  50% { transform: translateY(-2px) rotate(-3deg) scale(1); }
  75% { transform: translateY(-8px) rotate(5deg) scale(1.03); }
}

.crown-bounce {
  animation: crown-hop 920ms ease-in-out infinite;
}
@keyframes crown-hop {
  0%, 100% { transform: translateX(-50%) translateY(0) rotate(-8deg); }
  50% { transform: translateX(-50%) translateY(-7px) rotate(7deg); }
}

.runner-bob {
  animation: runner-hop 1.4s ease-in-out infinite;
}
.runner-bob-alt {
  animation: runner-hop 1.65s ease-in-out 0.3s infinite;
}
@keyframes runner-hop {
  0%, 100% { transform: translateY(0) rotate(-2deg); }
  50% { transform: translateY(-5px) rotate(2deg); }
}

.loser-wobble {
  animation: dizzy-tilt 1.8s ease-in-out infinite;
}
@keyframes dizzy-tilt {
  0%, 100% { transform: rotate(-6deg); }
  50% { transform: rotate(6deg); }
}

.face-click-pop {
  animation: click-squash 380ms cubic-bezier(0.18, 0.92, 0.28, 1.25) !important;
}
@keyframes click-squash {
  0% { transform: scale(1); }
  35% { transform: scale(1.26, 0.84) rotate(-8deg); }
  70% { transform: scale(0.92, 1.14) rotate(6deg); }
  100% { transform: scale(1) rotate(0); }
}

/* Spinning Championship Sunburst Behind 1st Place */
.champ-sunburst {
  position: absolute;
  top: -42px;
  left: 50%;
  width: 280px;
  height: 280px;
  transform: translateX(-50%);
  border-radius: 9999px;
  background: repeating-conic-gradient(
    from 0deg,
    rgba(245, 183, 0, 0.28) 0deg 14deg,
    transparent 14deg 30deg
  );
  -webkit-mask-image: radial-gradient(circle, rgba(0, 0, 0, 0.95) 0%, transparent 68%);
  mask-image: radial-gradient(circle, rgba(0, 0, 0, 0.95) 0%, transparent 68%);
  animation: sunburst-spin 14s linear infinite;
}
@keyframes sunburst-spin {
  from { transform: translateX(-50%) rotate(0deg); }
  to { transform: translateX(-50%) rotate(360deg); }
}

.champ-shockwave {
  pointer-events: none;
  position: absolute;
  top: 24px;
  left: 50%;
  width: 140px;
  height: 140px;
  border-radius: 9999px;
  border: 5px solid rgba(255, 224, 102, 0.95);
  box-shadow: 0 0 40px rgba(245, 183, 0, 0.8);
  transform: translateX(-50%);
  animation: champ-ring-burst 850ms cubic-bezier(0.12, 0.8, 0.2, 1) forwards;
}
@keyframes champ-ring-burst {
  0% {
    opacity: 0.95;
    transform: translateX(-50%) scale(0.4);
  }
  100% {
    opacity: 0;
    transform: translateX(-50%) scale(4.8);
  }
}

/* Tactile Arcade Continue Button */
.continue-btn {
  border: 2px solid #78500a;
  border-top-color: #fff2b2;
  border-radius: 4px;
  background: linear-gradient(180deg, #ffd44d 0%, #f5b700 62%, #d49600 100%);
  box-shadow:
    0 4px 0 #593a04,
    0 12px 30px rgba(245, 183, 0, 0.32);
  transition: transform 70ms ease, box-shadow 70ms ease, filter 120ms ease;
}
.continue-btn:hover,
.continue-btn:focus-visible {
  filter: brightness(1.07);
  outline: none;
}
.continue-btn:active {
  transform: translateY(3px);
  box-shadow:
    0 1px 0 #593a04,
    0 4px 12px rgba(245, 183, 0, 0.25);
}

/* Transitions */
.slash-exit-leave-active {
  transition: opacity 240ms ease, transform 240ms ease-in;
}
.slash-exit-leave-to {
  opacity: 0;
  transform: scale(1.22);
}

.podium-rise-enter-active {
  transition: opacity 380ms ease, transform 520ms cubic-bezier(0.14, 0.92, 0.22, 1.08);
}
.podium-rise-enter-from {
  opacity: 0;
  transform: translateY(90px) scale(0.85);
}

.champion-slam-enter-active {
  transition: opacity 280ms ease, transform 560ms cubic-bezier(0.12, 0.96, 0.22, 1.12);
}
.champion-slam-enter-from {
  opacity: 0;
  transform: translateY(-70px) scale(1.55);
}

.fade-up-enter-active {
  transition: opacity 340ms ease, transform 360ms ease-out;
}
.fade-up-enter-from {
  opacity: 0;
  transform: translateY(16px);
}
</style>

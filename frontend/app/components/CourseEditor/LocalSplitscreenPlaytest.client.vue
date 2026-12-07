<script setup lang="ts">
import { shallowRef, ref, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTresContext, useLoop } from '@tresjs/core'
import { Physics, RigidBody, BallCollider } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import {
  createKartDriverController,
  useSharedKeyboardState
} from '~/composables/useCarControls'
import type {
  ControlBinding,
  KartDriverController
} from '~/composables/useCarControls'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGameMusic } from '~/composables/useGameMusic'
import CourseEditorGltfModel from './GltfModel.client.vue'
import CourseCollider from './CourseCollider.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import type { PlaytestHudState } from './CoursePlaytest.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { sanitizeAvatarSelection } from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import { pointsForPosition } from '~/types/race'
import type { RaceResults, RaceResultEntry } from '~/types/race'
import {
  computeProgressScore,
  getGridTransform,
  isPointInsideTransform,
  sortCheckpoints
} from '~/utils/raceMath'
import {
  castCameraSegment,
  computeSafeCameraTarget,
  warmCustomMeshColliders
} from '~/utils/cameraCollision'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import type {
  CourseData,
  TransformData,
  SurfaceType
} from '~/types/course'

export interface LocalPlayerConfig {
  id: string
  slotIndex: number
  name: string
  kartId: string
  avatar: AvatarSelection
  binding: Exclude<ControlBinding, 'all'>
  badgeColor: string
}

export interface LocalPlayerHudState extends PlaytestHudState {
  playerId: string
  slotIndex: number
  name: string
  finishTimeMs: number | null
}

const props = withDefaults(
  defineProps<{
    course: CourseData
    players: LocalPlayerConfig[]
    carsById?: Record<string, CarData>
    canDrive?: boolean
    splitLayout2P?: 'horizontal' | 'vertical'
    raceId: string
  }>(),
  {
    carsById: () => ({}),
    canDrive: true,
    splitLayout2P: 'horizontal'
  }
)

const emit = defineEmits<{
  hudsUpdate: [huds: LocalPlayerHudState[]]
  finishCountdown: [remainingMs: number | null]
  raceComplete: [results: RaceResults]
}>()

const { renderer, scene, sizes } = useTresContext()
const { keys } = useSharedKeyboardState()
const { playFaceSound } = useFaceSounds()
const raceAudio = useRaceAudio()
const gameMusic = useGameMusic()

const physicsRef = shallowRef<Record<string, unknown> | null>(null)
const fallbackCar = createDefaultOfficeChairCar()

const sortedCheckpoints = computed(() => sortCheckpoints(props.course))

const solidColliders = computed(() => {
  return props.course.colliders.filter(
    col => !col.isSensor && !col.outOfBounds && col.physics.surface !== 'out_of_bounds'
  )
})

watch(
  solidColliders,
  (cols) => {
    warmCustomMeshColliders(cols)
  },
  { immediate: true }
)

const directRapierCtx = shallowRef<RapierCameraQueryContext | null>(null)

function onRapierReady(ctx: RapierCameraQueryContext) {
  if (ctx.rapier && ctx.world) {
    directRapierCtx.value = ctx
  }
}

function unwrapMaybeRef<T>(val: unknown): T | null {
  if (!val || typeof val !== 'object') return null
  if ('value' in (val as Record<string, unknown>)) {
    return ((val as { value: T | null }).value) ?? null
  }
  return val as T
}

function getRapierCameraContext(): RapierCameraQueryContext | undefined {
  if (directRapierCtx.value?.rapier && directRapierCtx.value?.world) {
    return directRapierCtx.value
  }
  const phys = physicsRef.value
  if (!phys) return undefined
  return {
    rapier: unwrapMaybeRef<RapierCameraQueryContext['rapier']>(phys.rapier),
    world: unwrapMaybeRef<RapierCameraQueryContext['world']>(phys.world)
  }
}

function getCarForPlayer(p: LocalPlayerConfig): CarData {
  return props.carsById?.[p.kartId] ?? fallbackCar
}

function getColliderRadiusForPlayer(p: LocalPlayerConfig): number {
  const car = getCarForPlayer(p)
  return Math.max(0.45, (car.meta.collider.size[1] || 1.3) * 0.45)
}

function getSpawnForPlayer(idx: number): TransformData {
  return getGridTransform(props.course, idx)
}

interface RacerRuntime {
  config: LocalPlayerConfig
  controller: KartDriverController
  camera: THREE.PerspectiveCamera
  motion: KartMotion
  spawn: TransformData
  lastRespawnTransform: TransformData
  body: ExposedRigidBody['instance'] | null
  spawnApplied: boolean

  // Race progression
  currentLap: number
  passedCheckpoints: Set<string>
  lastCheckpointOrder: number
  boostRemaining: number
  boostBonusSpeed: number
  heldItem: string | null
  statusBanner: string | null
  statusBannerTimer: number
  wasUseItemPressed: boolean
  raceFinished: boolean
  finishTimeMs: number | null
  finishOrderIdx: number
  lapStartPerfMs: number | null
  bestLapMs: number | null

  // Camera & arcade juice state
  currentCameraPos: THREE.Vector3
  currentLookAt: THREE.Vector3
  isCameraInitialized: boolean
  cameraTrauma: number
  currentCamFov: number
  currentCamRoll: number
  currentDriftSwing: number
  currentBoostPullback: number
  impactFlash: number
  impactJolt: number
  lastBoostIntensity: number
  lastActiveSurface: SurfaceType
  lastWallImpactAt: number
  lastWallSoundAt: number
  lastPlayerCollisionAt: number
  speedRatio: number
  speedKmh: number
  livePos: { x: number, y: number, z: number }
}

const racers: RacerRuntime[] = props.players.map((cfg, idx) => {
  const spawn = getSpawnForPlayer(idx)
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 2000)
  cam.position.set(spawn.pos[0], spawn.pos[1] + 5, spawn.pos[2] + 10)
  return {
    config: cfg,
    controller: createKartDriverController(cfg.binding, () => keys.value),
    camera: cam,
    motion: {
      speed: 0,
      steer: 0,
      accel: 0,
      driftDir: 0,
      driftTier: 0,
      hopOffset: 0,
      boostActive: false,
      impactJolt: 0
    },
    spawn,
    lastRespawnTransform: spawn,
    body: null,
    spawnApplied: false,

    currentLap: 1,
    passedCheckpoints: new Set<string>(),
    lastCheckpointOrder: -1,
    boostRemaining: 0,
    boostBonusSpeed: 0,
    heldItem: null,
    statusBanner: null,
    statusBannerTimer: 0,
    wasUseItemPressed: false,
    raceFinished: false,
    finishTimeMs: null,
    finishOrderIdx: 99,
    lapStartPerfMs: null,
    bestLapMs: null,

    currentCameraPos: new THREE.Vector3(spawn.pos[0], spawn.pos[1] + 5, spawn.pos[2] + 10),
    currentLookAt: new THREE.Vector3(spawn.pos[0], spawn.pos[1], spawn.pos[2]),
    isCameraInitialized: false,
    cameraTrauma: 0,
    currentCamFov: 58,
    currentCamRoll: 0,
    currentDriftSwing: 0,
    currentBoostPullback: 0,
    impactFlash: 0,
    impactJolt: 0,
    lastBoostIntensity: 0,
    lastActiveSurface: 'road',
    lastWallImpactAt: 0,
    lastWallSoundAt: 0,
    lastPlayerCollisionAt: 0,
    speedRatio: 0,
    speedKmh: 0,
    livePos: { x: spawn.pos[0], y: spawn.pos[1], z: spawn.pos[2] }
  }
})

function setBodyRef(idx: number, el: unknown) {
  const exposed = el as ExposedRigidBody | null
  const r = racers[idx]
  if (!r) return
  r.body = exposed?.instance ?? null
  if (r.body && !r.spawnApplied) {
    r.spawnApplied = true
    const t = r.spawn
    r.body.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.5, z: t.pos[2] }, true)
    r.body.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
    r.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }
}

// Shared item box cooldowns across all local players
const itemCooldowns = ref<Record<string, number>>({})
const itemSpinAngle = ref(0)

// Shared race clock & finish state
let raceStartPerfMs: number | null = null
let firstFinisherPerfMs: number | null = null
let finishCounter = 0
let raceCompletedEmitted = false
let lastHudEmit = 0
let shakeClock = 0
const FINISH_TIMEOUT_MS = 16000
const pairCollisionCooldowns = new Map<string, number>()

// Reusable scratch vectors (zero per-frame GC)
const cameraOffset = new THREE.Vector3(0, 4.85, 9.8)
const lookAtOffset = new THREE.Vector3(0, 1.15, -3.8)
const dynamicCameraOffset = new THREE.Vector3()
const cameraPivot = new THREE.Vector3()
const desiredCameraPos = new THREE.Vector3()
const safeCameraPos = new THREE.Vector3()
const desiredLookAt = new THREE.Vector3()
const finalCameraPos = new THREE.Vector3()
const finalLookAt = new THREE.Vector3()
const carPosition = new THREE.Vector3()
const carQuaternion = new THREE.Quaternion()
const forwardVector = new THREE.Vector3()
const rightVector = new THREE.Vector3()
const bgClearColor = new THREE.Color('#0b0e1f')
const prevClearColor = new THREE.Color()

function showBanner(r: RacerRuntime, text: string, duration = 1.9) {
  r.statusBanner = text
  r.statusBannerTimer = duration
}

function triggerBoost(r: RacerRuntime, durationSec: number, bonusSpeed: number, banner: string, audioStrength = 1) {
  r.boostRemaining = Math.max(r.boostRemaining, durationSec)
  r.boostBonusSpeed = Math.max(r.boostBonusSpeed, bonusSpeed)
  r.lastBoostIntensity = Math.min(1, Math.max(r.lastBoostIntensity, 0.7 + bonusSpeed / 30))
  r.cameraTrauma = Math.min(1, r.cameraTrauma + Math.min(0.6, 0.34 + bonusSpeed * 0.015))
  showBanner(r, banner, Math.max(1.1, durationSec))
  raceAudio.playBoost(audioStrength)
  gameMusic.triggerEvent('boost')
  playFaceSound(r.config.avatar.faceId, 'boost')
  r.controller.rumble(Math.round(180 + durationSec * 90), 0.65, 0.5)
}

function respawnRacer(r: RacerRuntime) {
  if (!r.body) return
  const t = r.lastRespawnTransform || r.spawn
  r.body.setTranslation({ x: t.pos[0], y: t.pos[1] + 1.2, z: t.pos[2] }, true)
  r.body.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
  r.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  r.boostRemaining = 0
  r.boostBonusSpeed = 0
  showBanner(r, 'RESPAWNED!', 1.8)
  playFaceSound(r.config.avatar.faceId, 'respawn')
}

function computeAllPositions(): Map<string, number> {
  const cps = sortedCheckpoints.value
  const scored = racers.map(r => ({
    r,
    score: computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos)
  }))
  scored.sort((a, b) => {
    if (a.r.raceFinished && b.r.raceFinished) {
      return a.r.finishOrderIdx - b.r.finishOrderIdx
    }
    if (a.r.raceFinished) return -1
    if (b.r.raceFinished) return 1
    return b.score - a.score
  })
  const map = new Map<string, number>()
  scored.forEach((item, idx) => {
    map.set(item.r.config.id, idx + 1)
  })
  return map
}

function finalizeLocalRace() {
  if (raceCompletedEmitted) return
  raceCompletedEmitted = true
  emit('finishCountdown', null)

  const cps = sortedCheckpoints.value
  const ranked = [...racers].sort((a, b) => {
    if (a.raceFinished && b.raceFinished) {
      return a.finishOrderIdx - b.finishOrderIdx
    }
    if (a.raceFinished) return -1
    if (b.raceFinished) return 1
    const sa = computeProgressScore(cps, a.currentLap, a.passedCheckpoints.size, a.livePos)
    const sb = computeProgressScore(cps, b.currentLap, b.passedCheckpoints.size, b.livePos)
    return sb - sa
  })

  const entries: RaceResultEntry[] = ranked.map((r, idx) => ({
    playerId: r.config.id,
    name: r.config.name,
    position: idx + 1,
    finished: r.raceFinished,
    timeMs: r.finishTimeMs,
    bestLapMs: r.bestLapMs,
    points: pointsForPosition(idx + 1),
    kartId: r.config.kartId,
    avatar: sanitizeAvatarSelection(r.config.avatar)
  }))

  emit('raceComplete', {
    raceId: props.raceId,
    courseId: props.course.meta.id,
    courseName: props.course.meta.name,
    laps: Math.max(1, props.course.meta.laps || 3),
    finishedAt: Date.now(),
    entries
  })
}

watch(
  () => props.canDrive,
  (canDriveNow, wasCanDrive) => {
    if (canDriveNow && !wasCanDrive) {
      const now = performance.now()
      raceStartPerfMs = now
      raceAudio.playCountdown(true)
      gameMusic.triggerEvent('raceGo')
      for (const r of racers) {
        r.lapStartPerfMs = now
        showBanner(r, 'GO!', 1.3)
        r.cameraTrauma = Math.min(1, r.cameraTrauma + 0.28)
        r.controller.rumble(180, 0.45, 0.35)
      }
      if (racers[0]) {
        playFaceSound(racers[0].config.avatar.faceId, 'raceStart')
      }
    }
  },
  { immediate: true }
)

// ============================================================================
// TRUE HARDWARE WEBGL SCISSOR + VIEWPORT SPLITSCREEN RENDER PASS (2 / 3 / 4P)
// ============================================================================
interface ViewportRect {
  x: number
  y: number
  w: number
  h: number
}

function getSplitRects(count: number, totalW: number, totalH: number): ViewportRect[] {
  const halfW = Math.floor(totalW / 2)
  const halfH = Math.floor(totalH / 2)
  if (count === 2) {
    if (props.splitLayout2P === 'vertical') {
      return [
        { x: 0, y: 0, w: halfW, h: totalH },
        { x: halfW, y: 0, w: totalW - halfW, h: totalH }
      ]
    }
    // Horizontal (Top = P1, Bottom = P2) — remember WebGL y=0 is bottom!
    return [
      { x: 0, y: halfH, w: totalW, h: totalH - halfH },
      { x: 0, y: 0, w: totalW, h: halfH }
    ]
  }
  // 3 or 4 players: 2x2 grid (Top-Left P1, Top-Right P2, Bottom-Left P3, Bottom-Right P4)
  return [
    { x: 0, y: halfH, w: halfW, h: totalH - halfH },
    { x: halfW, y: halfH, w: totalW - halfW, h: totalH - halfH },
    { x: 0, y: 0, w: halfW, h: halfH },
    { x: halfW, y: 0, w: totalW - halfW, h: halfH }
  ].slice(0, count)
}

onMounted(() => {
  renderer.replaceRenderFunction((notifySuccess) => {
    const gl = renderer.instance as THREE.WebGLRenderer
    const sc = scene.value
    if (!gl || !sc) return

    const totalW = Math.max(1, sizes.width.value || window.innerWidth)
    const totalH = Math.max(1, sizes.height.value || window.innerHeight)
    const rects = getSplitRects(racers.length, totalW, totalH)

    const prevAutoClear = gl.autoClear
    gl.autoClear = false
    gl.setScissorTest(true)

    for (let i = 0; i < racers.length; i++) {
      const r = racers[i]!
      const rect = rects[i]!
      const aspect = rect.w / Math.max(1, rect.h)
      if (Math.abs(r.camera.aspect - aspect) > 0.002) {
        r.camera.aspect = aspect
        r.camera.updateProjectionMatrix()
      }
      gl.setViewport(rect.x, rect.y, rect.w, rect.h)
      gl.setScissor(rect.x, rect.y, rect.w, rect.h)
      gl.clear(true, true, true)
      gl.render(sc, r.camera)
    }

    // For 3 players, paint the empty bottom-right quadrant cleanly for the live monitor panel
    if (racers.length === 3) {
      const halfW = Math.floor(totalW / 2)
      const halfH = Math.floor(totalH / 2)
      const prevColor = gl.getClearColor(prevClearColor)
      const prevAlpha = gl.getClearAlpha()
      gl.setViewport(halfW, 0, totalW - halfW, halfH)
      gl.setScissor(halfW, 0, totalW - halfW, halfH)
      gl.setClearColor(bgClearColor, 1)
      gl.clear(true, true, true)
      gl.setClearColor(prevColor, prevAlpha)
    }

    gl.setScissorTest(false)
    gl.autoClear = prevAutoClear
    notifySuccess()
  })
})

onUnmounted(() => {
  const gl = renderer.instance as THREE.WebGLRenderer | undefined
  if (gl && typeof gl.setScissorTest === 'function') {
    gl.setScissorTest(false)
    const w = sizes.width.value || window.innerWidth
    const h = sizes.height.value || window.innerHeight
    gl.setViewport(0, 0, w, h)
  }
})

// ============================================================================
// PHYSICS + GAMEPLAY + MULTI-CAMERA UPDATE LOOP
// ============================================================================
const { onBeforeRender } = useLoop()

// 1. Pre-physics step: evaluate every local player's controls, checkpoints, items, collisions
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  itemSpinAngle.value += dt * 2.2
  const nowMs = performance.now()
  const cps = sortedCheckpoints.value
  const totalLaps = Math.max(1, props.course.meta.laps || 3)

  let maxSpeedRatio = 0
  let anyBoosting = false
  let anyDrifting = false
  let maxDriftTier = 0
  let anyFinalLap = false
  let anyDriving = false

  for (const r of racers) {
    if (r.statusBannerTimer > 0) {
      r.statusBannerTimer = Math.max(0, r.statusBannerTimer - dt)
      if (r.statusBannerTimer === 0) r.statusBanner = null
    }

    const rawBody = r.body
    if (!rawBody) continue

    const pos = rawBody.translation()
    r.livePos = { x: pos.x, y: pos.y, z: pos.z }

    if (pos.y < -18) {
      respawnRacer(r)
      continue
    }

    let activeSurface: SurfaceType = 'road'
    let activeSlippiness = 0
    let activeSpeedMult = 1
    let hitOob = false

    for (const col of props.course.colliders) {
      if (!isPointInsideTransform(pos, col.transform, 0.75)) continue

      if (col.outOfBounds || col.physics.surface === 'out_of_bounds') {
        respawnRacer(r)
        hitOob = true
        break
      }

      if (col.boost?.enabled) {
        const wasBoosting = r.boostRemaining > 0
        const padDuration = col.boost.duration || 1.15
        const padBonus = Math.max(10, (col.boost.strength || 34) - 20)
        if (!wasBoosting) {
          triggerBoost(r, padDuration, padBonus, 'BOOST PAD!', 1.05)
        } else {
          r.boostRemaining = Math.max(r.boostRemaining, padDuration)
          r.boostBonusSpeed = Math.max(r.boostBonusSpeed, padBonus)
        }
      }

      if (col.physics.surface !== 'road' && col.physics.surface !== 'wall') {
        activeSurface = col.physics.surface
        activeSlippiness = Math.max(activeSlippiness, col.physics.slippiness)
        activeSpeedMult = Math.min(activeSpeedMult, col.physics.speedMultiplier)
      }
    }
    if (hitOob) continue
    r.lastActiveSurface = activeSurface

    // Checkpoints & Laps
    if (!r.raceFinished) {
      for (const cp of cps) {
        if (!isPointInsideTransform(pos, cp.transform, 1.1)) continue

        if (cp.isFinishLine || cp.order === 0) {
          const requiredCount = Math.max(0, cps.length - 1)
          const hasPassedRequired = requiredCount === 0
            ? r.lastCheckpointOrder === 0
            : r.passedCheckpoints.size >= requiredCount

          if (hasPassedRequired && requiredCount > 0) {
            if (r.lapStartPerfMs !== null) {
              const lapDuration = Math.round(nowMs - r.lapStartPerfMs)
              if (lapDuration > 1500 && (r.bestLapMs === null || lapDuration < r.bestLapMs)) {
                r.bestLapMs = lapDuration
              }
            }
            r.lapStartPerfMs = nowMs
            r.passedCheckpoints.clear()
            r.lastCheckpointOrder = 0
            r.lastRespawnTransform = cp.transform

            if (r.currentLap >= totalLaps) {
              r.raceFinished = true
              r.finishOrderIdx = finishCounter++
              r.finishTimeMs = raceStartPerfMs !== null
                ? Math.max(1000, Math.round(nowMs - raceStartPerfMs))
                : 0
              if (firstFinisherPerfMs === null) {
                firstFinisherPerfMs = nowMs
              }
              showBanner(r, 'FINISH!', 5.0)
              raceAudio.playFinish()
              if (r.finishOrderIdx === 0) {
                gameMusic.triggerEvent('finish')
              }
              playFaceSound(r.config.avatar.faceId, 'finish')
              r.controller.rumble(320, 0.55, 0.45)
            } else {
              r.currentLap += 1
              if (r.currentLap === totalLaps) {
                showBanner(r, `FINAL LAP! (${r.currentLap}/${totalLaps})`, 2.6)
                raceAudio.playLap(true)
                gameMusic.triggerEvent('finalLap')
                playFaceSound(r.config.avatar.faceId, 'finalLap')
              } else {
                showBanner(r, `LAP ${r.currentLap}/${totalLaps}`, 2.2)
                raceAudio.playLap(false)
                gameMusic.triggerEvent('lap')
                playFaceSound(r.config.avatar.faceId, 'lap')
              }
            }
          } else if (r.lastCheckpointOrder === -1) {
            r.lastCheckpointOrder = 0
            r.lastRespawnTransform = cp.transform
            if (r.lapStartPerfMs === null) r.lapStartPerfMs = nowMs
          }
        } else if (!r.passedCheckpoints.has(cp.id)) {
          r.passedCheckpoints.add(cp.id)
          r.lastCheckpointOrder = cp.order
          r.lastRespawnTransform = cp.transform
          showBanner(r, `CP ${r.passedCheckpoints.size}/${Math.max(1, cps.length - 1)}`, 1.2)
        }
      }
    }

    // Shared Item Boxes
    for (const item of props.course.items) {
      const cooldownUntil = itemCooldowns.value[item.id] || 0
      if (nowMs < cooldownUntil) continue

      const dx = pos.x - item.transform.pos[0]
      const dy = pos.y - item.transform.pos[1]
      const dz = pos.z - item.transform.pos[2]
      if (dx * dx + dy * dy + dz * dz <= 4.5) {
        itemCooldowns.value = {
          ...itemCooldowns.value,
          [item.id]: nowMs + (item.respawnTime || 5) * 1000
        }
        if (!r.heldItem) {
          r.heldItem = 'Mushroom Boost'
          showBanner(r, 'MUSHROOM!', 1.8)
          raceAudio.playItemPickup()
          gameMusic.triggerEvent('item')
          playFaceSound(r.config.avatar.faceId, 'itemPickup')
          r.controller.rumble(110, 0.3, 0.15)
        }
      }
    }

    // Use held item
    const usePressed = r.controller.isUseItemPressed()
    if (usePressed && !r.wasUseItemPressed && r.heldItem && props.canDrive && !r.raceFinished) {
      r.heldItem = null
      triggerBoost(r, 1.45, 16, 'MUSHROOM BOOST!', 1.2)
    }
    r.wasUseItemPressed = usePressed

    if (r.boostRemaining > 0) {
      r.boostRemaining = Math.max(0, r.boostRemaining - dt)
      if (r.boostRemaining === 0) r.boostBonusSpeed = 0
    }

    const car = getCarForPlayer(r.config)
    const stats = car.meta.stats
    const maxBaseSpeed = stats.maxSpeed || 22
    const telemetry = r.controller.drive(rawBody, delta, {
      speedMultiplier: activeSpeedMult,
      slippiness: activeSlippiness,
      boostBonusSpeed: r.boostRemaining > 0 ? r.boostBonusSpeed : 0,
      maxSpeed: maxBaseSpeed,
      acceleration: stats.acceleration || 32,
      turnSpeed: stats.turnSpeed || 2.8,
      inputEnabled: props.canDrive && !r.raceFinished
    })

    if (telemetry.hopTriggered) {
      raceAudio.playHop()
      r.controller.rumble(55, 0.2, 0.08)
    }
    if (telemetry.hopLanded) {
      r.cameraTrauma = Math.min(1, r.cameraTrauma + 0.14)
    }
    if (telemetry.driftTierUp !== 0) {
      raceAudio.playDriftTierUp(telemetry.driftTierUp)
      r.controller.rumble(75, 0.25 + telemetry.driftTierUp * 0.1, 0.15)
    }
    if (telemetry.miniTurboTriggered === 1) {
      triggerBoost(r, 0.65, 8.5, 'MINI-TURBO!', 0.85)
    } else if (telemetry.miniTurboTriggered === 2) {
      triggerBoost(r, 1.05, 12.5, 'SUPER TURBO!', 1.1)
    } else if (telemetry.miniTurboTriggered === 3) {
      triggerBoost(r, 1.5, 16.5, 'ULTRA TURBO!', 1.35)
    }

    // Check kart-to-kart collisions with other local players
    let hitOtherPlayer = false
    if (props.canDrive && !r.raceFinished) {
      const rRad = getColliderRadiusForPlayer(r.config)
      for (const other of racers) {
        if (other === r || !other.body) continue
        const oPos = other.livePos
        const oRad = getColliderRadiusForPlayer(other.config)
        const dx = pos.x - oPos.x
        const dy = pos.y - oPos.y
        const dz = pos.z - oPos.z
        const minDist = rRad + oRad + 0.28
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= minDist * minDist) {
          hitOtherPlayer = true
          const pairKey = r.config.id < other.config.id
            ? `${r.config.id}|${other.config.id}`
            : `${other.config.id}|${r.config.id}`
          const cooldownUntil = pairCollisionCooldowns.get(pairKey) ?? 0
          if (nowMs >= cooldownUntil) {
            pairCollisionCooldowns.set(pairKey, nowMs + 1000)
            r.cameraTrauma = Math.min(1, r.cameraTrauma + 0.36)
            other.cameraTrauma = Math.min(1, other.cameraTrauma + 0.36)
            r.impactFlash = Math.min(1, Math.max(r.impactFlash, 0.48))
            other.impactFlash = Math.min(1, Math.max(other.impactFlash, 0.48))
            r.impactJolt = Math.min(1, Math.max(r.impactJolt, 0.5))
            other.impactJolt = Math.min(1, Math.max(other.impactJolt, 0.5))
            raceAudio.playPlayerBump(0.7)
            gameMusic.triggerEvent('bump')
            r.controller.rumble(130, 0.45, 0.45)
            other.controller.rumble(130, 0.45, 0.45)
            if (nowMs - r.lastPlayerCollisionAt > 900) {
              playFaceSound(r.config.avatar.faceId, 'playerCollision')
              r.lastPlayerCollisionAt = nowMs
            }
          }
          break
        }
      }
    }

    // Wall impact (debounced)
    if (!hitOtherPlayer && telemetry.impactIntensity > 0) {
      if (nowMs - r.lastWallImpactAt > 360) {
        r.lastWallImpactAt = nowMs
        r.cameraTrauma = Math.min(1, r.cameraTrauma + 0.35 + telemetry.impactIntensity * 0.5)
        r.impactFlash = Math.min(1, Math.max(r.impactFlash, 0.45 + telemetry.impactIntensity * 0.5))
        r.impactJolt = Math.min(1, Math.max(r.impactJolt, 0.5 + telemetry.impactIntensity * 0.5))
        raceAudio.playImpact(telemetry.impactIntensity)
        gameMusic.triggerEvent('impact')
        r.controller.rumble(130, 0.4, 0.5)
        if (nowMs - r.lastWallSoundAt > 1250) {
          playFaceSound(r.config.avatar.faceId, 'wallCollision')
          r.lastWallSoundAt = nowMs
        }
      }
    }

    r.impactFlash = Math.max(0, r.impactFlash - dt * 3.8)
    r.impactJolt = Math.max(0, r.impactJolt - dt * 4.5)
    r.lastBoostIntensity = r.boostRemaining > 0
      ? Math.min(1, r.lastBoostIntensity + dt * 5)
      : Math.max(0, r.lastBoostIntensity - dt * 3.5)

    r.motion.accel = telemetry.accelFactor
    r.motion.driftDir = telemetry.driftDir
    r.motion.driftTier = telemetry.driftTier
    r.motion.hopOffset = telemetry.hopOffset
    r.motion.boostActive = r.boostRemaining > 0
    r.motion.impactJolt = r.impactJolt

    const horizSpeed = Math.hypot(rawBody.linvel().x, rawBody.linvel().z)
    const speedRatio = horizSpeed / Math.max(1, maxBaseSpeed)
    r.speedRatio = speedRatio
    r.speedKmh = Math.round(horizSpeed * 3.6)

    if (props.canDrive && !r.raceFinished) {
      anyDriving = true
      if (speedRatio > maxSpeedRatio) maxSpeedRatio = speedRatio
      if (r.boostRemaining > 0) anyBoosting = true
      if (telemetry.driftDir !== 0) anyDrifting = true
      if (telemetry.driftTier > maxDriftTier) maxDriftTier = telemetry.driftTier
      if (totalLaps > 1 && r.currentLap >= totalLaps) anyFinalLap = true
    }
  }

  // Update shared adaptive engine audio & music from the highest-energy active local racer
  raceAudio.updateContinuous(maxSpeedRatio, anyBoosting, anyDrifting, maxDriftTier, anyDriving)
  gameMusic.updateGameplayState({
    speedRatio: anyDriving ? maxSpeedRatio : 0,
    isBoosting: anyBoosting,
    isDrifting: anyDrifting,
    driftTier: maxDriftTier,
    isFinalLap: anyFinalLap,
    offroad: false
  })

  // Check race completion (all finished OR 16s grace timer after 1st finisher)
  if (!raceCompletedEmitted) {
    const allFinished = racers.every(r => r.raceFinished)
    if (allFinished) {
      finalizeLocalRace()
    } else if (firstFinisherPerfMs !== null) {
      const rem = Math.max(0, FINISH_TIMEOUT_MS - (nowMs - firstFinisherPerfMs))
      if (rem <= 0) {
        finalizeLocalRace()
      } else if (nowMs - lastHudEmit > 50) {
        emit('finishCountdown', rem)
      }
    }
  }

  // Emit per-player HUD states at ~25Hz
  if (nowMs - lastHudEmit > 40) {
    const positions = computeAllPositions()
    const totalCheckpoints = Math.max(1, cps.length - 1)
    emit('hudsUpdate', racers.map(r => ({
      playerId: r.config.id,
      slotIndex: r.config.slotIndex,
      name: r.config.name,
      lap: r.currentLap,
      totalLaps,
      checkpointIndex: r.passedCheckpoints.size,
      totalCheckpoints,
      surface: r.lastActiveSurface,
      boostActive: r.boostRemaining > 0,
      heldItem: r.heldItem,
      statusBanner: r.statusBanner,
      speedKmh: r.speedKmh,
      speedRatio: r.speedRatio,
      driftDir: r.motion.driftDir,
      driftTier: r.motion.driftTier,
      driftCharge: r.motion.driftDir !== 0 ? Math.min(1, (r.motion.driftTier ?? 0) / 3 + 0.22) : 0,
      boostIntensity: r.lastBoostIntensity,
      impactFlash: r.impactFlash,
      position: positions.get(r.config.id) ?? 1,
      totalRacers: racers.length,
      bestLapMs: r.bestLapMs,
      finished: r.raceFinished,
      finishTimeMs: r.finishTimeMs
    })))
    lastHudEmit = nowMs
  }
}, -1)

// 2. Post-physics step: update all N independent follow cameras with wall occlusion & dynamic FOV
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  shakeClock += dt
  const rapierCtx = getRapierCameraContext()

  for (const r of racers) {
    const rawBody = r.body
    if (!rawBody) continue

    const pos = rawBody.translation()
    const rot = rawBody.rotation()
    const vel = rawBody.linvel()

    carPosition.set(pos.x, pos.y, pos.z)
    carQuaternion.set(rot.x, rot.y, rot.z, rot.w)
    forwardVector.set(0, 0, -1).applyQuaternion(carQuaternion).normalize()
    rightVector.set(1, 0, 0).applyQuaternion(carQuaternion).normalize()

    const forwardSpeed
      = vel.x * forwardVector.x
        + vel.y * forwardVector.y
        + vel.z * forwardVector.z
    const steerInput = props.canDrive && !r.raceFinished ? r.controller.getSteerInput() : 0
    r.motion.speed = forwardSpeed
    r.motion.steer = steerInput

    const car = getCarForPlayer(r.config)
    const maxBaseSpeed = car.meta.stats.maxSpeed || 22
    const speedNorm = Math.min(1.5, Math.abs(forwardSpeed) / Math.max(1, maxBaseSpeed))
    const isBoosting = r.boostRemaining > 0
    const driftDir = r.motion.driftDir ?? 0

    const targetDriftSwing = driftDir * 1.1 + steerInput * 0.42 * Math.min(1, speedNorm)
    const targetBoostPullback = isBoosting ? 1.1 : Math.min(0.6, speedNorm * 0.42)
    r.currentDriftSwing += (targetDriftSwing - r.currentDriftSwing) * (1 - Math.exp(-5.5 * dt))
    r.currentBoostPullback += (targetBoostPullback - r.currentBoostPullback) * (1 - Math.exp(-6.5 * dt))

    dynamicCameraOffset.set(
      cameraOffset.x + r.currentDriftSwing,
      cameraOffset.y - (isBoosting ? 0.32 : 0),
      cameraOffset.z + r.currentBoostPullback
    )

    cameraPivot.set(pos.x, pos.y + 1.15, pos.z)
    desiredCameraPos.copy(dynamicCameraOffset).applyQuaternion(carQuaternion).add(carPosition)
    desiredLookAt.copy(lookAtOffset).applyQuaternion(carQuaternion).add(carPosition)

    const wasObstructed = computeSafeCameraTarget(
      carPosition,
      carQuaternion,
      cameraPivot,
      desiredCameraPos,
      solidColliders.value,
      props.course.meshes,
      rapierCtx,
      safeCameraPos
    )

    r.cameraTrauma = Math.max(0, r.cameraTrauma - dt * 2.1)
    const offroadRumble = r.lastActiveSurface === 'offroad' && speedNorm > 0.25
      ? 0.26 * Math.min(1, speedNorm)
      : 0
    const boostRumble = isBoosting ? 0.25 : 0
    const totalTrauma = Math.min(1, Math.max(r.cameraTrauma, offroadRumble, boostRumble))
    const shakeAmt = totalTrauma * totalTrauma

    if (!r.isCameraInitialized) {
      r.currentCameraPos.copy(safeCameraPos)
      r.currentLookAt.copy(desiredLookAt)
      r.isCameraInitialized = true
    } else {
      const currentDist = cameraPivot.distanceTo(r.currentCameraPos)
      const safeDist = cameraPivot.distanceTo(safeCameraPos)
      const posRate = wasObstructed || safeDist < currentDist - 0.05 ? 28 : 8.5
      r.currentCameraPos.lerp(safeCameraPos, 1 - Math.exp(-posRate * dt))
      r.currentLookAt.lerp(desiredLookAt, 1 - Math.exp(-15 * dt))

      const postLerpHit = castCameraSegment(
        cameraPivot,
        r.currentCameraPos,
        solidColliders.value,
        props.course.meshes,
        rapierCtx
      )
      if (postLerpHit) {
        const clampedDist = Math.max(1.15, postLerpHit.distance)
        r.currentCameraPos.sub(cameraPivot).setLength(clampedDist).add(cameraPivot)
      }
    }

    finalCameraPos.copy(r.currentCameraPos)
    finalLookAt.copy(r.currentLookAt)

    if (shakeAmt > 0.001) {
      const posShakeScale = wasObstructed ? 0.06 : 0.24
      const phaseShift = r.config.slotIndex * 1.9
      const shakeX = (Math.sin(shakeClock * 53.7 + phaseShift) * 0.6 + Math.cos(shakeClock * 31.3) * 0.4) * shakeAmt
      const shakeY = (Math.cos(shakeClock * 47.1 + phaseShift) * 0.6 + Math.sin(shakeClock * 23.9) * 0.4) * shakeAmt
      finalCameraPos.addScaledVector(rightVector, shakeX * posShakeScale)
      finalCameraPos.y += shakeY * posShakeScale * 0.8
      finalLookAt.addScaledVector(rightVector, shakeX * 0.45)
      finalLookAt.y += shakeY * 0.34
    }

    r.camera.position.copy(finalCameraPos)
    r.camera.lookAt(finalLookAt)

    const targetRoll = (-steerInput * 0.04 * Math.min(1, speedNorm)) - (driftDir * 0.042)
    r.currentCamRoll += (targetRoll - r.currentCamRoll) * (1 - Math.exp(-8 * dt))
    const shakeRoll = shakeAmt > 0.001 ? Math.sin(shakeClock * 61.3) * shakeAmt * 0.03 : 0
    r.camera.rotateZ(r.currentCamRoll + shakeRoll)

    const baseFov = racers.length === 2 && props.splitLayout2P === 'horizontal' ? 62 : 58
    const targetFov = baseFov + Math.min(1, speedNorm) * 11 + (isBoosting ? 12 : 0) + (driftDir !== 0 ? 2.5 : 0)
    const fovRate = targetFov > r.currentCamFov ? 10 : 5.5
    r.currentCamFov += (targetFov - r.currentCamFov) * (1 - Math.exp(-fovRate * dt))
    if (Math.abs(r.camera.fov - r.currentCamFov) > 0.04) {
      r.camera.fov = r.currentCamFov
      r.camera.updateProjectionMatrix()
    }
  }
}, 1)

const isItemActive = (itemId: string) => {
  const until = itemCooldowns.value[itemId] || 0
  return performance.now() >= until
}
</script>

<template>
  <!-- Default placeholder camera (actual multi-camera rendering is driven by our splitscreen render pass) -->
  <TresPerspectiveCamera
    :position="[0, 12, 20]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />
  <TresDirectionalLight
    :position="[35, 55, 25]"
    :intensity="1.6"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.58" />

  <!-- 1. Course Visual Meshes -->
  <TresGroup
    v-for="mesh in course.meshes"
    :key="mesh.id"
    :position="mesh.transform.pos"
    :quaternion="mesh.transform.rot"
    :scale="mesh.transform.scale"
  >
    <CourseEditorGltfModel
      v-if="mesh.file && mesh.file.trim().length > 0"
      :src="mesh.file"
      :fallback-color="mesh.color || '#64748b'"
    />
    <TresMesh
      v-else
      cast-shadow
      receive-shadow
    >
      <TresCylinderGeometry
        v-if="mesh.primitive === 'cylinder'"
        :args="[0.5, 0.5, 1, 24]"
      />
      <TresSphereGeometry
        v-else-if="mesh.primitive === 'sphere'"
        :args="[0.5, 24, 24]"
      />
      <TresPlaneGeometry
        v-else-if="mesh.primitive === 'plane'"
        :args="[1, 1]"
      />
      <TresBoxGeometry
        v-else
        :args="[1, 1, 1]"
      />
      <TresMeshStandardMaterial :color="mesh.color || '#64748b'" />
    </TresMesh>
  </TresGroup>

  <!-- 2. Shared Spinning Item Boxes -->
  <template
    v-for="item in course.items"
    :key="item.id"
  >
    <TresGroup
      v-if="isItemActive(item.id)"
      :position="item.transform.pos"
      :scale="item.transform.scale"
    >
      <TresMesh
        :rotation="[itemSpinAngle, itemSpinAngle * 1.3, 0]"
        cast-shadow
      >
        <TresBoxGeometry :args="[1, 1, 1]" />
        <TresMeshStandardMaterial
          color="#ffd60a"
          emissive="#f59e0b"
          :emissive-intensity="0.4"
          transparent
          :opacity="0.9"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- 3. Single Shared Rapier Physics World with All 2-4 Local Karts! -->
  <Physics
    ref="physicsRef"
    :gravity="course.meta.gravity || [0, -9.81, 0]"
    time-step="vary"
  >
    <RigidBody
      v-for="(r, idx) in racers"
      :key="r.config.id"
      :ref="(el) => setBodyRef(idx, el)"
      type="dynamic"
      :position="r.spawn.pos"
      :quaternion="r.spawn.rot"
      :linear-damping="0.5"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      :collider="false"
    >
      <BallCollider
        :args="[getColliderRadiusForPlayer(r.config)]"
        :position="[0, getColliderRadiusForPlayer(r.config), 0]"
        :friction="0"
      />

      <KartModel
        :car="getCarForPlayer(r.config)"
        :avatar="sanitizeAvatarSelection(r.config.avatar)"
        :motion="r.motion"
      />
    </RigidBody>

    <!-- Solid Course Colliders -->
    <CourseCollider
      v-for="col in solidColliders"
      :key="col.id"
      :collider="col"
      @rapier-ready="onRapierReady"
    />
  </Physics>
</template>

<script setup lang="ts">
import { shallowRef, ref, computed, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { Physics, RigidBody, BallCollider } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import { useCarControls } from '~/composables/useCarControls'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGameMusic } from '~/composables/useGameMusic'
import { triggerGamepadRumble } from '~/composables/useGamepad'
import CourseEditorGltfModel from './GltfModel.client.vue'
import CourseCollider from './CourseCollider.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import CarGameRemoteCar from '~/components/CarGame/RemoteCar.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, sanitizeAvatarSelection } from '~/types/avatar'
import type { FaceSoundEvent } from '~/types/avatar'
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
import type {
  RoomPlayer,
  RemotePlayerEntry,
  CarTransformState
} from '~/composables/useMultiplayerSession'

export interface PlaytestHudState {
  lap: number
  totalLaps: number
  checkpointIndex: number
  totalCheckpoints: number
  surface: SurfaceType
  boostActive: boolean
  heldItem: string | null
  statusBanner: string | null
  speedKmh: number
  speedRatio?: number
  driftDir?: -1 | 0 | 1
  driftTier?: 0 | 1 | 2 | 3
  driftCharge?: number
  boostIntensity?: number
  impactFlash?: number
  position?: number
  totalRacers?: number
  bestLapMs?: number | null
  finished?: boolean
}

const props = withDefaults(
  defineProps<{
    course: CourseData
    localPlayer?: RoomPlayer | null
    remotePlayers?: RemotePlayerEntry[]
    localCar?: CarData | null
    carsById?: Record<string, CarData>
    /** Whether the kart is allowed to accelerate/steer (false during 3-2-1 countdown). */
    canDrive?: boolean
    /** When true, finishing the final lap locks in race completion instead of looping back to lap 1. */
    isMultiplayerRace?: boolean
    showTriggerWireframes?: boolean
  }>(),
  {
    localPlayer: null,
    remotePlayers: () => [],
    localCar: null,
    carsById: () => ({}),
    canDrive: true,
    isMultiplayerRace: false,
    showTriggerWireframes: false
  }
)

const emit = defineEmits<{
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'>]
  hudUpdate: [state: PlaytestHudState]
  lapProgress: [payload: { lap: number, checkpoint: number, bestLapMs: number | null }]
  raceFinish: [payload: { timeMs: number, bestLapMs: number | null }]
  faceSound: [payload: { faceId: string, event: FaceSoundEvent }]
}>()

const fallbackCar = createDefaultOfficeChairCar()
const activeCar = computed<CarData>(() => {
  if (props.localCar) return props.localCar
  const kartId = props.localPlayer?.kartId
  if (kartId && props.carsById?.[kartId]) {
    return props.carsById[kartId]!
  }
  return fallbackCar
})

const activeAvatar = computed(() =>
  sanitizeAvatarSelection(props.localPlayer?.avatar ?? DEFAULT_AVATAR)
)

const colliderRadius = computed(() =>
  Math.max(0.45, (activeCar.value.meta.collider.size[1] || 1.3) * 0.45)
)

const carBodyRef = shallowRef<ExposedRigidBody | null>(null)
const cameraRef = shallowRef<THREE.PerspectiveCamera | null>(null)
const physicsRef = shallowRef<Record<string, unknown> | null>(null)
const { drive, getSteerInput, isUseItemPressed } = useCarControls()
const { playFaceSound } = useFaceSounds()
const raceAudio = useRaceAudio()
const gameMusic = useGameMusic()
const localMotion: KartMotion = {
  speed: 0,
  steer: 0,
  accel: 0,
  driftDir: 0,
  driftTier: 0,
  hopOffset: 0,
  boostActive: false,
  impactJolt: 0
}

const triggerFaceSound = (event: FaceSoundEvent) => {
  const faceId = activeAvatar.value.faceId
  playFaceSound(faceId, event)
  emit('faceSound', { faceId, event })
}

const sortedCheckpoints = computed(() => sortCheckpoints(props.course))

const initialSpawnTransform = computed<TransformData>(() => {
  const gridIdx = props.localPlayer?.race?.gridIndex ?? 0
  return getGridTransform(props.course, gridIdx)
})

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

// Item box cooldown map (itemId -> timestamp in ms when it respawns)
const itemCooldowns = ref<Record<string, number>>({})
const itemSpinAngle = ref(0)

// Race & physics state
let currentLap = 1
const passedCheckpoints = new Set<string>()
let lastCheckpointOrder = -1
let lastRespawnTransform: TransformData = initialSpawnTransform.value
let boostRemaining = 0
let boostBonusSpeed = 0
let heldItem: string | null = null
let statusBanner: string | null = null
let statusBannerTimer = 0
let wasUseItemPressed = false
let raceFinished = false
let raceStartPerfMs: number | null = null
let lapStartPerfMs: number | null = null
let bestLapMs: number | null = null

const showBanner = (text: string, duration = 2.0) => {
  statusBanner = text
  statusBannerTimer = duration
}

watch(
  () => props.canDrive,
  (canDriveNow, wasCanDrive) => {
    if (canDriveNow && !wasCanDrive) {
      const now = performance.now()
      raceStartPerfMs = now
      lapStartPerfMs = now
      showBanner('GO!', 1.4)
      raceAudio.playCountdown(true)
      gameMusic.triggerEvent('raceGo')
      addCameraTrauma(0.28)
      triggerFaceSound('raceStart')
      triggerGamepadRumble(180, 0.45, 0.35)
    }
  },
  { immediate: true }
)

function respawnAtLastCheckpoint(rawBody: NonNullable<ExposedRigidBody['instance']>) {
  const t = lastRespawnTransform || initialSpawnTransform.value
  rawBody.setTranslation(
    { x: t.pos[0], y: t.pos[1] + 1.2, z: t.pos[2] },
    true
  )
  rawBody.setRotation(
    { x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] },
    true
  )
  rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
  rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
  boostRemaining = 0
  boostBonusSpeed = 0
  showBanner('Out of Bounds! Respawned at Checkpoint', 2.2)
  triggerFaceSound('respawn')
}

watch(
  [() => carBodyRef.value?.instance, initialSpawnTransform],
  ([rawBody, t]) => {
    if (!rawBody) return
    lastRespawnTransform = t
    rawBody.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.5, z: t.pos[2] }, true)
    rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
    rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
    rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
  },
  { immediate: true }
)

const cameraOffset = new THREE.Vector3(0, 4.85, 9.8)
const lookAtOffset = new THREE.Vector3(0, 1.15, -3.8)
const dynamicCameraOffset = new THREE.Vector3()
const cameraPivot = new THREE.Vector3()
const currentCameraPos = new THREE.Vector3(0, 10, 15)
const currentLookAt = new THREE.Vector3(0, 0, 0)
const desiredCameraPos = new THREE.Vector3()
const safeCameraPos = new THREE.Vector3()
const desiredLookAt = new THREE.Vector3()
const finalCameraPos = new THREE.Vector3()
const finalLookAt = new THREE.Vector3()
const carPosition = new THREE.Vector3()
const carQuaternion = new THREE.Quaternion()
const forwardVector = new THREE.Vector3()
const rightVector = new THREE.Vector3()
let isCameraInitialized = false
let lastSync = 0
let lastHudEmit = 0

// Arcade gamefeel state (dynamic FOV, trauma shake, roll, drift swing, flashes)
let cameraTrauma = 0
let shakeClock = 0
let currentCamFov = 58
let currentCamRoll = 0
let currentDriftSwing = 0
let currentBoostPullback = 0
let impactFlash = 0
let impactJolt = 0
let lastBoostIntensity = 0
let lastActiveSurface: SurfaceType = 'road'
let lastWallImpactAt = 0
let lastWallSoundAt = 0
let lastPlayerCollisionAt = 0
const peerCollisionCooldowns = new Map<string, number>()

function findCollidingPeer(
  localPos: { x: number, y: number, z: number },
  extraMargin = 0.25
): RemotePlayerEntry | null {
  const localR = colliderRadius.value
  for (const peer of activeRemoteRacers.value) {
    const peerCar = props.carsById?.[peer.kartId]
    const peerR = Math.max(0.45, ((peerCar?.meta.collider.size[1] || 1.3) * 0.45))
    const dx = localPos.x - peer.state.x
    const dy = localPos.y - peer.state.y
    const dz = localPos.z - peer.state.z
    const minDist = localR + peerR + extraMargin
    if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= minDist * minDist) {
      return peer
    }
  }
  return null
}

function addCameraTrauma(amount: number) {
  cameraTrauma = Math.min(1, cameraTrauma + amount)
}

function triggerBoostBurst(durationSec: number, bonusSpeed: number, banner: string, audioStrength = 1) {
  boostRemaining = Math.max(boostRemaining, durationSec)
  boostBonusSpeed = Math.max(boostBonusSpeed, bonusSpeed)
  lastBoostIntensity = Math.min(1, Math.max(lastBoostIntensity, 0.7 + bonusSpeed / 30))
  addCameraTrauma(Math.min(0.62, 0.34 + bonusSpeed * 0.015))
  showBanner(banner, Math.max(1.1, durationSec))
  raceAudio.playBoost(audioStrength)
  gameMusic.triggerEvent('boost')
  triggerFaceSound('boost')
  triggerGamepadRumble(Math.round(180 + durationSec * 90), 0.65, 0.5)
}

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

function computeLivePosition(localPos: { x: number, y: number, z: number }): number {
  const cps = sortedCheckpoints.value
  const myScore = computeProgressScore(cps, currentLap, passedCheckpoints.size, localPos)
  let rank = 1
  for (const peer of props.remotePlayers || []) {
    if (peer.status !== 'racing') continue
    if (peer.race?.finished && !raceFinished) {
      rank += 1
      continue
    }
    const peerLap = peer.race?.lap ?? 1
    const peerCp = peer.race?.checkpoint ?? 0
    const peerScore = computeProgressScore(cps, peerLap, peerCp, peer.state)
    if (peerScore > myScore) {
      rank += 1
    }
  }
  return rank
}

const { onBeforeRender } = useLoop()

// 1. Pre-physics step: evaluate course colliders/triggers, items, checkpoints, and drive
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  itemSpinAngle.value += dt * 2.2

  if (statusBannerTimer > 0) {
    statusBannerTimer = Math.max(0, statusBannerTimer - dt)
    if (statusBannerTimer === 0) {
      statusBanner = null
    }
  }

  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const pos = rawBody.translation()

  // Check fall-off or explicit Out-of-Bounds colliders
  if (pos.y < -18) {
    respawnAtLastCheckpoint(rawBody)
    return
  }

  let activeSurface: SurfaceType = 'road'
  let activeSlippiness = 0
  let activeSpeedMult = 1

  for (const col of props.course.colliders) {
    if (!isPointInsideTransform(pos, col.transform, 0.75)) continue

    if (col.outOfBounds || col.physics.surface === 'out_of_bounds') {
      respawnAtLastCheckpoint(rawBody)
      return
    }

    if (col.boost?.enabled) {
      const wasBoosting = boostRemaining > 0
      const padDuration = col.boost.duration || 1.15
      const padBonus = Math.max(10, (col.boost.strength || 34) - 20)
      if (!wasBoosting) {
        triggerBoostBurst(padDuration, padBonus, 'BOOST PAD!', 1.1)
      } else {
        boostRemaining = Math.max(boostRemaining, padDuration)
        boostBonusSpeed = Math.max(boostBonusSpeed, padBonus)
      }
    }

    if (col.physics.surface !== 'road' && col.physics.surface !== 'wall') {
      activeSurface = col.physics.surface
      activeSlippiness = Math.max(activeSlippiness, col.physics.slippiness)
      activeSpeedMult = Math.min(activeSpeedMult, col.physics.speedMultiplier)
    }
  }
  lastActiveSurface = activeSurface

  // Evaluate checkpoints in order
  const nowMs = performance.now()
  const cps = sortedCheckpoints.value
  const totalLaps = Math.max(1, props.course.meta.laps || 3)

  if (!raceFinished) {
    for (const cp of cps) {
      if (!isPointInsideTransform(pos, cp.transform, 1.1)) continue

      if (cp.isFinishLine || cp.order === 0) {
        const requiredCount = Math.max(0, cps.length - 1)
        const hasPassedRequired = requiredCount === 0
          ? lastCheckpointOrder === 0
          : passedCheckpoints.size >= requiredCount

        if (hasPassedRequired && requiredCount > 0) {
          // Record lap time
          if (lapStartPerfMs !== null) {
            const lapDuration = Math.round(nowMs - lapStartPerfMs)
            if (lapDuration > 1500 && (bestLapMs === null || lapDuration < bestLapMs)) {
              bestLapMs = lapDuration
            }
          }
          lapStartPerfMs = nowMs

          passedCheckpoints.clear()
          lastCheckpointOrder = 0
          lastRespawnTransform = cp.transform

          if (currentLap >= totalLaps) {
            if (props.isMultiplayerRace) {
              raceFinished = true
              const totalRaceMs = raceStartPerfMs !== null
                ? Math.max(1000, Math.round(nowMs - raceStartPerfMs))
                : 0
              showBanner('FINISH!', 5.0)
              raceAudio.playFinish()
              gameMusic.triggerEvent('finish')
              triggerFaceSound('finish')
              triggerGamepadRumble(320, 0.55, 0.45)
              emit('raceFinish', { timeMs: totalRaceMs, bestLapMs })
            } else {
              showBanner('FINISH!', 4.0)
              raceAudio.playFinish()
              gameMusic.triggerEvent('finish')
              triggerFaceSound('finish')
              triggerGamepadRumble(280, 0.5, 0.4)
              currentLap = 1
            }
          } else {
            currentLap += 1
            if (currentLap === totalLaps) {
              showBanner(`FINAL LAP! (${currentLap} / ${totalLaps})`, 2.8)
              raceAudio.playLap(true)
              gameMusic.triggerEvent('finalLap')
              triggerFaceSound('finalLap')
            } else {
              showBanner(`Lap ${currentLap} / ${totalLaps}`, 2.5)
              raceAudio.playLap(false)
              gameMusic.triggerEvent('lap')
              triggerFaceSound('lap')
            }
            emit('lapProgress', {
              lap: currentLap,
              checkpoint: 0,
              bestLapMs
            })
          }
        } else if (lastCheckpointOrder === -1) {
          lastCheckpointOrder = 0
          lastRespawnTransform = cp.transform
          if (lapStartPerfMs === null) {
            lapStartPerfMs = nowMs
          }
        }
      } else {
        if (!passedCheckpoints.has(cp.id)) {
          passedCheckpoints.add(cp.id)
          lastCheckpointOrder = cp.order
          lastRespawnTransform = cp.transform
          showBanner(`Checkpoint ${passedCheckpoints.size}/${Math.max(1, cps.length - 1)}`, 1.4)
          emit('lapProgress', {
            lap: currentLap,
            checkpoint: passedCheckpoints.size,
            bestLapMs
          })
        }
      }
    }
  }

  // Evaluate Item Box pickups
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
      if (!heldItem) {
        heldItem = 'Mushroom Boost'
        showBanner('Got Mushroom! Press E / Shift / LB to Boost', 2.5)
        raceAudio.playItemPickup()
        gameMusic.triggerEvent('item')
        triggerFaceSound('itemPickup')
        triggerGamepadRumble(110, 0.3, 0.15)
      }
    }
  }

  // Use held item on keyboard (E / Shift) or Xbox controller (LB / X)
  const useItemPressed = isUseItemPressed()
  if (useItemPressed && !wasUseItemPressed && heldItem && props.canDrive && !raceFinished) {
    heldItem = null
    triggerBoostBurst(1.45, 16, 'MUSHROOM BOOST!', 1.25)
  }
  wasUseItemPressed = useItemPressed

  if (boostRemaining > 0) {
    boostRemaining = Math.max(0, boostRemaining - dt)
    if (boostRemaining === 0) {
      boostBonusSpeed = 0
    }
  }

  const stats = activeCar.value.meta.stats
  const maxBaseSpeed = stats.maxSpeed || 22
  const telemetry = drive(rawBody, delta, {
    speedMultiplier: activeSpeedMult,
    slippiness: activeSlippiness,
    boostBonusSpeed: boostRemaining > 0 ? boostBonusSpeed : 0,
    maxSpeed: maxBaseSpeed,
    acceleration: stats.acceleration || 32,
    turnSpeed: stats.turnSpeed || 2.8,
    inputEnabled: props.canDrive && !raceFinished
  })

  // React to hop, drift tier-ups, mini-turbo releases, and wall impacts
  if (telemetry.hopTriggered) {
    raceAudio.playHop()
    triggerGamepadRumble(55, 0.2, 0.08)
  }
  if (telemetry.hopLanded) {
    addCameraTrauma(0.14)
  }
  if (telemetry.driftTierUp > 0) {
    raceAudio.playDriftTierUp(telemetry.driftTierUp)
    triggerGamepadRumble(75, 0.25 + telemetry.driftTierUp * 0.1, 0.15)
  }
  if (telemetry.miniTurboTriggered === 1) {
    triggerBoostBurst(0.65, 8.5, 'MINI-TURBO!', 0.85)
  } else if (telemetry.miniTurboTriggered === 2) {
    triggerBoostBurst(1.05, 12.5, 'SUPER MINI-TURBO!', 1.1)
  } else if (telemetry.miniTurboTriggered === 3) {
    triggerBoostBurst(1.5, 16.5, 'ULTRA TURBO!', 1.35)
  }
  // Detect player-to-player collision vs wall/obstacle collision
  const directHitPeer = props.canDrive && !raceFinished
    ? findCollidingPeer(pos, 0.22)
    : null
  const impactPeer = telemetry.impactIntensity > 0
    ? (directHitPeer ?? findCollidingPeer(pos, 0.65))
    : null

  if (impactPeer) {
    const intensity = Math.max(0.45, telemetry.impactIntensity)
    addCameraTrauma(0.32 + intensity * 0.48)
    impactFlash = Math.min(1, Math.max(impactFlash, 0.4 + intensity * 0.5))
    impactJolt = Math.min(1, Math.max(impactJolt, 0.45 + intensity * 0.5))
    raceAudio.playPlayerBump(intensity)
    gameMusic.triggerEvent('bump')
    triggerGamepadRumble(
      Math.round(110 + intensity * 120),
      0.4 + intensity * 0.45,
      0.45 + intensity * 0.45
    )
    if (nowMs - lastPlayerCollisionAt > 900) {
      triggerFaceSound('playerCollision')
      lastPlayerCollisionAt = nowMs
      peerCollisionCooldowns.set(impactPeer.id, nowMs + 1100)
    }
  } else if (directHitPeer) {
    const peerCooldownUntil = peerCollisionCooldowns.get(directHitPeer.id) ?? 0
    if (nowMs >= peerCooldownUntil) {
      peerCollisionCooldowns.set(directHitPeer.id, nowMs + 1100)
      addCameraTrauma(0.26)
      impactJolt = Math.min(1, Math.max(impactJolt, 0.42))
      raceAudio.playPlayerBump(0.55)
      gameMusic.triggerEvent('bump')
      triggerGamepadRumble(110, 0.35, 0.32)
      if (nowMs - lastPlayerCollisionAt > 900) {
        triggerFaceSound('playerCollision')
        lastPlayerCollisionAt = nowMs
      }
    }
  } else if (telemetry.impactIntensity > 0) {
    if (nowMs - lastWallImpactAt > 360) {
      lastWallImpactAt = nowMs
      addCameraTrauma(0.35 + telemetry.impactIntensity * 0.55)
      impactFlash = Math.min(1, Math.max(impactFlash, 0.45 + telemetry.impactIntensity * 0.55))
      impactJolt = Math.min(1, Math.max(impactJolt, 0.5 + telemetry.impactIntensity * 0.5))
      raceAudio.playImpact(telemetry.impactIntensity)
      gameMusic.triggerEvent('impact')
      triggerGamepadRumble(
        Math.round(120 + telemetry.impactIntensity * 140),
        0.35 + telemetry.impactIntensity * 0.5,
        0.5 + telemetry.impactIntensity * 0.5
      )
      if (nowMs - lastWallSoundAt > 1250) {
        triggerFaceSound('wallCollision')
        lastWallSoundAt = nowMs
      }
    }
  }

  // Decay flashes & update continuous kart motion + audio
  impactFlash = Math.max(0, impactFlash - dt * 3.8)
  impactJolt = Math.max(0, impactJolt - dt * 4.5)
  lastBoostIntensity = boostRemaining > 0
    ? Math.min(1, lastBoostIntensity + dt * 5)
    : Math.max(0, lastBoostIntensity - dt * 3.5)

  localMotion.accel = telemetry.accelFactor
  localMotion.driftDir = telemetry.driftDir
  localMotion.driftTier = telemetry.driftTier
  localMotion.hopOffset = telemetry.hopOffset
  localMotion.boostActive = boostRemaining > 0
  localMotion.impactJolt = impactJolt

  const horizSpeed = Math.hypot(rawBody.linvel().x, rawBody.linvel().z)
  const speedRatio = horizSpeed / Math.max(1, maxBaseSpeed)
  raceAudio.updateContinuous(
    speedRatio,
    boostRemaining > 0,
    telemetry.driftDir !== 0,
    telemetry.driftTier,
    props.canDrive && !raceFinished
  )
  gameMusic.updateGameplayState({
    speedRatio: props.canDrive && !raceFinished ? speedRatio : 0,
    isBoosting: boostRemaining > 0,
    isDrifting: telemetry.driftDir !== 0,
    driftTier: telemetry.driftTier,
    isFinalLap: totalLaps > 1 && currentLap >= totalLaps,
    offroad: activeSurface === 'offroad'
  })

  if (nowMs - lastHudEmit > 40) {
    const speedKmh = Math.round(horizSpeed * 3.6)
    const racingPeersCount = (props.remotePlayers || []).filter(p => p.status === 'racing').length
    emit('hudUpdate', {
      lap: currentLap,
      totalLaps,
      checkpointIndex: passedCheckpoints.size,
      totalCheckpoints: Math.max(1, cps.length - 1),
      surface: activeSurface,
      boostActive: boostRemaining > 0,
      heldItem,
      statusBanner,
      speedKmh,
      speedRatio,
      driftDir: telemetry.driftDir,
      driftTier: telemetry.driftTier,
      driftCharge: telemetry.driftCharge,
      boostIntensity: lastBoostIntensity,
      impactFlash,
      position: computeLivePosition(pos),
      totalRacers: racingPeersCount + 1,
      bestLapMs,
      finished: raceFinished
    })
    lastHudEmit = nowMs
  }
}, -1)

// 2. Post-physics step: dynamic follow camera (FOV, shake, roll, drift swing), wheel motion & network sync
onBeforeRender(({ delta, camera }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  shakeClock += dt

  const pos = rawBody.translation()
  const rot = rawBody.rotation()
  const vel = rawBody.linvel()
  const ang = rawBody.angvel()

  carPosition.set(pos.x, pos.y, pos.z)
  carQuaternion.set(rot.x, rot.y, rot.z, rot.w)
  forwardVector.set(0, 0, -1).applyQuaternion(carQuaternion).normalize()
  rightVector.set(1, 0, 0).applyQuaternion(carQuaternion).normalize()

  const forwardSpeed
    = vel.x * forwardVector.x
      + vel.y * forwardVector.y
      + vel.z * forwardVector.z
  const steerInput = props.canDrive && !raceFinished ? getSteerInput() : 0
  localMotion.speed = forwardSpeed
  localMotion.steer = steerInput

  const maxBaseSpeed = activeCar.value.meta.stats.maxSpeed || 22
  const speedNorm = Math.min(1.5, Math.abs(forwardSpeed) / Math.max(1, maxBaseSpeed))
  const isBoosting = boostRemaining > 0
  const driftDir = localMotion.driftDir ?? 0

  // Smooth drift swing (camera peeks outside the apex) + boost pullback
  const targetDriftSwing = driftDir * 1.15 + steerInput * 0.45 * Math.min(1, speedNorm)
  const targetBoostPullback = isBoosting ? 1.15 : Math.min(0.65, speedNorm * 0.45)
  currentDriftSwing += (targetDriftSwing - currentDriftSwing) * (1 - Math.exp(-5.5 * dt))
  currentBoostPullback += (targetBoostPullback - currentBoostPullback) * (1 - Math.exp(-6.5 * dt))

  dynamicCameraOffset.set(
    cameraOffset.x + currentDriftSwing,
    cameraOffset.y - (isBoosting ? 0.35 : 0),
    cameraOffset.z + currentBoostPullback
  )

  cameraPivot.set(pos.x, pos.y + 1.15, pos.z)
  desiredCameraPos.copy(dynamicCameraOffset).applyQuaternion(carQuaternion).add(carPosition)
  desiredLookAt.copy(lookAtOffset).applyQuaternion(carQuaternion).add(carPosition)

  const rapierCtx = getRapierCameraContext()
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

  // Decay trauma & add sustained rumble on boost or rough offroad surfaces
  cameraTrauma = Math.max(0, cameraTrauma - dt * 2.1)
  const offroadRumble = lastActiveSurface === 'offroad' && speedNorm > 0.25
    ? 0.28 * Math.min(1, speedNorm)
    : 0
  const boostRumble = isBoosting ? 0.28 : 0
  const highSpeedRumble = speedNorm > 0.85 ? (speedNorm - 0.85) * 0.14 : 0
  const totalTrauma = Math.min(1, Math.max(cameraTrauma, offroadRumble, boostRumble, highSpeedRumble))
  const shakeAmt = totalTrauma * totalTrauma

  const activeCamera = cameraRef.value ?? camera.value
  if (activeCamera) {
    if (!isCameraInitialized) {
      currentCameraPos.copy(safeCameraPos)
      currentLookAt.copy(desiredLookAt)
      isCameraInitialized = true
    } else {
      const currentDist = cameraPivot.distanceTo(currentCameraPos)
      const safeDist = cameraPivot.distanceTo(safeCameraPos)
      // Pull in rapidly when entering a tunnel or approaching a wall; ease out smoothly when clear
      const posRate = wasObstructed || safeDist < currentDist - 0.05 ? 28 : 8
      const posSmoothing = 1 - Math.exp(-posRate * dt)
      const lookSmoothing = 1 - Math.exp(-15 * dt)
      currentCameraPos.lerp(safeCameraPos, posSmoothing)
      currentLookAt.lerp(desiredLookAt, lookSmoothing)

      // Final hard segment clamp so corner interpolation inside a tunnel never clips outside walls
      const postLerpHit = castCameraSegment(
        cameraPivot,
        currentCameraPos,
        solidColliders.value,
        props.course.meshes,
        rapierCtx
      )
      if (postLerpHit) {
        const clampedDist = Math.max(1.15, postLerpHit.distance)
        currentCameraPos.sub(cameraPivot).setLength(clampedDist).add(cameraPivot)
      }
    }

    // Apply procedural trauma camera shake (clamped safely when obstructed so walls never clip)
    finalCameraPos.copy(currentCameraPos)
    finalLookAt.copy(currentLookAt)

    if (shakeAmt > 0.001) {
      const posShakeScale = wasObstructed ? 0.06 : 0.26
      const shakeX = (Math.sin(shakeClock * 53.7) * 0.6 + Math.cos(shakeClock * 31.3) * 0.4) * shakeAmt
      const shakeY = (Math.cos(shakeClock * 47.1) * 0.6 + Math.sin(shakeClock * 23.9) * 0.4) * shakeAmt
      finalCameraPos.addScaledVector(rightVector, shakeX * posShakeScale)
      finalCameraPos.y += shakeY * posShakeScale * 0.8
      finalLookAt.addScaledVector(rightVector, shakeX * 0.48)
      finalLookAt.y += shakeY * 0.36
    }

    activeCamera.position.copy(finalCameraPos)
    activeCamera.lookAt(finalLookAt)

    // Dynamic Dutch-tilt camera roll into turns and drifts + micro shake roll
    const targetRoll = (-steerInput * 0.042 * Math.min(1, speedNorm)) - (driftDir * 0.045)
    currentCamRoll += (targetRoll - currentCamRoll) * (1 - Math.exp(-8 * dt))
    const shakeRoll = shakeAmt > 0.001 ? Math.sin(shakeClock * 61.3) * shakeAmt * 0.032 : 0
    activeCamera.rotateZ(currentCamRoll + shakeRoll)

    // Dynamic Speed & Boost FOV
    const targetFov = 58 + Math.min(1, speedNorm) * 11 + (isBoosting ? 13 : 0) + (driftDir !== 0 ? 2.5 : 0)
    const fovRate = targetFov > currentCamFov ? 10 : 5.5
    currentCamFov += (targetFov - currentCamFov) * (1 - Math.exp(-fovRate * dt))
    if ('fov' in activeCamera && typeof activeCamera.fov === 'number') {
      if (Math.abs(activeCamera.fov - currentCamFov) > 0.03) {
        activeCamera.fov = currentCamFov
        activeCamera.updateProjectionMatrix()
      }
    }
  }

  const now = performance.now()
  if (now - lastSync > 33) {
    emit('syncTransform', {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      qx: rot.x,
      qy: rot.y,
      qz: rot.z,
      qw: rot.w,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      angY: ang.y,
      steer: steerInput
    })
    lastSync = now
  }
}, 1)

const isItemActive = (itemId: string) => {
  const until = itemCooldowns.value[itemId] || 0
  return performance.now() >= until
}

const activeRemoteRacers = computed(() =>
  (props.remotePlayers || []).filter(p => p.status !== 'waiting')
)
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 12, 20]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />
  <TresDirectionalLight
    :position="[35, 55, 25]"
    :intensity="1.6"
    cast-shadow
  />
  <TresAmbientLight :intensity="0.55" />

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

  <!-- 2. Spinning Item Boxes -->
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
          color="#f59e0b"
          emissive="#f59e0b"
          :emissive-intensity="0.35"
          transparent
          :opacity="0.88"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <!-- Optional Checkpoint Gate Visuals during Playtest -->
  <template v-if="showTriggerWireframes">
    <TresGroup
      v-for="cp in course.checkpoints"
      :key="cp.id"
      :position="cp.transform.pos"
      :quaternion="cp.transform.rot"
      :scale="cp.transform.scale"
    >
      <TresMesh>
        <TresBoxGeometry :args="[1, 1, 1]" />
        <TresMeshBasicMaterial
          :color="cp.isFinishLine ? '#10b981' : '#3b82f6'"
          wireframe
          transparent
          :opacity="0.35"
        />
      </TresMesh>
    </TresGroup>
  </template>

  <Physics
    ref="physicsRef"
    :gravity="course.meta.gravity || [0, -9.81, 0]"
    time-step="vary"
  >
    <!-- Local Player Kart + Avatar -->
    <RigidBody
      ref="carBodyRef"
      type="dynamic"
      :position="initialSpawnTransform.pos"
      :quaternion="initialSpawnTransform.rot"
      :linear-damping="0.5"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      :collider="false"
    >
      <!-- Explicit sphere collider whose bottom touches y = 0 (aligned flush with kart wheels) -->
      <BallCollider
        :args="[colliderRadius]"
        :position="[0, colliderRadius, 0]"
        :friction="0"
      />

      <KartModel
        :car="activeCar"
        :avatar="activeAvatar"
        :motion="localMotion"
      />
    </RigidBody>

    <!-- Remote Players' Karts + Avatars -->
    <CarGameRemoteCar
      v-for="peer in activeRemoteRacers"
      :key="peer.id"
      :player="peer"
      :car="carsById?.[peer.kartId] || null"
    />

    <!-- Solid Course Colliders (supports rotated boxes, spheres, cylinders, capsules & GLTF trimeshes) -->
    <CourseCollider
      v-for="col in solidColliders"
      :key="col.id"
      :collider="col"
      :show-wireframe="showTriggerWireframes"
      @rapier-ready="onRapierReady"
    />
  </Physics>
</template>

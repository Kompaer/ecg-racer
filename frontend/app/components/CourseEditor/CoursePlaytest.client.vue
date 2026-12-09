<script setup lang="ts">
import { shallowRef, ref, computed, watch } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import KartBallCollider from '~/components/Kart/KartBallCollider.client.vue'
import { useCarControls } from '~/composables/useCarControls'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGameMusic } from '~/composables/useGameMusic'
import { useAchievements } from '~/composables/useAchievements'
import { triggerGamepadRumble } from '~/composables/useGamepad'
import CourseEditorGltfModel from './GltfModel.client.vue'
import CourseCollider from './CourseCollider.client.vue'
import CampusItemBox from './CampusItemBox.client.vue'
import CourseEnvironment from './CourseEnvironment.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import CarGameRemoteCar from '~/components/CarGame/RemoteCar.client.vue'
import GhostCar from '~/components/CarGame/GhostCar.client.vue'
import VrTeleportBeam3D from '~/components/Race/VrTeleportBeam3D.client.vue'
import FantaBottleHazard3D from '~/components/Race/FantaBottleHazard3D.client.vue'
import type { MinimapRacerMarker } from '~/components/Race/RaceMinimap.client.vue'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { DEFAULT_AVATAR, getSuitCombo, sanitizeAvatarSelection } from '~/types/avatar'
import type { FaceSoundEvent } from '~/types/avatar'
import {
  ITEM_DEFINITIONS,
  createEmptyItemEffects,
  formatRaceEventMessage,
  getProjectorCaptions,
  getSpeedClassConfig,
  pickOvertakeLine,
  rollRandomItem
} from '~/types/items'
import type {
  ActiveItemEffectsState,
  ItemId,
  RaceFeedEvent,
  RaceSpeedClass,
  TrackHazardEntry,
  VrTeleportBeamEffect
} from '~/types/items'
import { sampleGhostAtTime } from '~/types/ghost'
import type { GhostFrame, GhostRecording } from '~/types/ghost'
import {
  computeProgressScore,
  getGridTransform,
  isPointInsideTransform,
  sortCheckpoints
} from '~/utils/raceMath'
import { castCameraSegment, warmCustomMeshColliders } from '~/utils/cameraCollision'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import { resolveGroundedFloorY } from '~/utils/aiBotDriver'
import {
  createFollowCameraState,
  resolveRapierCameraContext,
  updateArcadeFollowCamera
} from '~/utils/followCamera'
import type {
  CourseData,
  TransformData,
  SurfaceType
} from '~/types/course'
import type {
  RoomPlayer,
  RemotePlayerEntry,
  CarTransformState,
  IncomingItemEffect,
  IncomingVrTeleportSwap
} from '~/composables/useMultiplayerSession'
import AiBotKarts from '~/components/Race/AiBotKarts.client.vue'
import type { AiBotConfig, AiBotSnapshotEntry, BotUseItemPayload } from '~/components/Race/AiBotKarts.client.vue'
import { resolveChaosModifiers } from '~/types/gameModes'
import type {
  ChaosRuleId,
  GameModeId,
  KlausuraufsichtTriggerPayload,
  MmsKlausurState
} from '~/types/gameModes'

export interface PlaytestHudState {
  lap: number
  totalLaps: number
  checkpointIndex: number
  totalCheckpoints: number
  surface: SurfaceType
  boostActive: boolean
  heldItem: string | null
  heldItemId?: ItemId | null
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
  itemEffects?: ActiveItemEffectsState
  posX?: number
  posZ?: number
  minimapRacers?: MinimapRacerMarker[]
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
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    gameMode?: GameModeId
    chaosRules?: ChaosRuleId[]
    aiBots?: AiBotConfig[]
    mmsState?: MmsKlausurState | null
    ghostRecording?: GhostRecording | null
    showGhost?: boolean
    showTriggerWireframes?: boolean
  }>(),
  {
    localPlayer: null,
    remotePlayers: () => [],
    localCar: null,
    carsById: () => ({}),
    canDrive: true,
    isMultiplayerRace: false,
    speedClass: '100cc',
    mirrored: false,
    gameMode: 'grand_prix',
    chaosRules: () => [],
    aiBots: () => [],
    mmsState: null,
    ghostRecording: null,
    showGhost: false,
    showTriggerWireframes: false
  }
)

const emit = defineEmits<{
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'>]
  hudUpdate: [state: PlaytestHudState]
  lapProgress: [payload: { lap: number, checkpoint: number, bestLapMs: number | null }]
  raceFinish: [payload: { timeMs: number, bestLapMs: number | null, ghostFrames: GhostFrame[] }]
  faceSound: [payload: { faceId: string, event: FaceSoundEvent }]
  useItem: [payload: {
    playerId?: string
    item: ItemId
    targetId?: string
    isSelfFirst?: boolean
    pos?: [number, number, number]
    rotY?: number
    hazardId?: string
  }]
  hazardHit: [hazardId: string]
  rammbockHit: [payload: { playerId?: string, targetId: string, impulseX: number, impulseY: number, impulseZ: number }]
  raceEvent: [event: Omit<RaceFeedEvent, 'createdAt'>]
  mmsTagPass: [payload: { fromId: string, toId: string }]
  botSyncTransform: [payload: Omit<CarTransformState, 'timestamp'> & { playerId: string }]
  botLapProgress: [payload: { playerId: string, lap: number, checkpoint: number, bestLapMs: number | null }]
  botPlayerFinish: [payload: { playerId: string, timeMs: number, bestLapMs: number | null }]
}>()

const chaosMods = computed(() => resolveChaosModifiers(props.chaosRules))
const effectiveGravity = computed<[number, number, number]>(() => {
  const base = props.course.meta.gravity || [0, -9.81, 0]
  return [base[0], base[1] * chaosMods.value.gravityMultiplier, base[2]]
})

const aiBotsRef = ref<InstanceType<typeof AiBotKarts> | null>(null)
const botSnapshots = ref<AiBotSnapshotEntry[]>([])
const racerPositionsForBots = ref<Array<{ id: string, x: number, y: number, z: number, progressScore: number }>>([])
let eduroamLagTickTimer = 0
let kaffeeSpamCooldown = 0
let lastMmsPassEmitMs = 0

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
const { drive, getSteerInput, isUseItemPressed, isUnstuckPressed } = useCarControls()
const { playFaceSound } = useFaceSounds()
const raceAudio = useRaceAudio()
const gameMusic = useGameMusic()
const achievements = useAchievements()
achievements.resetRunClean()
let kaffeeSpamsThisBurst = 0
const getRoundParticipantCount = () =>
  1 + (props.remotePlayers || []).filter(p => p.status === 'racing').length + props.aiBots.length
const localMotion: KartMotion = {
  speed: 0,
  steer: 0,
  accel: 0,
  driftDir: 0,
  driftTier: 0,
  hopOffset: 0,
  boostActive: false,
  shieldActive: false,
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
const activeVrBeams = ref<VrTeleportBeamEffect[]>([])
const activeTrackHazards = ref<TrackHazardEntry[]>([])
const MAX_TRACK_HAZARDS = 14
const SPIN_OUT_DURATION_SEC = 1.15

// Race & physics state
let currentLap = 1
const passedCheckpoints = new Set<string>()
let lastCheckpointOrder = -1
let lastRespawnTransform: TransformData = initialSpawnTransform.value
let boostRemaining = 0
let boostBonusSpeed = 0
let spinOutRemaining = 0
let heldItemId: ItemId | null = null
let statusBanner: string | null = null
let statusBannerTimer = 0
let wasUseItemPressed = false
let wasUnstuckPressed = false
let unstuckCooldown = 0
let raceFinished = false
let raceStartPerfMs: number | null = null
let lapStartPerfMs: number | null = null
let bestLapMs: number | null = null
const itemEffects: ActiveItemEffectsState = createEmptyItemEffects()

// Track solid course collider readiness so karts NEVER fall through the floor before GLB trimeshes finish building!
const readySolidColliderIds = ref<Set<string>>(new Set())
const allSolidCollidersReady = computed(() => {
  const cols = solidColliders.value
  if (cols.length === 0) return true
  const ready = readySolidColliderIds.value
  return cols.every(c => ready.has(c.id))
})
let spawnGroundedOnce = false

function onSolidColliderReady(colliderId: string) {
  if (!readySolidColliderIds.value.has(colliderId)) {
    const next = new Set(readySolidColliderIds.value)
    next.add(colliderId)
    readySolidColliderIds.value = next
  }
}

function getSafeFloorYForTransform(t: TransformData): number {
  const boxBottomY = t.pos[1] - Math.max(0, (Math.abs(t.scale?.[1] ?? 1) - 1) * 0.5)
  const rapierCtx = resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
  return resolveGroundedFloorY(
    t.pos[0],
    boxBottomY,
    t.pos[2],
    solidColliders.value,
    props.course.meshes,
    rapierCtx ?? undefined
  )
}

function snapBodyToTransform(rawBody: NonNullable<ExposedRigidBody['instance']>, t: TransformData, extraY = 0.16) {
  const floorY = allSolidCollidersReady.value
    ? getSafeFloorYForTransform(t)
    : t.pos[1]
  rawBody.setTranslation(
    { x: t.pos[0], y: floorY + extraY, z: t.pos[2] },
    true
  )
  rawBody.setRotation(
    { x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] },
    true
  )
  rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
  rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
}

// Ghost recording frames (sampled at ~15Hz)
const recordedGhostFrames: GhostFrame[] = []
let lastGhostSampleMs = 0

// Overtake tracking
const wasBehindPeerIds = new Set<string>()
const overtakeCooldowns = new Map<string, number>()

const showBanner = (text: string, duration = 2.0) => {
  statusBanner = text
  statusBannerTimer = duration
}

function addVrBeam(from: [number, number, number], to: [number, number, number], id?: string) {
  const beam: VrTeleportBeamEffect = {
    id: id || `vr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    from,
    to,
    createdAtMs: performance.now(),
    durationMs: 1450
  }
  activeVrBeams.value = [...activeVrBeams.value, beam]
}

function getGhostElapsedMs(): number {
  if (raceStartPerfMs === null || !props.canDrive) return 0
  return Math.max(0, performance.now() - raceStartPerfMs)
}

watch(
  () => props.canDrive,
  (canDriveNow, wasCanDrive) => {
    if (canDriveNow && !wasCanDrive) {
      const now = performance.now()
      raceStartPerfMs = now
      lapStartPerfMs = now
      recordedGhostFrames.length = 0
      lastGhostSampleMs = 0
      wasBehindPeerIds.clear()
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

function respawnAtLastCheckpoint(
  rawBody: NonNullable<ExposedRigidBody['instance']>,
  bannerText = 'Out of Bounds! Respawned at Checkpoint'
) {
  const t = lastRespawnTransform || initialSpawnTransform.value
  snapBodyToTransform(rawBody, t, 0.28)
  boostRemaining = 0
  boostBonusSpeed = 0
  spinOutRemaining = 0
  showBanner(bannerText, 2.0)
  triggerFaceSound('respawn')
}

watch(
  [() => carBodyRef.value?.instance, initialSpawnTransform, allSolidCollidersReady],
  ([rawBody, t, ready]) => {
    if (!rawBody) return
    lastRespawnTransform = t
    if (ready) {
      snapBodyToTransform(rawBody, t, 0.14)
      spawnGroundedOnce = true
    } else {
      rawBody.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.35, z: t.pos[2] }, true)
      rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
      rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
      spawnGroundedOnce = false
    }
  },
  { immediate: true }
)

const camState = createFollowCameraState([0, 10, 15], [0, 0, 0], 58)
let lastSync = 0
let lastHudEmit = 0
let shakeClock = 0
let impactFlash = 0
let impactJolt = 0
let lastBoostIntensity = 0
let lastActiveSurface: SurfaceType = 'road'
let lastWallImpactAt = 0
let lastWallSoundAt = 0
let lastPlayerCollisionAt = 0
const peerCollisionCooldowns = new Map<string, number>()

const activeRemoteRacers = computed(() =>
  (props.remotePlayers || []).filter(p => p.status !== 'waiting')
)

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
  camState.trauma = Math.min(1, camState.trauma + amount)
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

interface RankedPeerEntry {
  id: string
  name: string
  score: number
  finished: boolean
  isSelf: boolean
  peer?: RemotePlayerEntry
}

function getRankedStandings(localPos: { x: number, y: number, z: number }): RankedPeerEntry[] {
  const cps = sortedCheckpoints.value
  const myScore = computeProgressScore(cps, currentLap, passedCheckpoints.size, localPos)
  const list: RankedPeerEntry[] = [
    {
      id: props.localPlayer?.id || 'local',
      name: props.localPlayer?.name || 'Driver',
      score: myScore,
      finished: raceFinished,
      isSelf: true
    }
  ]

  for (const peer of props.remotePlayers || []) {
    if (peer.status !== 'racing') continue
    const peerLap = peer.race?.lap ?? 1
    const peerCp = peer.race?.checkpoint ?? 0
    list.push({
      id: peer.id,
      name: peer.name,
      score: computeProgressScore(cps, peerLap, peerCp, peer.state),
      finished: Boolean(peer.race?.finished),
      isSelf: false,
      peer
    })
  }

  for (const bot of botSnapshots.value) {
    list.push({
      id: bot.id,
      name: bot.name,
      score: bot.progressScore,
      finished: bot.finished,
      isSelf: false
    })
  }

  list.sort((a, b) => {
    if (a.finished && !b.finished) return -1
    if (!a.finished && b.finished) return 1
    return b.score - a.score
  })
  return list
}

function computeLivePosition(localPos: { x: number, y: number, z: number }): number {
  const standings = getRankedStandings(localPos)
  const idx = standings.findIndex(s => s.isSelf)
  return idx >= 0 ? idx + 1 : 1
}

/** Handles incoming online attacks (Overhead-Projektor blind, Klausuren-Stapel, Rammbock knockback). */
function applyIncomingItemEffect(eff: IncomingItemEffect) {
  const myId = props.localPlayer?.id
  if (eff.kind === 'overhead_projector') {
    if (myId && eff.attackerId === myId) return
    const dur = eff.durationSec || 3.4
    itemEffects.projectorBlindDuration = dur
    itemEffects.projectorBlindRemaining = dur
    itemEffects.projectorCaption = eff.caption || getProjectorCaptions()[0] || 'GEBLENDET!'
    itemEffects.projectorAttacker = eff.attackerName
    addCameraTrauma(0.45)
    raceAudio.playProjectorFlash()
    triggerFaceSound('wallCollision')
    triggerGamepadRumble(240, 0.55, 0.4)
    return
  }

  if (eff.kind === 'klausuren') {
    if (eff.targetId && eff.targetId !== myId) {
      aiBotsRef.value?.applyBotEffect(eff.targetId, 'klausuren', { durationSec: eff.durationSec || 3.6 })
      return
    }
    itemEffects.klausurenRemaining = eff.durationSec || 3.6
    itemEffects.klausurenSeed = eff.seed ?? Math.floor(Math.random() * 10000)
    itemEffects.klausurenAttacker = eff.attackerName
    achievements.markHitByKlausuren()
    addCameraTrauma(0.38)
    raceAudio.playKlausurSlap()
    triggerFaceSound('wallCollision')
    triggerGamepadRumble(220, 0.6, 0.5)
    return
  }

  if (eff.kind === 'eduroam_lag') {
    if (eff.targetId && eff.targetId !== myId) {
      aiBotsRef.value?.applyBotEffect(eff.targetId, 'eduroam_lag', { durationSec: eff.durationSec || 2.8 })
      return
    }
    itemEffects.eduroamLagRemaining = Math.max(itemEffects.eduroamLagRemaining, eff.durationSec || 2.8)
    itemEffects.eduroamLagAttacker = eff.attackerName
    eduroamLagTickTimer = 0.28
    achievements.markHitByEduroam()
    addCameraTrauma(0.32)
    raceAudio.playKlausurSlap()
    showBanner('EDUROAM 999 ms LAG!', 2.0)
    triggerGamepadRumble(180, 0.45, 0.35)
    return
  }

  if (eff.kind === 'rammbock_knockback') {
    if (eff.targetId && eff.targetId !== myId && eff.impulse) {
      aiBotsRef.value?.applyBotEffect(eff.targetId, 'knockback', {
        impulseX: eff.impulse[0],
        impulseY: eff.impulse[1],
        impulseZ: eff.impulse[2]
      })
      return
    }
    const rawBody = carBodyRef.value?.instance
    if (rawBody && eff.impulse) {
      const cur = rawBody.linvel()
      rawBody.setLinvel(
        {
          x: cur.x * 0.25 + eff.impulse[0],
          y: Math.max(cur.y, eff.impulse[1]),
          z: cur.z * 0.25 + eff.impulse[2]
        },
        true
      )
    }
    addCameraTrauma(0.85)
    impactFlash = 1
    impactJolt = 1
    raceAudio.playRammbockSmash()
    showBanner(`GERAMMT VON ${eff.attackerName}!`, 2.0)
    triggerFaceSound('playerCollision')
    triggerGamepadRumble(320, 0.9, 0.9)
  }
}

/** Handles authoritative online VR Teleportation Beam swap from the server. */
function applyVrTeleportSwap(swap: IncomingVrTeleportSwap) {
  addVrBeam(swap.fromPos, swap.toPos, swap.beamId)
  raceAudio.playVrTeleport()

  // Also teleport any host-simulated AI bot involved in the swap!
  if (props.aiBots.some(b => b.id === swap.actorId)) {
    aiBotsRef.value?.teleportBot(swap.actorId, swap.actorNewState, swap.actorNewLap, swap.actorNewCheckpoint)
  }
  if (props.aiBots.some(b => b.id === swap.targetId)) {
    aiBotsRef.value?.teleportBot(swap.targetId, swap.targetNewState, swap.targetNewLap, swap.targetNewCheckpoint)
  }

  const myId = props.localPlayer?.id
  if (!myId || (myId !== swap.actorId && myId !== swap.targetId)) return

  const rawBody = carBodyRef.value?.instance
  const isActor = myId === swap.actorId
  const newState = isActor ? swap.actorNewState : swap.targetNewState
  const newLap = isActor ? swap.actorNewLap : swap.targetNewLap
  const newCp = isActor ? swap.actorNewCheckpoint : swap.targetNewCheckpoint

  if (rawBody) {
    rawBody.setTranslation({ x: newState.x, y: newState.y + 0.65, z: newState.z }, true)
    rawBody.setRotation({ x: newState.qx, y: newState.qy, z: newState.qz, w: newState.qw }, true)
    rawBody.setLinvel({ x: newState.vx, y: Math.max(0, newState.vy), z: newState.vz }, true)
    rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }

  // Sync lap & checkpoint set so lap counting remains 100% consistent after swap!
  currentLap = Math.max(1, newLap)
  passedCheckpoints.clear()
  const nonFinishCps = sortedCheckpoints.value.filter(cp => !cp.isFinishLine && cp.order !== 0)
  for (let i = 0; i < Math.min(newCp, nonFinishCps.length); i++) {
    const cp = nonFinishCps[i]!
    passedCheckpoints.add(cp.id)
    lastCheckpointOrder = cp.order
    lastRespawnTransform = cp.transform
  }

  itemEffects.vrTeleportFlash = 1
  addCameraTrauma(0.55)
  showBanner(isActor ? 'VR TELEPORT SWAP!' : 'DU WURDEST VR-TELEPORTIERT!', 2.4)
  triggerFaceSound(isActor ? 'boost' : 'respawn')
  triggerGamepadRumble(260, 0.7, 0.65)
}

function spawnTrackHazard(hazard: TrackHazardEntry) {
  if (activeTrackHazards.value.some(h => h.id === hazard.id)) return
  const next = [...activeTrackHazards.value, { ...hazard, createdAtMs: performance.now() }]
  while (next.length > MAX_TRACK_HAZARDS) {
    next.shift()
  }
  activeTrackHazards.value = next
}

function removeTrackHazard(hazardId: string) {
  const filtered = activeTrackHazards.value.filter(h => h.id !== hazardId)
  if (filtered.length !== activeTrackHazards.value.length) {
    activeTrackHazards.value = filtered
  }
}

function activateHeldItem(
  item: ItemId,
  rawBody: NonNullable<ExposedRigidBody['instance']>,
  pos: { x: number, y: number, z: number }
) {
  const actorName = props.localPlayer?.name || 'Driver'
  const standings = getRankedStandings(pos)
  const myIdx = standings.findIndex(s => s.isSelf)
  const otherRacers = standings.filter(s => !s.isSelf && !s.finished)

  if (item === 'fanta_bottle') {
    const rot = rawBody.rotation()
    const fx = -2 * (rot.x * rot.z + rot.w * rot.y)
    const fz = -(1 - 2 * (rot.x * rot.x + rot.y * rot.y))
    const len = Math.hypot(fx, fz) || 1
    // Drop the Fanta bottle 3.2m behind the kart on the track
    const dropPos: [number, number, number] = [
      pos.x - (fx / len) * 3.2,
      pos.y,
      pos.z - (fz / len) * 3.2
    ]
    const rotY = Math.atan2(fx, fz)
    const hazardId = `fanta-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
    spawnTrackHazard({
      id: hazardId,
      kind: 'fanta_bottle',
      ownerId: props.localPlayer?.id || 'local',
      ownerName: actorName,
      ownerFaceId: activeAvatar.value.faceId,
      pos: dropPos,
      rotY,
      createdAtMs: performance.now()
    })
    showBanner('FANTA-FLASCHE ABGEWORFEN!', 1.8)
    raceAudio.playFantaDrop()
    triggerFaceSound('boost')
    triggerGamepadRumble(90, 0.25, 0.2)
    emit('useItem', { item: 'fanta_bottle', pos: dropPos, rotY, hazardId })
    return
  }

  if (item === 'mushroom') {
    triggerBoostBurst(1.45, 16, 'ESPRESSO BOOST!', 1.25)
    emit('raceEvent', {
      id: `boost-${Date.now().toString(36)}`,
      text: formatRaceEventMessage('mushroomBoost', { actor: actorName }),
      badge: 'BOOST',
      icon: 'i-lucide-flame',
      accent: 'magenta',
      faceId: activeAvatar.value.faceId
    })
    return
  }

  if (item === 'rammbock') {
    itemEffects.rammbockRemaining = 4.8
    showBanner('DREHSTUHL-RAMMBOCK!', 2.2)
    raceAudio.playRammbockActivate()
    addCameraTrauma(0.32)
    triggerFaceSound('boost')
    triggerGamepadRumble(200, 0.5, 0.6)
    emit('useItem', { item: 'rammbock' })
    return
  }

  if (item === 'kaffee_flatrate') {
    itemEffects.kaffeeFlatrateRemaining = 4.5
    kaffeeSpamCooldown = 0.45
    triggerBoostBurst(1.0, 15.5, 'KAFFEE-FLATRATE!', 1.25)
    emit('useItem', { item: 'kaffee_flatrate' })
    return
  }

  if (item === 'eduroam_lag') {
    let target = myIdx > 0 ? standings[myIdx - 1] : standings[1]
    if (target?.isSelf) target = undefined
    showBanner(target ? `EDUROAM-LAG AN ${target.name}!` : 'EDUROAM TEST!', 2.2)
    raceAudio.playKlausurSlap()
    triggerFaceSound('boost')
    triggerGamepadRumble(140, 0.35, 0.35)
    if (!target) {
      itemEffects.eduroamLagRemaining = 2.2
      itemEffects.eduroamLagAttacker = actorName
      eduroamLagTickTimer = 0.28
    } else if (props.aiBots.some(b => b.id === target?.id)) {
      aiBotsRef.value?.applyBotEffect(target.id, 'eduroam_lag', { durationSec: 2.8 })
    }
    emit('useItem', { item: 'eduroam_lag', targetId: target?.id })
    return
  }

  if (item === 'overhead_projector') {
    showBanner('OVERHEAD-PROJEKTOR AN!', 2.2)
    raceAudio.playProjectorFlash()
    triggerFaceSound('boost')
    triggerGamepadRumble(160, 0.4, 0.35)
    if (otherRacers.length === 0) {
      // Solo preview so the player can enjoy the hilarious floating projector even alone!
      const captions = getProjectorCaptions()
      itemEffects.projectorBlindDuration = 2.6
      itemEffects.projectorBlindRemaining = 2.6
      itemEffects.projectorCaption = captions[Math.floor(Math.random() * captions.length)] || 'BLINDED!'
      itemEffects.projectorAttacker = actorName
    }
    emit('useItem', { item: 'overhead_projector' })
    return
  }

  if (item === 'klausuren') {
    let target = myIdx > 0 ? standings[myIdx - 1] : standings[1]
    if (target?.isSelf) target = undefined
    showBanner(
      target ? `KLAUSUREN AN ${target.name}!` : 'KLAUSUREINSICHT!',
      2.2
    )
    raceAudio.playKlausurSlap()
    triggerFaceSound('boost')
    if (!target) {
      // Solo funny preview
      itemEffects.klausurenRemaining = 2.2
      itemEffects.klausurenSeed = Math.floor(Math.random() * 10000)
      itemEffects.klausurenAttacker = null
    }
    emit('useItem', { item: 'klausuren', targetId: target?.id })
    return
  }

  if (item === 'vr_teleport') {
    const isSelfFirst = myIdx === 0
    if (otherRacers.length === 0) {
      // Solo VR Teleport (no rival in reach): beam safely back to the current/last checkpoint pad!
      const cpTarget = lastRespawnTransform || initialSpawnTransform.value
      const toX = cpTarget.pos[0]
      const toY = cpTarget.pos[1] + 0.85
      const toZ = cpTarget.pos[2]
      addVrBeam([pos.x, pos.y, pos.z], [toX, toY, toZ])
      rawBody.setTranslation({ x: toX, y: toY, z: toZ }, true)
      rawBody.setRotation(
        { x: cpTarget.rot[0], y: cpTarget.rot[1], z: cpTarget.rot[2], w: cpTarget.rot[3] },
        true
      )
      rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
      itemEffects.vrTeleportFlash = 0.9
      raceAudio.playVrTeleport()
      showBanner('VR TELEPORT -> CHECKPOINT!', 2.0)
      triggerFaceSound('boost')
      emit('useItem', { item: 'vr_teleport', isSelfFirst: true })
      return
    }

    const swapTarget = isSelfFirst ? otherRacers[otherRacers.length - 1] : otherRacers[0]
    const isLastToFirst = standings.length >= 2 && myIdx === standings.length - 1 && !isSelfFirst && Boolean(swapTarget)
    if (isLastToFirst) {
      achievements.markVrLastToFirstSwap()
    }
    showBanner(
      isSelfFirst
        ? `VR SWAP MIT LETZTEM (${swapTarget?.name})!`
        : `VR TELEPORT ZU PLATZ 1 (${swapTarget?.name})!`,
      2.4
    )
    emit('useItem', {
      item: 'vr_teleport',
      targetId: swapTarget?.id,
      isSelfFirst
    })
  }
}

/** Handles live Klausuraufsicht-Event triggered by spectator voting! */
function applyKlausuraufsichtEvent(ev: KlausuraufsichtTriggerPayload) {
  const myId = props.localPlayer?.id
  if (ev.eventId === 'randomize_items') {
    aiBotsRef.value?.randomizeBotItems()
    if (!raceFinished) {
      const pos = carBodyRef.value?.instance?.translation() ?? { x: 0, y: 0, z: 0 }
      const rank = computeLivePosition(pos)
      const total = (props.remotePlayers || []).filter(p => p.status === 'racing').length + botSnapshots.value.length + 1
      heldItemId = rollRandomItem(rank, total, props.chaosRules)
      const def = ITEM_DEFINITIONS[heldItemId]
      showBanner(`AUFSICHT: ${def.shortName}!`, 2.4)
      raceAudio.playItemPickup()
      triggerGamepadRumble(160, 0.4, 0.3)
    }
    return
  }

  if (ev.eventId === 'taeuschungsversuch') {
    if (ev.leaderId && props.aiBots.some(b => b.id === ev.leaderId)) {
      aiBotsRef.value?.applyBotEffect(ev.leaderId, 'taeuschung', { durationSec: ev.durationSec ?? 3.0 })
    }
    if (myId && ev.leaderId === myId && !raceFinished) {
      itemEffects.taeuschungRemaining = ev.durationSec ?? 3.0
      boostRemaining = 0
      boostBonusSpeed = 0
      addCameraTrauma(0.6)
      raceAudio.playKlausurSlap()
      showBanner('TÄUSCHUNGSVERSUCH! 3s STOP!', 3.0)
      triggerFaceSound('wallCollision')
      triggerGamepadRumble(300, 0.85, 0.85)
    }
    return
  }

  if (ev.eventId === 'nachschreibetermin') {
    if (ev.lastId && props.aiBots.some(b => b.id === ev.lastId)) {
      aiBotsRef.value?.applyBotEffect(ev.lastId, 'boost', { durationSec: 3.5 })
    }
    if (myId && ev.lastId === myId && !raceFinished) {
      itemEffects.kaffeeFlatrateRemaining = 4.5
      kaffeeSpamCooldown = 0.45
      triggerBoostBurst(1.1, 16, 'NACHSCHREIBETERMIN TURBO!', 1.3)
    }
  }
}

defineExpose({
  applyIncomingItemEffect,
  applyVrTeleportSwap,
  applyKlausuraufsichtEvent,
  spawnTrackHazard,
  removeTrackHazard
})

const { onBeforeRender } = useLoop()

// 1. Pre-physics step: evaluate course colliders/triggers, items, checkpoints, and drive
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  const nowMs = performance.now()

  // Expire finished 3D VR teleport beams
  if (activeVrBeams.value.length > 0) {
    const alive = activeVrBeams.value.filter(b => nowMs - b.createdAtMs < b.durationMs)
    if (alive.length !== activeVrBeams.value.length) {
      activeVrBeams.value = alive
    }
  }

  // Decay active item effect & spin-out timers
  if (spinOutRemaining > 0) {
    spinOutRemaining = Math.max(0, spinOutRemaining - dt)
  }
  if (itemEffects.projectorBlindRemaining > 0) {
    itemEffects.projectorBlindRemaining = Math.max(0, itemEffects.projectorBlindRemaining - dt)
  }
  if (itemEffects.klausurenRemaining > 0) {
    itemEffects.klausurenRemaining = Math.max(0, itemEffects.klausurenRemaining - dt)
  }
  if (itemEffects.rammbockRemaining > 0) {
    itemEffects.rammbockRemaining = Math.max(0, itemEffects.rammbockRemaining - dt)
  }
  if (itemEffects.vrTeleportFlash > 0) {
    itemEffects.vrTeleportFlash = Math.max(0, itemEffects.vrTeleportFlash - dt * 2.1)
  }
  if (itemEffects.eduroamLagRemaining > 0) {
    itemEffects.eduroamLagRemaining = Math.max(0, itemEffects.eduroamLagRemaining - dt)
  }
  if (itemEffects.kaffeeFlatrateRemaining > 0) {
    itemEffects.kaffeeFlatrateRemaining = Math.max(0, itemEffects.kaffeeFlatrateRemaining - dt)
    if (itemEffects.kaffeeFlatrateRemaining <= 0) {
      kaffeeSpamsThisBurst = 0
    }
  }
  if (itemEffects.taeuschungRemaining > 0) {
    itemEffects.taeuschungRemaining = Math.max(0, itemEffects.taeuschungRemaining - dt)
  }
  if (kaffeeSpamCooldown > 0) {
    kaffeeSpamCooldown = Math.max(0, kaffeeSpamCooldown - dt)
  }

  if (statusBannerTimer > 0) {
    statusBannerTimer = Math.max(0, statusBannerTimer - dt)
    if (statusBannerTimer === 0) {
      statusBanner = null
    }
  }

  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  // Hold the kart cleanly above the spawn grid until ALL solid GLB trimesh colliders are built
  // (prevents falling through empty space and getting wedged inside the floor when the trimesh appears!).
  if (!allSolidCollidersReady.value) {
    const t = initialSpawnTransform.value
    rawBody.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.35, z: t.pos[2] }, true)
    rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
    rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
    rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    return
  }

  if (!spawnGroundedOnce) {
    spawnGroundedOnce = true
    snapBodyToTransform(rawBody, initialSpawnTransform.value, 0.14)
  }

  const pos = rawBody.translation()

  // During pre-race loading/countdown, guarantee the kart never sinks below its spawn floor
  if (!props.canDrive && !raceFinished) {
    const spawnFloorY = getSafeFloorYForTransform(initialSpawnTransform.value)
    if (pos.y < spawnFloorY - 0.12) {
      snapBodyToTransform(rawBody, initialSpawnTransform.value, 0.14)
      return
    }
  }

  // Dedicated Unstuck / Respawn to Last Checkpoint key (R / Backspace / Gamepad View / D-Pad Down)
  if (unstuckCooldown > 0) {
    unstuckCooldown = Math.max(0, unstuckCooldown - dt)
  }
  const unstuckPressed = isUnstuckPressed()
  if (unstuckPressed && !wasUnstuckPressed && props.canDrive && !raceFinished && unstuckCooldown <= 0) {
    unstuckCooldown = 1.4
    respawnAtLastCheckpoint(rawBody, 'UNSTUCK -> CHECKPOINT!')
    void achievements.recordEvent({
      type: 'unstuck_used',
      displayName: props.localPlayer?.name,
      participantCount: getRoundParticipantCount(),
      faceId: activeAvatar.value.faceId
    })
    wasUnstuckPressed = true
    return
  }
  wasUnstuckPressed = unstuckPressed

  // Check fall-off or explicit Out-of-Bounds colliders (lower floor of Gebäude LE reaches y = -15.5)
  if (pos.y < -45) {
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

  // Klausuren-Stapel & Eduroam-Lag speed effects + authentic Wi-Fi rubber-banding snap!
  const mods = chaosMods.value
  activeSpeedMult *= mods.speedMultiplier
  if (itemEffects.klausurenRemaining > 0 && itemEffects.klausurenAttacker) {
    activeSpeedMult *= 0.68
  }
  if (itemEffects.eduroamLagRemaining > 0) {
    activeSpeedMult *= 0.68
    eduroamLagTickTimer -= dt
    if (eduroamLagTickTimer <= 0 && props.canDrive && !raceFinished) {
      eduroamLagTickTimer = 0.44
      const rot = rawBody.rotation()
      const bx = 2 * (rot.x * rot.z + rot.w * rot.y)
      const bz = 1 - 2 * (rot.x * rot.x + rot.y * rot.y)
      const bLen = Math.hypot(bx, bz) || 1
      const dirX = bx / bLen
      const dirZ = bz / bLen
      // Raycast backwards first so Eduroam-Lag never teleports the kart into or behind a wall!
      const rapierCtx = resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
      const fromV = new THREE.Vector3(pos.x, pos.y + 0.55, pos.z)
      const toV = new THREE.Vector3(pos.x + dirX * 1.65, pos.y + 0.55, pos.z + dirZ * 1.65)
      const wallHit = castCameraSegment(fromV, toV, solidColliders.value, props.course.meshes, rapierCtx, 0.08)
      const safeDist = wallHit ? Math.max(0, wallHit.distance - 0.72) : 1.35
      if (safeDist > 0.15) {
        rawBody.setTranslation(
          {
            x: pos.x + dirX * safeDist,
            y: pos.y + 0.08,
            z: pos.z + dirZ * safeDist
          },
          true
        )
      }
      addCameraTrauma(0.22)
    }
  }
  if (spinOutRemaining > 0) {
    activeSpeedMult *= 0.34
    activeSlippiness = Math.max(activeSlippiness, 0.88)
  }

  // Evaluate Track Hazards (Fanta-Flasche banana slips!)
  if (props.canDrive && !raceFinished && activeTrackHazards.value.length > 0) {
    const myId = props.localPlayer?.id || 'local'
    const myName = props.localPlayer?.name || 'Driver'
    for (const h of activeTrackHazards.value) {
      // Short 0.65s self-arming grace so the dropper doesn't immediately slip on their own bottle
      if (h.ownerId === myId && nowMs - h.createdAtMs < 650) continue
      const dx = pos.x - h.pos[0]
      const dy = pos.y - h.pos[1]
      const dz = pos.z - h.pos[2]
      if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= 2.9) {
        removeTrackHazard(h.id)
        emit('hazardHit', h.id)
        if (itemEffects.rammbockRemaining > 0) {
          raceAudio.playRammbockSmash()
          addCameraTrauma(0.22)
          showBanner('FANTA ZERTRÜMMERT!', 1.5)
          emit('raceEvent', {
            id: `fsmash-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('fantaSmash', { actor: h.ownerName, victim: myName }),
            badge: 'RAMMBOCK',
            icon: 'i-lucide-shield-alert',
            accent: 'violet',
            faceId: activeAvatar.value.faceId
          })
        } else {
          spinOutRemaining = SPIN_OUT_DURATION_SEC
          boostRemaining = 0
          boostBonusSpeed = 0
          addCameraTrauma(0.58)
          impactFlash = Math.min(1, Math.max(impactFlash, 0.72))
          impactJolt = 1
          raceAudio.playFantaSlip()
          showBanner('FANTA-AUSRUTSCHER!', 1.9)
          void achievements.recordEvent({
            type: 'fanta_slip',
            displayName: props.localPlayer?.name,
            participantCount: getRoundParticipantCount(),
            faceId: activeAvatar.value.faceId
          })
          triggerFaceSound('wallCollision')
          triggerGamepadRumble(260, 0.75, 0.65)
          emit('raceEvent', {
            id: `fslip-${Date.now().toString(36)}`,
            text: formatRaceEventMessage('fantaSlip', { actor: h.ownerName, victim: myName }),
            badge: 'FANTA SLIP',
            icon: 'i-lucide-cup-soda',
            accent: 'magenta',
            faceId: activeAvatar.value.faceId
          })
        }
        break
      }
    }
  }

  // Evaluate checkpoints in order
  const cps = sortedCheckpoints.value
  const totalLaps = Math.max(1, props.course.meta.laps || 3)

  if (!raceFinished && props.gameMode !== 'mms_klausur') {
    for (const cp of cps) {
      if (!isPointInsideTransform(pos, cp.transform, 1.1)) continue

      if (cp.isFinishLine || cp.order === 0) {
        const nonFinishTotal = Math.max(0, cps.length - 1)
        // Dense minimap splines (>6 CPs) allow a slight apex clip (82%) while still requiring a full lap
        const requiredCount = nonFinishTotal > 6
          ? Math.max(4, Math.ceil(nonFinishTotal * 0.82))
          : nonFinishTotal
        const hasPassedRequired = nonFinishTotal === 0
          ? lastCheckpointOrder === 0
          : passedCheckpoints.size >= requiredCount

        if (hasPassedRequired && nonFinishTotal > 0) {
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
              achievements.markPlayerCrossedFinish()
              const totalRaceMs = raceStartPerfMs !== null
                ? Math.max(1000, Math.round(nowMs - raceStartPerfMs))
                : 0
              showBanner('FINISH!', 5.0)
              raceAudio.playFinish()
              gameMusic.triggerEvent('finish')
              triggerFaceSound('finish')
              triggerGamepadRumble(320, 0.55, 0.45)
              emit('raceFinish', {
                timeMs: totalRaceMs,
                bestLapMs,
                ghostFrames: [...recordedGhostFrames]
              })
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
              emit('raceEvent', {
                id: `fl-${props.localPlayer?.id || 'local'}-${Date.now()}`,
                text: formatRaceEventMessage('finalLap', { actor: props.localPlayer?.name || 'Driver' }),
                badge: 'FINAL LAP',
                icon: 'i-lucide-flag',
                accent: 'yellow',
                faceId: activeAvatar.value.faceId
              })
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
          emit('lapProgress', {
            lap: currentLap,
            checkpoint: passedCheckpoints.size,
            bestLapMs
          })
        }
      }
    }
  }

  // Evaluate Item Box pickups (rolls from the full 8-item Campus Chaos roster!)
  const racingPeersCount = (props.remotePlayers || []).filter(p => p.status === 'racing').length
  const totalRacers = racingPeersCount + botSnapshots.value.length + 1
  const currentPosRank = computeLivePosition(pos)

  for (const item of props.course.items) {
    const cooldownUntil = itemCooldowns.value[item.id] || 0
    if (nowMs < cooldownUntil) continue

    const dx = pos.x - item.transform.pos[0]
    const dy = pos.y - item.transform.pos[1]
    const dz = pos.z - item.transform.pos[2]
    if (dx * dx + dy * dy + dz * dz <= 4.5) {
      itemCooldowns.value = {
        ...itemCooldowns.value,
        [item.id]: nowMs + (item.respawnTime || 5) * 1000 * mods.itemRespawnMultiplier
      }
      if (!heldItemId) {
        heldItemId = rollRandomItem(currentPosRank, totalRacers, props.chaosRules)
        const def = ITEM_DEFINITIONS[heldItemId]
        showBanner(`${def.name.toUpperCase()}!`, 2.2)
        raceAudio.playItemPickup()
        gameMusic.triggerEvent('item')
        triggerFaceSound('itemPickup')
        triggerGamepadRumble(110, 0.3, 0.15)
      }
    }
  }

  // Use held item OR spam Kaffee-Flatrate boosts on keyboard (E / Shift) or Xbox controller (LB / X)
  const useItemPressed = isUseItemPressed()
  if (useItemPressed && !wasUseItemPressed && props.canDrive && !raceFinished && itemEffects.taeuschungRemaining <= 0) {
    if (itemEffects.kaffeeFlatrateRemaining > 0 && kaffeeSpamCooldown <= 0) {
      kaffeeSpamCooldown = 0.48
      kaffeeSpamsThisBurst += 1
      triggerBoostBurst(0.85, 15.5, 'ESPRESSO SPAM!', 1.15)
      void achievements.recordEvent({
        type: 'item_used',
        itemId: 'kaffee_flatrate',
        displayName: props.localPlayer?.name,
        participantCount: getRoundParticipantCount(),
        faceId: activeAvatar.value.faceId
      })
      if (kaffeeSpamsThisBurst >= 5) {
        void achievements.recordEvent({
          type: 'kaffee_flatrate_spree',
          kaffeeSpamsInBurst: kaffeeSpamsThisBurst,
          displayName: props.localPlayer?.name,
          participantCount: getRoundParticipantCount(),
          faceId: activeAvatar.value.faceId
        })
      }
    } else if (heldItemId) {
      const used = heldItemId
      heldItemId = null
      activateHeldItem(used, rawBody, pos)
      void achievements.recordEvent({
        type: 'item_used',
        itemId: used,
        displayName: props.localPlayer?.name,
        participantCount: getRoundParticipantCount(),
        faceId: activeAvatar.value.faceId
      })
    }
  }
  wasUseItemPressed = useItemPressed

  if (boostRemaining > 0) {
    boostRemaining = Math.max(0, boostRemaining - dt)
    if (boostRemaining === 0) {
      boostBonusSpeed = 0
    }
  }

  const classSpec = getSpeedClassConfig(props.speedClass)
  const stats = activeCar.value.meta.stats
  const maxBaseSpeed = (stats.maxSpeed || 22) * classSpec.speedMult
  const isMmsHolder = props.gameMode === 'mms_klausur' && props.mmsState?.holderId === props.localPlayer?.id
  const rammbockBonus = itemEffects.rammbockRemaining > 0 ? 4.2 : 0
  const mmsChaseBonus = isMmsHolder ? 3.5 : 0
  const effectiveBoostBonus = (boostRemaining > 0 ? boostBonusSpeed * classSpec.speedMult : 0) + rammbockBonus + mmsChaseBonus

  // Evaluate interactive placeable Track FX (Water Puddles & Wind Gust Tunnels)
  let onPuddleNow = false
  if (props.course.effects && props.course.effects.length > 0 && props.canDrive && !raceFinished) {
    for (const fx of props.course.effects) {
      if (fx.kind === 'puddle') {
        const puddleBounds = {
          pos: fx.transform.pos,
          rot: fx.transform.rot,
          scale: [
            fx.transform.scale[0],
            Math.max(fx.transform.scale[1], 2.4),
            fx.transform.scale[2]
          ] as [number, number, number]
        }
        if (isPointInsideTransform(pos, puddleBounds, 0)) {
          onPuddleNow = true
          activeSlippiness = Math.max(activeSlippiness, fx.strength ?? 0.72)
          activeSpeedMult = Math.min(activeSpeedMult, 0.92)
        }
      } else if (fx.kind === 'wind_zone' && isPointInsideTransform(pos, fx.transform, 0.35)) {
        const windQ = new THREE.Quaternion(
          fx.transform.rot[0],
          fx.transform.rot[1],
          fx.transform.rot[2],
          fx.transform.rot[3]
        )
        const windDir = new THREE.Vector3(0, 0, -1).applyQuaternion(windQ).normalize()
        const pushForce = (fx.strength ?? 16) * dt
        const curVel = rawBody.linvel()
        rawBody.setLinvel(
          {
            x: curVel.x + windDir.x * pushForce,
            y: curVel.y + windDir.y * pushForce * 0.35,
            z: curVel.z + windDir.z * pushForce
          },
          true
        )
      }
    }
  }

  const telemetry = drive(rawBody, delta, {
    speedMultiplier: activeSpeedMult,
    slippiness: activeSlippiness,
    boostBonusSpeed: effectiveBoostBonus,
    maxSpeed: maxBaseSpeed,
    acceleration: (stats.acceleration || 32) * classSpec.accelMult,
    turnSpeed: (stats.turnSpeed || 2.8) * classSpec.turnMult,
    invertSteer: props.mirrored,
    inputEnabled: props.canDrive && !raceFinished && itemEffects.taeuschungRemaining <= 0
  })

  // React to hop, drift tier-ups, mini-turbo releases, and wall impacts
  if (telemetry.hopTriggered) {
    raceAudio.playHop()
    triggerGamepadRumble(55, 0.2, 0.08)
  }
  if (telemetry.hopLanded) {
    addCameraTrauma(0.14)
  }
  if (telemetry.driftTierUp !== 0) {
    raceAudio.playDriftTierUp(telemetry.driftTierUp)
    triggerGamepadRumble(75, 0.25 + telemetry.driftTierUp * 0.1, 0.15)
  }
  const mtMult = mods.miniTurboBonusMultiplier
  const roundParticipants = getRoundParticipantCount()
  if (telemetry.miniTurboTriggered === 1) {
    triggerBoostBurst(0.65 * mtMult, 8.5 * mtMult, 'MINI-TURBO!', 0.85)
    void achievements.recordEvent({ type: 'drift_turbo', driftTier: 1, displayName: props.localPlayer?.name, participantCount: roundParticipants, faceId: activeAvatar.value.faceId })
  } else if (telemetry.miniTurboTriggered === 2) {
    triggerBoostBurst(1.05 * mtMult, 12.5 * mtMult, 'SUPER MINI-TURBO!', 1.1)
    void achievements.recordEvent({ type: 'drift_turbo', driftTier: 2, displayName: props.localPlayer?.name, participantCount: roundParticipants, faceId: activeAvatar.value.faceId })
  } else if (telemetry.miniTurboTriggered === 3) {
    triggerBoostBurst(1.5 * mtMult, 16.5 * mtMult, 'ULTRA TURBO!', 1.35)
    void achievements.recordEvent({ type: 'drift_turbo', driftTier: 3, displayName: props.localPlayer?.name, participantCount: roundParticipants, faceId: activeAvatar.value.faceId })
  }

  const liveVel = rawBody.linvel()
  const liveSpeedKmh = Math.round(Math.hypot(liveVel.x, liveVel.z) * 3.6)
  if (liveSpeedKmh >= 110 && props.canDrive && !raceFinished) {
    void achievements.recordEvent({ type: 'top_speed', speedKmh: liveSpeedKmh, displayName: props.localPlayer?.name, participantCount: roundParticipants, faceId: activeAvatar.value.faceId })
  }
  if (onPuddleNow && telemetry.driftDir !== 0 && props.canDrive && !raceFinished) {
    void achievements.recordEvent({ type: 'puddle_drift', displayName: props.localPlayer?.name, participantCount: roundParticipants, faceId: activeAvatar.value.faceId })
  }

  // MMS-Klausur Tag Pass Detection (local player or host-controlled AI bots!)
  if (props.gameMode === 'mms_klausur' && props.canDrive && props.mmsState?.holderId && nowMs - lastMmsPassEmitMs > 900) {
    const myId = props.localPlayer?.id || 'local'
    const allTargets: Array<{ id: string, x: number, y: number, z: number }> = [
      { id: myId, x: pos.x, y: pos.y, z: pos.z },
      ...activeRemoteRacers.value.map(p => ({ id: p.id, x: p.state.x, y: p.state.y, z: p.state.z })),
      ...botSnapshots.value.map(b => ({ id: b.id, x: b.x, y: b.y, z: b.z }))
    ]
    const holderObj = allTargets.find(t => t.id === props.mmsState?.holderId)
    if (holderObj && (holderObj.id === myId || props.aiBots.some(b => b.id === holderObj.id))) {
      for (const other of allTargets) {
        if (other.id === holderObj.id) continue
        const dx = holderObj.x - other.x
        const dy = holderObj.y - other.y
        const dz = holderObj.z - other.z
        if (Math.abs(dy) <= 1.9 && dx * dx + dz * dz <= 3.6) {
          lastMmsPassEmitMs = nowMs
          emit('mmsTagPass', { fromId: holderObj.id, toId: other.id })
          if (holderObj.id === myId) {
            showBanner('MMS-KLAUSUR ABGEGEBEN!', 1.8)
            raceAudio.playRammbockSmash()
            void achievements.recordEvent({
              type: 'mms_pass',
              displayName: props.localPlayer?.name,
              participantCount: roundParticipants,
              faceId: activeAvatar.value.faceId
            })
          }
          break
        }
      }
    }
  }

  // Detect player-to-player collision (with Drehstuhl-Rammbock knockback!) vs wall collision
  const rammbockActive = itemEffects.rammbockRemaining > 0
  const directHitPeer = props.canDrive && !raceFinished
    ? findCollidingPeer(pos, rammbockActive ? 0.85 : 0.22)
    : null
  const impactPeer = telemetry.impactIntensity > 0
    ? (directHitPeer ?? findCollidingPeer(pos, 0.65))
    : null

  const hitPeer = directHitPeer ?? impactPeer
  if (hitPeer && rammbockActive) {
    const peerCooldownUntil = peerCollisionCooldowns.get(hitPeer.id) ?? 0
    if (nowMs >= peerCooldownUntil) {
      peerCollisionCooldowns.set(hitPeer.id, nowMs + 950)
      const dx = hitPeer.state.x - pos.x
      const dz = hitPeer.state.z - pos.z
      const len = Math.hypot(dx, dz) || 1
      emit('rammbockHit', {
        targetId: hitPeer.id,
        impulseX: (dx / len) * 28,
        impulseY: 6.5,
        impulseZ: (dz / len) * 28
      })
      addCameraTrauma(0.45)
      raceAudio.playRammbockSmash()
      showBanner(`WEGGERAMMT: ${hitPeer.name}!`, 1.8)
      void achievements.recordEvent({
        type: 'rammbock_hit',
        displayName: props.localPlayer?.name,
        participantCount: roundParticipants,
        faceId: activeAvatar.value.faceId
      })
      triggerFaceSound('boost')
      triggerGamepadRumble(180, 0.6, 0.7)
    }
  } else if (impactPeer) {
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

  // Overtake Trash-Talk detection against remote online peers
  if (props.canDrive && !raceFinished && raceStartPerfMs !== null && nowMs - raceStartPerfMs > 2500) {
    const myScore = computeProgressScore(cps, currentLap, passedCheckpoints.size, pos)
    for (const peer of activeRemoteRacers.value) {
      if (peer.status !== 'racing' || peer.race?.finished) continue
      const peerScore = computeProgressScore(cps, peer.race?.lap ?? 1, peer.race?.checkpoint ?? 0, peer.state)
      if (peerScore > myScore + 12) {
        wasBehindPeerIds.add(peer.id)
      } else if (myScore > peerScore + 8 && wasBehindPeerIds.has(peer.id)) {
        wasBehindPeerIds.delete(peer.id)
        const cdUntil = overtakeCooldowns.get(peer.id) ?? 0
        if (nowMs >= cdUntil) {
          overtakeCooldowns.set(peer.id, nowMs + 5500)
          const myName = props.localPlayer?.name || 'Driver'
          triggerFaceSound('select')
          emit('raceEvent', {
            id: `ot-${props.localPlayer?.id || 'local'}-${peer.id}-${Math.floor(nowMs / 1000)}`,
            text: pickOvertakeLine(myName, peer.name),
            badge: 'OVERTAKE',
            icon: 'i-lucide-chevrons-up',
            accent: 'green',
            faceId: activeAvatar.value.faceId
          })
        }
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
  localMotion.shieldActive = itemEffects.rammbockRemaining > 0
  localMotion.spinOutProgress = spinOutRemaining > 0
    ? 1 - spinOutRemaining / SPIN_OUT_DURATION_SEC
    : 0
  localMotion.impactJolt = impactJolt
  localMotion.bigHead = mods.bigHead
  localMotion.mmsBombActive = isMmsHolder

  if (props.aiBots.length > 0 && nowMs - lastHudEmit > 40) {
    racerPositionsForBots.value = [
      {
        id: props.localPlayer?.id || 'local',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        progressScore: computeProgressScore(cps, currentLap, passedCheckpoints.size, pos)
      },
      ...activeRemoteRacers.value.map(p => ({
        id: p.id,
        x: p.state.x,
        y: p.state.y,
        z: p.state.z,
        progressScore: computeProgressScore(cps, p.race?.lap ?? 1, p.race?.checkpoint ?? 0, p.state)
      }))
    ]
  }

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

  // Record Ghost keyframe at ~15Hz while actively racing
  if (props.canDrive && !raceFinished && raceStartPerfMs !== null && nowMs - lastGhostSampleMs >= 65) {
    const rot = rawBody.rotation()
    const elapsed = Math.max(0, Math.round(nowMs - raceStartPerfMs))
    recordedGhostFrames.push([
      elapsed,
      Math.round(pos.x * 1000) / 1000,
      Math.round(pos.y * 1000) / 1000,
      Math.round(pos.z * 1000) / 1000,
      Math.round(rot.x * 10000) / 10000,
      Math.round(rot.y * 10000) / 10000,
      Math.round(rot.z * 10000) / 10000,
      Math.round(rot.w * 10000) / 10000,
      Math.round(localMotion.steer * 100) / 100
    ])
    lastGhostSampleMs = nowMs
  }

  if (nowMs - lastHudEmit > 40) {
    const speedKmh = Math.round(horizSpeed * 3.6)
    const minimapRacers: MinimapRacerMarker[] = [
      {
        id: props.localPlayer?.id || 'local',
        name: props.localPlayer?.name || 'You',
        faceId: activeAvatar.value.faceId,
        color: props.localPlayer?.color || getSuitCombo(activeAvatar.value.suitComboId).suit1 || '#ffd60a',
        x: pos.x,
        z: pos.z,
        isLocal: true
      },
      ...activeRemoteRacers.value.map(peer => ({
        id: peer.id,
        name: peer.name,
        faceId: peer.avatar?.faceId || DEFAULT_AVATAR.faceId,
        color: peer.color || getSuitCombo(peer.avatar?.suitComboId).suit1 || '#ff2e63',
        x: peer.state.x,
        z: peer.state.z
      })),
      ...botSnapshots.value.map(bot => ({
        id: bot.id,
        name: bot.name,
        faceId: bot.avatar?.faceId || DEFAULT_AVATAR.faceId,
        color: '#a855f7',
        x: bot.x,
        z: bot.z
      }))
    ]
    if (props.showGhost && props.ghostRecording) {
      const gPose = sampleGhostAtTime(props.ghostRecording.frames, getGhostElapsedMs())
      if (gPose) {
        minimapRacers.push({
          id: `ghost-${props.ghostRecording.id}`,
          name: props.ghostRecording.playerName,
          faceId: props.ghostRecording.avatar.faceId,
          color: '#00f5ff',
          x: gPose.x,
          z: gPose.z,
          isGhost: true
        })
      }
    }

    emit('hudUpdate', {
      lap: currentLap,
      totalLaps,
      checkpointIndex: passedCheckpoints.size,
      totalCheckpoints: Math.max(1, cps.length - 1),
      surface: activeSurface,
      boostActive: boostRemaining > 0,
      heldItem: heldItemId ? ITEM_DEFINITIONS[heldItemId].name : null,
      heldItemId,
      statusBanner,
      speedKmh,
      speedRatio,
      driftDir: telemetry.driftDir,
      driftTier: telemetry.driftTier,
      driftCharge: telemetry.driftCharge,
      boostIntensity: lastBoostIntensity,
      impactFlash,
      position: currentPosRank,
      totalRacers,
      bestLapMs,
      finished: raceFinished,
      itemEffects: { ...itemEffects },
      posX: pos.x,
      posZ: pos.z,
      minimapRacers
    })
    lastHudEmit = nowMs
  }
}, -1)

// 2. Post-physics step: shared follow camera (FOV, shake, roll, drift swing), wheel motion & network sync
onBeforeRender(({ delta, camera }) => {
  const rawBody = carBodyRef.value?.instance
  if (!rawBody) return

  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  shakeClock += dt

  const pos = rawBody.translation()
  const rot = rawBody.rotation()
  const vel = rawBody.linvel()
  const ang = rawBody.angvel()

  const rawSteer = props.canDrive && !raceFinished ? getSteerInput() : 0
  const steerInput = props.mirrored ? -rawSteer : rawSteer
  localMotion.steer = steerInput

  const classSpec = getSpeedClassConfig(props.speedClass)
  const activeCamera = cameraRef.value ?? camera.value
  if (activeCamera) {
    localMotion.speed = updateArcadeFollowCamera({
      camera: activeCamera,
      state: camState,
      carPos: pos,
      carRot: rot,
      carVel: vel,
      steerInput,
      driftDir: localMotion.driftDir ?? 0,
      isBoosting: boostRemaining > 0,
      activeSurface: lastActiveSurface,
      maxBaseSpeed: (activeCar.value.meta.stats.maxSpeed || 22) * classSpec.speedMult,
      dt,
      shakeClock,
      solidColliders: solidColliders.value,
      courseMeshes: props.course.meshes,
      rapierCtx: resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
    })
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
      steer: steerInput,
      shieldActive: itemEffects.rammbockRemaining > 0
    })
    lastSync = now
  }
}, 1)

function handleBotItemBoxPickedUp(payload: { itemId: string, cooldownUntilMs: number }) {
  itemCooldowns.value = {
    ...itemCooldowns.value,
    [payload.itemId]: payload.cooldownUntilMs
  }
}

function handleBotUseItem(payload: BotUseItemPayload) {
  if (payload.item === 'fanta_bottle' && payload.pos) {
    const hazardId = payload.hazardId || `fanta-bot-${Date.now().toString(36)}`
    spawnTrackHazard({
      id: hazardId,
      kind: 'fanta_bottle',
      ownerId: payload.botId,
      ownerName: payload.botName,
      ownerFaceId: payload.botFaceId,
      pos: payload.pos,
      rotY: payload.rotY ?? 0,
      createdAtMs: performance.now()
    })
    if (props.isMultiplayerRace) {
      emit('useItem', {
        playerId: payload.botId,
        item: 'fanta_bottle',
        pos: payload.pos,
        rotY: payload.rotY,
        hazardId
      })
    }
    return
  }

  if (props.isMultiplayerRace) {
    emit('useItem', {
      playerId: payload.botId,
      item: payload.item,
      targetId: payload.targetId,
      isSelfFirst: payload.isSelfFirst
    })
    return
  }

  // Offline / standalone playtest fallback: apply bot item directly to local player
  const myId = props.localPlayer?.id || 'local'
  if (payload.item === 'overhead_projector') {
    applyIncomingItemEffect({
      kind: 'overhead_projector',
      attackerId: payload.botId,
      attackerName: payload.botName,
      caption: getProjectorCaptions()[0] || 'GEBLENDET!',
      durationSec: 3.2
    })
  } else if (payload.item === 'klausuren' && (!payload.targetId || payload.targetId === myId)) {
    applyIncomingItemEffect({
      kind: 'klausuren',
      attackerId: payload.botId,
      attackerName: payload.botName,
      targetId: myId,
      durationSec: 3.4
    })
  } else if (payload.item === 'eduroam_lag' && (!payload.targetId || payload.targetId === myId)) {
    applyIncomingItemEffect({
      kind: 'eduroam_lag',
      attackerId: payload.botId,
      attackerName: payload.botName,
      targetId: myId,
      durationSec: 2.6
    })
  }
}

function handleBotRammbockHit(payload: {
  botId: string
  botName: string
  targetId: string
  impulseX: number
  impulseY: number
  impulseZ: number
}) {
  if (props.isMultiplayerRace) {
    emit('rammbockHit', {
      playerId: payload.botId,
      targetId: payload.targetId,
      impulseX: payload.impulseX,
      impulseY: payload.impulseY,
      impulseZ: payload.impulseZ
    })
    return
  }

  const myId = props.localPlayer?.id || 'local'
  if (payload.targetId === myId) {
    applyIncomingItemEffect({
      kind: 'rammbock_knockback',
      attackerId: payload.botId,
      attackerName: payload.botName,
      targetId: myId,
      impulse: [payload.impulseX, payload.impulseY, payload.impulseZ]
    })
  }
}

const isItemActive = (itemId: string) => {
  const until = itemCooldowns.value[itemId] || 0
  return performance.now() >= until
}
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="[0, 12, 20]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />
  <CourseEnvironment :course="course" />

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

  <!-- 2. Prismatic Campus Mystery Item Boxes -->
  <template
    v-for="(item, idx) in course.items"
    :key="item.id"
  >
    <CampusItemBox
      v-if="isItemActive(item.id)"
      :position="item.transform.pos"
      :scale="item.transform.scale"
      :phase-offset="idx * 0.85"
    />
  </template>

  <!-- 2b. Dropped Track Hazards (3D Fanta-Flaschen) -->
  <FantaBottleHazard3D
    v-for="hazard in activeTrackHazards"
    :key="hazard.id"
    :hazard="hazard"
  />

  <!-- 3. Active 3D VR Teleportation Beams -->
  <VrTeleportBeam3D :beams="activeVrBeams" />

  <!-- 4. Translucent Holographic Ghost Racer (Solo / Record Replay) -->
  <GhostCar
    v-if="showGhost && ghostRecording"
    :ghost="ghostRecording"
    :car="carsById?.[ghostRecording.kartId] || null"
    :get-elapsed-ms="getGhostElapsedMs"
  />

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
    :gravity="effectiveGravity"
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
      <!-- Parent-relative sphere collider whose bottom touches y = 0 (never detaches on re-render!) -->
      <KartBallCollider
        :radius="colliderRadius"
        :friction="0"
      />

      <KartModel
        :car="activeCar"
        :avatar="activeAvatar"
        :motion="localMotion"
      />
    </RigidBody>

    <!-- Host-Driven Campus AI Bots (narrow-corridor spline + whisker pathfinding!) -->
    <AiBotKarts
      v-if="aiBots.length > 0"
      ref="aiBotsRef"
      :course="course"
      :bots="aiBots"
      :cars-by-id="carsById"
      :can-drive="canDrive"
      :speed-class="speedClass"
      :game-mode="gameMode"
      :chaos-rules="chaosRules"
      :solid-colliders="solidColliders"
      :colliders-ready="allSolidCollidersReady"
      :rapier-ctx="directRapierCtx"
      :racer-positions="racerPositionsForBots"
      :mms-holder-id="mmsState?.holderId ?? null"
      :track-hazards="activeTrackHazards"
      :item-cooldowns="itemCooldowns"
      :sync-online="isMultiplayerRace"
      @snapshot="botSnapshots = $event"
      @sync-transform="emit('botSyncTransform', $event)"
      @lap-progress="emit('botLapProgress', $event)"
      @player-finish="emit('botPlayerFinish', $event)"
      @hazard-hit="removeTrackHazard($event.hazardId); emit('hazardHit', $event.hazardId)"
      @item-box-picked-up="handleBotItemBoxPickedUp"
      @bot-use-item="handleBotUseItem"
      @bot-rammbock-hit="handleBotRammbockHit"
    />

    <!-- Remote Players' Karts + Avatars -->
    <CarGameRemoteCar
      v-for="peer in activeRemoteRacers"
      :key="peer.id"
      :player="peer"
      :car="carsById?.[peer.kartId] || null"
      :big-head="chaosMods.bigHead"
      :mms-bomb-active="gameMode === 'mms_klausur' && mmsState?.holderId === peer.id"
    />

    <!-- Solid Course Colliders (supports rotated boxes, spheres, cylinders, capsules & GLTF trimeshes) -->
    <CourseCollider
      v-for="col in solidColliders"
      :key="col.id"
      :collider="col"
      :show-wireframe="showTriggerWireframes"
      @rapier-ready="onRapierReady"
      @collider-ready="onSolidColliderReady"
    />
  </Physics>
</template>

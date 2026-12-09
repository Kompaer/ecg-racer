<script setup lang="ts">
import { shallowRef, ref, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTresContext, useLoop } from '@tresjs/core'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import KartBallCollider from '~/components/Kart/KartBallCollider.client.vue'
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
import { useAchievements } from '~/composables/useAchievements'
import CourseEditorGltfModel from './GltfModel.client.vue'
import CourseCollider from './CourseCollider.client.vue'
import CampusItemBox from './CampusItemBox.client.vue'
import CourseEnvironment from './CourseEnvironment.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import CarGameRemoteCar from '~/components/CarGame/RemoteCar.client.vue'
import AiBotKarts from '~/components/Race/AiBotKarts.client.vue'
import type { AiBotConfig, AiBotSnapshotEntry, BotUseItemPayload } from '~/components/Race/AiBotKarts.client.vue'
import { getGameMode, resolveChaosModifiers } from '~/types/gameModes'
import type {
  ChaosRuleId,
  GameModeId,
  KlausuraufsichtTriggerPayload,
  MmsKlausurState
} from '~/types/gameModes'
import VrTeleportBeam3D from '~/components/Race/VrTeleportBeam3D.client.vue'
import FantaBottleHazard3D from '~/components/Race/FantaBottleHazard3D.client.vue'
import type { PlaytestHudState } from './CoursePlaytest.client.vue'
import type {
  CarTransformState,
  IncomingItemEffect,
  IncomingVrTeleportSwap,
  RemotePlayerEntry
} from '~/composables/useMultiplayerSession'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { sanitizeAvatarSelection } from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import { computeMmsKlausurGrade, pointsForPosition } from '~/types/race'
import type { RaceResults, RaceResultEntry } from '~/types/race'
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
import type { FollowCameraState } from '~/utils/followCamera'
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
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    gameMode?: GameModeId
    chaosRules?: ChaosRuleId[]
    aiBots?: AiBotConfig[]
    mmsState?: MmsKlausurState | null
    raceId: string
    /** When true, local 2-4P splitscreen racers compete inside an online multiplayer room. */
    isOnlineMode?: boolean
    remotePlayers?: RemotePlayerEntry[]
    gridIndicesByPlayerId?: Record<string, number>
  }>(),
  {
    carsById: () => ({}),
    canDrive: true,
    splitLayout2P: 'horizontal',
    speedClass: '100cc',
    mirrored: false,
    gameMode: 'grand_prix',
    chaosRules: () => [],
    aiBots: () => [],
    mmsState: null,
    isOnlineMode: false,
    remotePlayers: () => [],
    gridIndicesByPlayerId: () => ({})
  }
)

const emit = defineEmits<{
  hudsUpdate: [huds: LocalPlayerHudState[]]
  finishCountdown: [remainingMs: number | null]
  raceComplete: [results: RaceResults]
  raceEvent: [event: Omit<RaceFeedEvent, 'createdAt'>]
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'> & { playerId: string }]
  lapProgress: [payload: { playerId: string, lap: number, checkpoint: number, bestLapMs: number | null }]
  playerFinish: [payload: { playerId: string, timeMs: number, bestLapMs: number | null }]
  useItem: [payload: {
    playerId: string
    item: ItemId
    targetId?: string
    isSelfFirst?: boolean
    pos?: [number, number, number]
    rotY?: number
    hazardId?: string
  }]
  hazardHit: [hazardId: string]
  rammbockHit: [payload: { playerId: string, targetId: string, impulseX: number, impulseY: number, impulseZ: number }]
  mmsTagPass: [payload: { fromId: string, toId: string }]
  mmsStateUpdate: [state: MmsKlausurState | null]
  botsSnapshot: [bots: AiBotSnapshotEntry[]]
}>()

const chaosMods = computed(() => resolveChaosModifiers(props.chaosRules))
const effectiveGravity = computed<[number, number, number]>(() => {
  const base = props.course.meta.gravity || [0, -9.81, 0]
  return [base[0], base[1] * chaosMods.value.gravityMultiplier, base[2]]
})

const aiBotsRef = ref<InstanceType<typeof AiBotKarts> | null>(null)
const botSnapshots = ref<AiBotSnapshotEntry[]>([])
const racerPositionsForBots = ref<Array<{ id: string, x: number, y: number, z: number, progressScore: number }>>([])
const localMmsState = ref<MmsKlausurState | null>(null)
const activeMmsState = computed<MmsKlausurState | null>(() =>
  props.isOnlineMode ? (props.mmsState ?? null) : localMmsState.value
)
let lastMmsPassEmitMs = 0
let localMmsHudEmitAt = 0

const { renderer, scene, sizes } = useTresContext()
const { keys } = useSharedKeyboardState()
const { playFaceSound } = useFaceSounds()
const raceAudio = useRaceAudio()
const gameMusic = useGameMusic()
const achievements = useAchievements()
achievements.resetRunClean()
if (props.players.length >= 2) {
  void achievements.recordEvent({ type: 'splitscreen_started', displayName: props.players[0]?.name })
}
const getRoundParticipantCount = () =>
  racers.length
  + (props.isOnlineMode ? activeRemoteRacers.value.filter(p => p.status === 'racing').length : 0)
  + props.aiBots.length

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

const readySolidColliderIds = ref<Set<string>>(new Set())
const allSolidCollidersReady = computed(() => {
  const cols = solidColliders.value
  if (cols.length === 0) return true
  const ready = readySolidColliderIds.value
  return cols.every(c => ready.has(c.id))
})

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

function snapRacerBodyToTransform(rawBody: NonNullable<ExposedRigidBody['instance']>, t: TransformData, extraY = 0.16) {
  const floorY = allSolidCollidersReady.value
    ? getSafeFloorYForTransform(t)
    : t.pos[1]
  rawBody.setTranslation({ x: t.pos[0], y: floorY + extraY, z: t.pos[2] }, true)
  rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
  rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
  rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
}

function getCarForPlayer(p: LocalPlayerConfig): CarData {
  return props.carsById?.[p.kartId] ?? fallbackCar
}

function getColliderRadiusForPlayer(p: LocalPlayerConfig): number {
  const car = getCarForPlayer(p)
  return Math.max(0.45, (car.meta.collider.size[1] || 1.3) * 0.45)
}

const activeRemoteRacers = computed(() =>
  (props.remotePlayers || []).filter(p => p.status !== 'waiting')
)

function getSpawnForPlayer(cfg: LocalPlayerConfig, fallbackIdx: number): TransformData {
  const gridIdx = props.gridIndicesByPlayerId?.[cfg.id] ?? fallbackIdx
  return getGridTransform(props.course, gridIdx)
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
  spawnGrounded: boolean

  // Race progression
  currentLap: number
  passedCheckpoints: Set<string>
  lastCheckpointOrder: number
  boostRemaining: number
  boostBonusSpeed: number
  spinOutRemaining: number
  heldItemId: ItemId | null
  itemEffects: ActiveItemEffectsState
  eduroamTickTimer: number
  kaffeeSpamCooldown: number
  statusBanner: string | null
  statusBannerTimer: number
  wasUseItemPressed: boolean
  wasUnstuckPressed: boolean
  unstuckCooldown: number
  raceFinished: boolean
  finishTimeMs: number | null
  finishOrderIdx: number
  lapStartPerfMs: number | null
  bestLapMs: number | null

  // Camera & arcade juice state
  camState: FollowCameraState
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
  const spawn = getSpawnForPlayer(cfg, idx)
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
      shieldActive: false,
      impactJolt: 0
    },
    spawn,
    lastRespawnTransform: spawn,
    body: null,
    spawnApplied: false,
    spawnGrounded: false,

    currentLap: 1,
    passedCheckpoints: new Set<string>(),
    lastCheckpointOrder: -1,
    boostRemaining: 0,
    boostBonusSpeed: 0,
    spinOutRemaining: 0,
    heldItemId: null,
    itemEffects: createEmptyItemEffects(),
    eduroamTickTimer: 0,
    kaffeeSpamCooldown: 0,
    statusBanner: null,
    statusBannerTimer: 0,
    wasUseItemPressed: false,
    wasUnstuckPressed: false,
    unstuckCooldown: 0,
    raceFinished: false,
    finishTimeMs: null,
    finishOrderIdx: 99,
    lapStartPerfMs: null,
    bestLapMs: null,

    camState: createFollowCameraState(
      [spawn.pos[0], spawn.pos[1] + 5, spawn.pos[2] + 10],
      [spawn.pos[0], spawn.pos[1], spawn.pos[2]],
      58
    ),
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

// Shared item box cooldowns, 3D VR teleport beams & dropped Fanta bottles across all local players
const itemCooldowns = ref<Record<string, number>>({})
const activeVrBeams = ref<VrTeleportBeamEffect[]>([])
const activeTrackHazards = ref<TrackHazardEntry[]>([])
const MAX_TRACK_HAZARDS = 14
const SPIN_OUT_DURATION_SEC = 1.15

// Shared race clock, finish & overtake tracking
let raceStartPerfMs: number | null = null
let firstFinisherPerfMs: number | null = null
let finishCounter = 0
let raceCompletedEmitted = false
let lastHudEmit = 0
let lastTransformSync = 0
let shakeClock = 0
const FINISH_TIMEOUT_MS = 16000
const pairCollisionCooldowns = new Map<string, number>()
const pairAheadSign = new Map<string, number>()
const pairOvertakeCooldowns = new Map<string, number>()

const bgClearColor = new THREE.Color('#0b0e1f')
const prevClearColor = new THREE.Color()

function pushFeedEvent(ev: Omit<RaceFeedEvent, 'createdAt'>) {
  emit('raceEvent', ev)
}

function addVrBeam(from: [number, number, number], to: [number, number, number]) {
  activeVrBeams.value = [
    ...activeVrBeams.value,
    {
      id: `vr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      from,
      to,
      createdAtMs: performance.now(),
      durationMs: 1450
    }
  ]
}

function showBanner(r: RacerRuntime, text: string, duration = 1.9) {
  r.statusBanner = text
  r.statusBannerTimer = duration
}

function triggerBoost(r: RacerRuntime, durationSec: number, bonusSpeed: number, banner: string, audioStrength = 1) {
  r.boostRemaining = Math.max(r.boostRemaining, durationSec)
  r.boostBonusSpeed = Math.max(r.boostBonusSpeed, bonusSpeed)
  r.lastBoostIntensity = Math.min(1, Math.max(r.lastBoostIntensity, 0.7 + bonusSpeed / 30))
  r.camState.trauma = Math.min(1, r.camState.trauma + Math.min(0.6, 0.34 + bonusSpeed * 0.015))
  showBanner(r, banner, Math.max(1.1, durationSec))
  raceAudio.playBoost(audioStrength)
  gameMusic.triggerEvent('boost')
  playFaceSound(r.config.avatar.faceId, 'boost')
  r.controller.rumble(Math.round(180 + durationSec * 90), 0.65, 0.5)
}

function respawnRacer(r: RacerRuntime, bannerText = 'RESPAWNED!') {
  if (!r.body) return
  const t = r.lastRespawnTransform || r.spawn
  snapRacerBodyToTransform(r.body, t, 0.28)
  r.boostRemaining = 0
  r.boostBonusSpeed = 0
  r.spinOutRemaining = 0
  showBanner(r, bannerText, 1.8)
  playFaceSound(r.config.avatar.faceId, 'respawn')
}

function getRankedRacers(): RacerRuntime[] {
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
  return scored.map(s => s.r)
}

interface CombinedStandingEntry {
  id: string
  name: string
  score: number
  finished: boolean
  finishOrderIdx: number
}

function getCombinedStandings(): CombinedStandingEntry[] {
  const cps = sortedCheckpoints.value
  const list: CombinedStandingEntry[] = racers.map(r => ({
    id: r.config.id,
    name: r.config.name,
    score: computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos),
    finished: r.raceFinished,
    finishOrderIdx: r.finishOrderIdx
  }))

  if (props.isOnlineMode) {
    for (const peer of activeRemoteRacers.value) {
      if (peer.status !== 'racing') continue
      list.push({
        id: peer.id,
        name: peer.name,
        score: computeProgressScore(cps, peer.race?.lap ?? 1, peer.race?.checkpoint ?? 0, peer.state),
        finished: Boolean(peer.race?.finished),
        finishOrderIdx: 50
      })
    }
  }

  list.sort((a, b) => {
    if (a.finished && b.finished) return a.finishOrderIdx - b.finishOrderIdx
    if (a.finished) return -1
    if (b.finished) return 1
    return b.score - a.score
  })
  return list
}

function computeAllPositions(): Map<string, number> {
  const combined = getCombinedStandings()
  const map = new Map<string, number>()
  combined.forEach((entry, idx) => {
    map.set(entry.id, idx + 1)
  })
  return map
}

function spawnTrackHazard(hazard: TrackHazardEntry) {
  if (activeTrackHazards.value.some(h => h.id === hazard.id)) return
  const next = [...activeTrackHazards.value, { ...hazard, createdAtMs: performance.now() }]
  while (next.length > MAX_TRACK_HAZARDS) next.shift()
  activeTrackHazards.value = next
}

function removeTrackHazard(hazardId: string) {
  const filtered = activeTrackHazards.value.filter(h => h.id !== hazardId)
  if (filtered.length !== activeTrackHazards.value.length) {
    activeTrackHazards.value = filtered
  }
}

function applyIncomingItemEffect(eff: IncomingItemEffect) {
  if (eff.kind === 'overhead_projector') {
    const dur = eff.durationSec || 3.4
    let blindedAny = false
    for (const r of racers) {
      if (r.config.id === eff.attackerId || r.raceFinished) continue
      r.itemEffects.projectorBlindDuration = dur
      r.itemEffects.projectorBlindRemaining = dur
      r.itemEffects.projectorCaption = eff.caption || getProjectorCaptions()[0] || 'GEBLENDET!'
      r.itemEffects.projectorAttacker = eff.attackerName
      r.camState.trauma = Math.min(1, r.camState.trauma + 0.45)
      r.controller.rumble(220, 0.5, 0.4)
      blindedAny = true
    }
    if (blindedAny) raceAudio.playProjectorFlash()
    return
  }

  if (eff.kind === 'klausuren' && eff.targetId) {
    const victim = racers.find(r => r.config.id === eff.targetId)
    if (!victim) {
      aiBotsRef.value?.applyBotEffect(eff.targetId, 'klausuren', { durationSec: eff.durationSec || 3.6 })
      return
    }
    victim.itemEffects.klausurenRemaining = eff.durationSec || 3.6
    victim.itemEffects.klausurenSeed = eff.seed ?? Math.floor(Math.random() * 10000)
    victim.itemEffects.klausurenAttacker = eff.attackerName
    victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.38)
    victim.controller.rumble(200, 0.6, 0.45)
    showBanner(victim, 'KLAUSUREN-STAPEL!', 2.0)
    raceAudio.playKlausurSlap()
    playFaceSound(victim.config.avatar.faceId, 'wallCollision')
    return
  }

  if (eff.kind === 'eduroam_lag' && eff.targetId) {
    const victim = racers.find(r => r.config.id === eff.targetId)
    if (!victim) {
      aiBotsRef.value?.applyBotEffect(eff.targetId, 'eduroam_lag', { durationSec: eff.durationSec || 2.8 })
      return
    }
    victim.itemEffects.eduroamLagRemaining = Math.max(victim.itemEffects.eduroamLagRemaining, eff.durationSec || 2.8)
    victim.itemEffects.eduroamLagAttacker = eff.attackerName
    victim.eduroamTickTimer = 0.28
    victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.3)
    raceAudio.playKlausurSlap()
    showBanner(victim, 'EDUROAM 999 ms!', 1.8)
    victim.controller.rumble(180, 0.45, 0.35)
    return
  }

  if (eff.kind === 'rammbock_knockback' && eff.targetId) {
    const victim = racers.find(r => r.config.id === eff.targetId)
    if (!victim) {
      if (eff.impulse) {
        aiBotsRef.value?.applyBotEffect(eff.targetId, 'knockback', {
          impulseX: eff.impulse[0],
          impulseY: eff.impulse[1],
          impulseZ: eff.impulse[2]
        })
      }
      return
    }
    if (!victim.body || !eff.impulse) return
    const cur = victim.body.linvel()
    victim.body.setLinvel(
      {
        x: cur.x * 0.25 + eff.impulse[0],
        y: Math.max(cur.y, eff.impulse[1]),
        z: cur.z * 0.25 + eff.impulse[2]
      },
      true
    )
    victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.85)
    victim.impactFlash = 1
    victim.impactJolt = 1
    raceAudio.playRammbockSmash()
    showBanner(victim, `GERAMMT VON ${eff.attackerName}!`, 2.0)
    playFaceSound(victim.config.avatar.faceId, 'playerCollision')
    victim.controller.rumble(320, 0.9, 0.9)
  }
}

function applyVrTeleportSwap(swap: IncomingVrTeleportSwap) {
  addVrBeam(swap.fromPos, swap.toPos)
  raceAudio.playVrTeleport()
  if (props.aiBots.some(b => b.id === swap.actorId)) {
    aiBotsRef.value?.teleportBot(swap.actorId, swap.actorNewState, swap.actorNewLap, swap.actorNewCheckpoint)
  }
  if (props.aiBots.some(b => b.id === swap.targetId)) {
    aiBotsRef.value?.teleportBot(swap.targetId, swap.targetNewState, swap.targetNewLap, swap.targetNewCheckpoint)
  }
  const nonFinishCps = sortedCheckpoints.value.filter(cp => !cp.isFinishLine && cp.order !== 0)

  const applyToRacer = (r: RacerRuntime, isActor: boolean) => {
    const newState = isActor ? swap.actorNewState : swap.targetNewState
    const newLap = isActor ? swap.actorNewLap : swap.targetNewLap
    const newCp = isActor ? swap.actorNewCheckpoint : swap.targetNewCheckpoint
    if (r.body) {
      r.body.setTranslation({ x: newState.x, y: newState.y + 0.65, z: newState.z }, true)
      r.body.setRotation({ x: newState.qx, y: newState.qy, z: newState.qz, w: newState.qw }, true)
      r.body.setLinvel({ x: newState.vx, y: Math.max(0, newState.vy), z: newState.vz }, true)
      r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    }
    r.livePos = { x: newState.x, y: newState.y + 0.65, z: newState.z }
    r.currentLap = Math.max(1, newLap)
    r.passedCheckpoints.clear()
    for (let i = 0; i < Math.min(newCp, nonFinishCps.length); i++) {
      const cp = nonFinishCps[i]!
      r.passedCheckpoints.add(cp.id)
      r.lastCheckpointOrder = cp.order
      r.lastRespawnTransform = cp.transform
    }
    r.itemEffects.vrTeleportFlash = 1
    r.camState.trauma = Math.min(1, r.camState.trauma + 0.55)
    r.controller.rumble(240, 0.7, 0.6)
    showBanner(r, isActor ? 'VR TELEPORT SWAP!' : 'VR-TELEPORTIERT!', 2.2)
    playFaceSound(r.config.avatar.faceId, isActor ? 'boost' : 'respawn')
  }

  for (const r of racers) {
    if (r.config.id === swap.actorId) applyToRacer(r, true)
    else if (r.config.id === swap.targetId) applyToRacer(r, false)
  }
}

function applyKlausuraufsichtEvent(ev: KlausuraufsichtTriggerPayload) {
  if (ev.eventId === 'randomize_items') {
    aiBotsRef.value?.randomizeBotItems()
    const positions = computeAllPositions()
    const total = racers.length + activeRemoteRacers.value.filter(p => p.status === 'racing').length + botSnapshots.value.length
    for (const r of racers) {
      if (r.raceFinished) continue
      r.heldItemId = rollRandomItem(positions.get(r.config.id) ?? 1, total, props.chaosRules)
      showBanner(r, `AUFSICHT: ${ITEM_DEFINITIONS[r.heldItemId].shortName}!`, 2.0)
    }
    raceAudio.playItemPickup()
    return
  }

  if (ev.eventId === 'taeuschungsversuch' && ev.leaderId) {
    const target = racers.find(r => r.config.id === ev.leaderId)
    if (target) {
      target.itemEffects.taeuschungRemaining = ev.durationSec ?? 3.0
      target.boostRemaining = 0
      target.boostBonusSpeed = 0
      raceAudio.playKlausurSlap()
      showBanner(target, 'TÄUSCHUNGSVERSUCH!', 2.8)
      target.controller.rumble(300, 0.85, 0.85)
    } else if (props.aiBots.some(b => b.id === ev.leaderId)) {
      aiBotsRef.value?.applyBotEffect(ev.leaderId, 'taeuschung', { durationSec: ev.durationSec ?? 3.0 })
    }
    return
  }

  if (ev.eventId === 'nachschreibetermin' && ev.lastId) {
    const target = racers.find(r => r.config.id === ev.lastId)
    if (target) {
      target.itemEffects.kaffeeFlatrateRemaining = 4.5
      target.kaffeeSpamCooldown = 0.45
      triggerBoost(target, 1.0, 15.5, 'NACHSCHREIBETERMIN!', 1.25)
    } else if (props.aiBots.some(b => b.id === ev.lastId)) {
      aiBotsRef.value?.applyBotEffect(ev.lastId, 'boost', { durationSec: 3.5 })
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

function activateLocalItem(r: RacerRuntime, item: ItemId) {
  const ranked = getRankedRacers()
  const activeRanked = ranked.filter(x => !x.raceFinished)
  const myIdx = activeRanked.indexOf(r)

  if (item === 'fanta_bottle') {
    if (!r.body) return
    const pos = r.body.translation()
    const rot = r.body.rotation()
    const fx = -2 * (rot.x * rot.z + rot.w * rot.y)
    const fz = -(1 - 2 * (rot.x * rot.x + rot.y * rot.y))
    const len = Math.hypot(fx, fz) || 1
    const dropPos: [number, number, number] = [
      pos.x - (fx / len) * 3.2,
      pos.y,
      pos.z - (fz / len) * 3.2
    ]
    const rotY = Math.atan2(fx, fz)
    const hazardId = `fanta-${r.config.id}-${Date.now().toString(36)}`
    spawnTrackHazard({
      id: hazardId,
      kind: 'fanta_bottle',
      ownerId: r.config.id,
      ownerName: r.config.name,
      ownerFaceId: r.config.avatar.faceId,
      pos: dropPos,
      rotY,
      createdAtMs: performance.now()
    })

    showBanner(r, 'FANTA ABGEWORFEN!', 1.7)
    raceAudio.playFantaDrop()
    playFaceSound(r.config.avatar.faceId, 'boost')
    r.controller.rumble(90, 0.25, 0.2)
    if (props.isOnlineMode) {
      emit('useItem', { playerId: r.config.id, item: 'fanta_bottle', pos: dropPos, rotY, hazardId })
    } else {
      pushFeedEvent({
        id: `fdrop-${r.config.id}-${Date.now()}`,
        text: formatRaceEventMessage('fantaDrop', { actor: r.config.name }),
        badge: 'FANTA',
        icon: 'i-lucide-cup-soda',
        accent: 'yellow',
        faceId: r.config.avatar.faceId
      })
    }
    return
  }

  if (item === 'mushroom') {
    triggerBoost(r, 1.45, 16, 'ESPRESSO BOOST!', 1.2)
    pushFeedEvent({
      id: `boost-${r.config.id}-${Date.now()}`,
      text: formatRaceEventMessage('mushroomBoost', { actor: r.config.name }),
      badge: 'BOOST',
      icon: 'i-lucide-flame',
      accent: 'magenta',
      faceId: r.config.avatar.faceId
    })
    return
  }

  if (item === 'rammbock') {
    r.itemEffects.rammbockRemaining = 4.8
    showBanner(r, 'RAMMBOCK!', 2.0)
    raceAudio.playRammbockActivate()
    r.camState.trauma = Math.min(1, r.camState.trauma + 0.32)
    playFaceSound(r.config.avatar.faceId, 'boost')
    r.controller.rumble(200, 0.5, 0.6)
    if (props.isOnlineMode) {
      emit('useItem', { playerId: r.config.id, item: 'rammbock' })
    } else {
      pushFeedEvent({
        id: `ram-${r.config.id}-${Date.now()}`,
        text: formatRaceEventMessage('rammbockActivate', { actor: r.config.name }),
        badge: 'RAMMBOCK',
        icon: 'i-lucide-shield-alert',
        accent: 'violet',
        faceId: r.config.avatar.faceId
      })
    }
    return
  }

  if (item === 'kaffee_flatrate') {
    r.itemEffects.kaffeeFlatrateRemaining = 4.5
    r.kaffeeSpamCooldown = 0.45
    triggerBoost(r, 1.0, 15.5, 'KAFFEE-FLATRATE!', 1.25)
    if (props.isOnlineMode) {
      emit('useItem', { playerId: r.config.id, item: 'kaffee_flatrate' })
    } else {
      pushFeedEvent({
        id: `kaffee-${r.config.id}-${Date.now()}`,
        text: formatRaceEventMessage('kaffeeFlatrate', { actor: r.config.name }),
        badge: 'FLATRATE',
        icon: 'i-lucide-coffee',
        accent: 'yellow',
        faceId: r.config.avatar.faceId
      })
    }
    return
  }

  if (item === 'eduroam_lag') {
    if (props.isOnlineMode) {
      const combined = getCombinedStandings()
      const idx = combined.findIndex(e => e.id === r.config.id)
      const victimEntry = idx > 0 ? combined[idx - 1] : combined[1]
      const targetId = victimEntry && victimEntry.id !== r.config.id ? victimEntry.id : undefined
      showBanner(r, targetId ? `EDUROAM AN ${victimEntry!.name}!` : 'EDUROAM-LAG!', 1.8)
      raceAudio.playKlausurSlap()
      playFaceSound(r.config.avatar.faceId, 'boost')
      emit('useItem', { playerId: r.config.id, item: 'eduroam_lag', targetId })
      return
    }
    const victim = myIdx > 0 ? activeRanked[myIdx - 1] : activeRanked[1]
    if (victim && victim !== r) {
      victim.itemEffects.eduroamLagRemaining = 2.8
      victim.itemEffects.eduroamLagAttacker = r.config.name
      victim.eduroamTickTimer = 0.28
      victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.3)
      raceAudio.playKlausurSlap()
      showBanner(r, `EDUROAM -> ${victim.config.name}!`, 1.8)
      showBanner(victim, 'EDUROAM 999 ms!', 1.9)
      victim.controller.rumble(180, 0.45, 0.35)
      pushFeedEvent({
        id: `edu-${r.config.id}-${Date.now()}`,
        text: formatRaceEventMessage('eduroamHit', { actor: r.config.name, target: victim.config.name }),
        badge: 'EDUROAM 999ms',
        icon: 'i-lucide-wifi-off',
        accent: 'cyan',
        faceId: r.config.avatar.faceId
      })
    }
    return
  }

  if (props.isOnlineMode) {
    // Delegate race-wide targeted items to the authoritative server so remote + couch racers all interact!
    const combinedActive = getCombinedStandings().filter(s => !s.finished)
    const cIdx = combinedActive.findIndex(s => s.id === r.config.id)
    if (item === 'overhead_projector') {
      showBanner(r, 'PROJEKTOR AN!', 2.0)
      raceAudio.playProjectorFlash()
      playFaceSound(r.config.avatar.faceId, 'boost')
      emit('useItem', { playerId: r.config.id, item: 'overhead_projector' })
      return
    }
    if (item === 'klausuren') {
      let target = cIdx > 0 ? combinedActive[cIdx - 1] : combinedActive[1]
      if (target?.id === r.config.id) target = undefined
      showBanner(r, target ? `KLAUSUR -> ${target.name}!` : 'KLAUSUR!', 1.9)
      raceAudio.playKlausurSlap()
      playFaceSound(r.config.avatar.faceId, 'boost')
      emit('useItem', { playerId: r.config.id, item: 'klausuren', targetId: target?.id })
      return
    }
    if (item === 'vr_teleport') {
      const isSelfFirst = cIdx === 0
      const others = combinedActive.filter(s => s.id !== r.config.id)
      const swapTarget = isSelfFirst ? others[others.length - 1] : others[0]
      if (combinedActive.length >= 2 && cIdx === combinedActive.length - 1 && !isSelfFirst && swapTarget) {
        achievements.markVrLastToFirstSwap()
      }
      showBanner(r, isSelfFirst ? 'SWAP MIT LETZTEM!' : 'VR TELEPORT -> #1!', 2.2)
      emit('useItem', {
        playerId: r.config.id,
        item: 'vr_teleport',
        targetId: swapTarget?.id,
        isSelfFirst
      })
      return
    }
  }

  if (item === 'overhead_projector') {
    const captions = getProjectorCaptions()
    const caption = captions[Math.floor(Math.random() * captions.length)] || 'BLINDED BY LIGHT!'
    showBanner(r, 'PROJEKTOR AN!', 2.0)
    raceAudio.playProjectorFlash()
    playFaceSound(r.config.avatar.faceId, 'boost')
    for (const victim of racers) {
      if (victim === r || victim.raceFinished) continue
      victim.itemEffects.projectorBlindDuration = 3.4
      victim.itemEffects.projectorBlindRemaining = 3.4
      victim.itemEffects.projectorCaption = caption
      victim.itemEffects.projectorAttacker = r.config.name
      victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.45)
      victim.controller.rumble(220, 0.5, 0.4)
    }
    pushFeedEvent({
      id: `proj-${r.config.id}-${Date.now()}`,
      text: formatRaceEventMessage('overheadProjector', { actor: r.config.name }),
      badge: 'PROJEKTOR',
      icon: 'i-lucide-sun',
      accent: 'yellow',
      faceId: r.config.avatar.faceId
    })
    return
  }

  if (item === 'klausuren') {
    const victim = myIdx > 0 ? activeRanked[myIdx - 1] : activeRanked[1]
    if (victim && victim !== r) {
      victim.itemEffects.klausurenRemaining = 3.6
      victim.itemEffects.klausurenSeed = Math.floor(Math.random() * 10000)
      victim.itemEffects.klausurenAttacker = r.config.name
      victim.camState.trauma = Math.min(1, victim.camState.trauma + 0.38)
      victim.controller.rumble(200, 0.6, 0.45)
      showBanner(r, `KLAUSUR -> ${victim.config.name}!`, 1.9)
      showBanner(victim, 'KLAUSUREN-STAPEL!', 2.0)
      raceAudio.playKlausurSlap()
      playFaceSound(victim.config.avatar.faceId, 'wallCollision')
      pushFeedEvent({
        id: `kl-${r.config.id}-${Date.now()}`,
        text: formatRaceEventMessage('klausurenHit', { actor: r.config.name, target: victim.config.name }),
        badge: 'KLAUSUR 5,0',
        icon: 'i-lucide-file-warning',
        accent: 'yellow',
        faceId: r.config.avatar.faceId
      })
    }
    return
  }

  if (item === 'vr_teleport') {
    if (activeRanked.length < 2 || !r.body) return
    const isSelfFirst = activeRanked[0] === r
    const target = isSelfFirst ? activeRanked[activeRanked.length - 1] : activeRanked[0]
    if (!target || target === r || !target.body) return
    if (activeRanked[activeRanked.length - 1] === r && !isSelfFirst) {
      achievements.markVrLastToFirstSwap()
    }

    const aPos = r.body.translation()
    const aRot = r.body.rotation()
    const aVel = r.body.linvel()
    const tPos = target.body.translation()
    const tRot = target.body.rotation()
    const tVel = target.body.linvel()

    // Spawn 3D parabolic cyan VR teleport beam between both karts!
    addVrBeam([aPos.x, aPos.y, aPos.z], [tPos.x, tPos.y, tPos.z])

    // Swap physics transforms & velocities
    r.body.setTranslation({ x: tPos.x, y: tPos.y + 0.65, z: tPos.z }, true)
    r.body.setRotation({ x: tRot.x, y: tRot.y, z: tRot.z, w: tRot.w }, true)
    r.body.setLinvel({ x: tVel.x, y: Math.max(0, tVel.y), z: tVel.z }, true)
    r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)

    target.body.setTranslation({ x: aPos.x, y: aPos.y + 0.65, z: aPos.z }, true)
    target.body.setRotation({ x: aRot.x, y: aRot.y, z: aRot.z, w: aRot.w }, true)
    target.body.setLinvel({ x: aVel.x, y: Math.max(0, aVel.y), z: aVel.z }, true)
    target.body.setAngvel({ x: 0, y: 0, z: 0 }, true)

    r.livePos = { x: tPos.x, y: tPos.y + 0.65, z: tPos.z }
    target.livePos = { x: aPos.x, y: aPos.y + 0.65, z: aPos.z }

    // Swap lap, checkpoint progress & respawn transforms so standings swap cleanly!
    const tmpLap = r.currentLap
    const tmpCps = new Set(r.passedCheckpoints)
    const tmpOrder = r.lastCheckpointOrder
    const tmpRespawn = r.lastRespawnTransform

    r.currentLap = target.currentLap
    r.passedCheckpoints = new Set(target.passedCheckpoints)
    r.lastCheckpointOrder = target.lastCheckpointOrder
    r.lastRespawnTransform = target.lastRespawnTransform

    target.currentLap = tmpLap
    target.passedCheckpoints = tmpCps
    target.lastCheckpointOrder = tmpOrder
    target.lastRespawnTransform = tmpRespawn

    r.itemEffects.vrTeleportFlash = 1
    target.itemEffects.vrTeleportFlash = 1
    r.camState.trauma = Math.min(1, r.camState.trauma + 0.55)
    target.camState.trauma = Math.min(1, target.camState.trauma + 0.55)
    r.controller.rumble(240, 0.7, 0.6)
    target.controller.rumble(240, 0.7, 0.6)

    showBanner(r, isSelfFirst ? 'SWAP MIT LETZTEM!' : 'VR TELEPORT -> #1!', 2.2)
    showBanner(target, 'VR-TELEPORTIERT!', 2.2)
    raceAudio.playVrTeleport()
    playFaceSound(r.config.avatar.faceId, 'boost')
    playFaceSound(target.config.avatar.faceId, 'respawn')

    pushFeedEvent({
      id: `vr-${r.config.id}-${Date.now()}`,
      text: formatRaceEventMessage(
        isSelfFirst ? 'vrTeleportFirstToLast' : 'vrTeleportSwap',
        { actor: r.config.name, target: target.config.name }
      ),
      badge: 'VR TELEPORT',
      icon: 'i-lucide-sparkles',
      accent: 'cyan',
      faceId: r.config.avatar.faceId
    })
  }
}

function finalizeLocalRace() {
  if (raceCompletedEmitted) return
  raceCompletedEmitted = true
  emit('finishCountdown', null)

  const ranked = getRankedRacers()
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
      pairAheadSign.clear()
      raceAudio.playCountdown(true)
      gameMusic.triggerEvent('raceGo')
      for (const r of racers) {
        r.lapStartPerfMs = now
        showBanner(r, 'GO!', 1.3)
        r.camState.trauma = Math.min(1, r.camState.trauma + 0.28)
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
  let rects: ViewportRect[]
  if (count === 2) {
    if (props.splitLayout2P === 'vertical') {
      rects = [
        { x: 0, y: 0, w: halfW, h: totalH },
        { x: halfW, y: 0, w: totalW - halfW, h: totalH }
      ]
    } else {
      // Horizontal (Top = P1, Bottom = P2) — WebGL y=0 is bottom!
      rects = [
        { x: 0, y: halfH, w: totalW, h: totalH - halfH },
        { x: 0, y: 0, w: totalW, h: halfH }
      ]
    }
  } else {
    // 3 or 4 players: 2x2 grid (Top-Left P1, Top-Right P2, Bottom-Left P3, Bottom-Right P4)
    rects = [
      { x: 0, y: halfH, w: halfW, h: totalH - halfH },
      { x: halfW, y: halfH, w: totalW - halfW, h: totalH - halfH },
      { x: 0, y: 0, w: halfW, h: halfH },
      { x: halfW, y: 0, w: totalW - halfW, h: halfH }
    ].slice(0, count)
  }

  // In Mirrored mode the canvas is CSS scaleX(-1) flipped; mirror scissor X so each player stays in their quadrant!
  if (props.mirrored) {
    return rects.map(rect => ({
      ...rect,
      x: totalW - rect.x - rect.w
    }))
  }
  return rects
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
      const monitorX = props.mirrored ? 0 : halfW
      const monitorW = props.mirrored ? halfW : totalW - halfW
      const prevColor = gl.getClearColor(prevClearColor)
      const prevAlpha = gl.getClearAlpha()
      gl.setViewport(monitorX, 0, monitorW, halfH)
      gl.setScissor(monitorX, 0, monitorW, halfH)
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
  const nowMs = performance.now()
  const cps = sortedCheckpoints.value
  const totalLaps = Math.max(1, props.course.meta.laps || 3)
  const classSpec = getSpeedClassConfig(props.speedClass)

  // Expire finished 3D VR teleport beams
  if (activeVrBeams.value.length > 0) {
    const alive = activeVrBeams.value.filter(b => nowMs - b.createdAtMs < b.durationMs)
    if (alive.length !== activeVrBeams.value.length) {
      activeVrBeams.value = alive
    }
  }

  let maxSpeedRatio = 0
  let anyBoosting = false
  let anyDrifting = false
  let maxDriftTier = 0
  let anyFinalLap = false
  let anyDriving = false

  const livePositions = computeAllPositions()

  for (const r of racers) {
    if (r.statusBannerTimer > 0) {
      r.statusBannerTimer = Math.max(0, r.statusBannerTimer - dt)
      if (r.statusBannerTimer === 0) r.statusBanner = null
    }

    // Decay per-player item effects & spin-out timers
    if (r.spinOutRemaining > 0) {
      r.spinOutRemaining = Math.max(0, r.spinOutRemaining - dt)
    }
    if (r.itemEffects.projectorBlindRemaining > 0) {
      r.itemEffects.projectorBlindRemaining = Math.max(0, r.itemEffects.projectorBlindRemaining - dt)
    }
    if (r.itemEffects.klausurenRemaining > 0) {
      r.itemEffects.klausurenRemaining = Math.max(0, r.itemEffects.klausurenRemaining - dt)
    }
    if (r.itemEffects.rammbockRemaining > 0) {
      r.itemEffects.rammbockRemaining = Math.max(0, r.itemEffects.rammbockRemaining - dt)
    }
    if (r.itemEffects.vrTeleportFlash > 0) {
      r.itemEffects.vrTeleportFlash = Math.max(0, r.itemEffects.vrTeleportFlash - dt * 2.1)
    }
    if (r.itemEffects.eduroamLagRemaining > 0) {
      r.itemEffects.eduroamLagRemaining = Math.max(0, r.itemEffects.eduroamLagRemaining - dt)
    }
    if (r.itemEffects.kaffeeFlatrateRemaining > 0) {
      r.itemEffects.kaffeeFlatrateRemaining = Math.max(0, r.itemEffects.kaffeeFlatrateRemaining - dt)
    }
    if (r.itemEffects.taeuschungRemaining > 0) {
      r.itemEffects.taeuschungRemaining = Math.max(0, r.itemEffects.taeuschungRemaining - dt)
    }
    if (r.kaffeeSpamCooldown > 0) {
      r.kaffeeSpamCooldown = Math.max(0, r.kaffeeSpamCooldown - dt)
    }

    const rawBody = r.body
    if (!rawBody) continue

    // Keep every kart pinned above the grid until all solid GLB trimesh colliders are ready
    if (!allSolidCollidersReady.value) {
      const t = r.spawn
      rawBody.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.35, z: t.pos[2] }, true)
      rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
      rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
      r.spawnGrounded = false
      continue
    }

    if (!r.spawnGrounded) {
      r.spawnGrounded = true
      snapRacerBodyToTransform(rawBody, r.spawn, 0.14)
    }

    const pos = rawBody.translation()
    r.livePos = { x: pos.x, y: pos.y, z: pos.z }

    // Pre-GO countdown safety clamp so no splitscreen kart can sink below the starting floor
    if (!props.canDrive && !r.raceFinished) {
      const spawnFloorY = getSafeFloorYForTransform(r.spawn)
      if (pos.y < spawnFloorY - 0.12) {
        snapRacerBodyToTransform(rawBody, r.spawn, 0.14)
        continue
      }
    }

    // Per-player Unstuck / Respawn to Last Checkpoint key
    if (r.unstuckCooldown > 0) {
      r.unstuckCooldown = Math.max(0, r.unstuckCooldown - dt)
    }
    const unstuckPressed = r.controller.isUnstuckPressed()
    if (unstuckPressed && !r.wasUnstuckPressed && props.canDrive && !r.raceFinished && r.unstuckCooldown <= 0) {
      r.unstuckCooldown = 1.4
      respawnRacer(r, 'UNSTUCK -> CHECKPOINT!')
      void achievements.recordEvent({
        type: 'unstuck_used',
        displayName: r.config.name,
        participantCount: getRoundParticipantCount(),
        faceId: r.config.avatar.faceId
      })
      r.wasUnstuckPressed = true
      continue
    }
    r.wasUnstuckPressed = unstuckPressed

    if (pos.y < -45) {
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

    // Chaos rules, Klausuren-Stapel, Eduroam-Lag & spin-out speed effects
    const mods = chaosMods.value
    activeSpeedMult *= mods.speedMultiplier
    if (r.itemEffects.klausurenRemaining > 0) {
      activeSpeedMult *= 0.68
    }
    if (r.itemEffects.eduroamLagRemaining > 0) {
      activeSpeedMult *= 0.68
      r.eduroamTickTimer -= dt
      if (r.eduroamTickTimer <= 0 && props.canDrive && !r.raceFinished) {
        r.eduroamTickTimer = 0.44
        const rot = rawBody.rotation()
        const bx = 2 * (rot.x * rot.z + rot.w * rot.y)
        const bz = 1 - 2 * (rot.x * rot.x + rot.y * rot.y)
        const bLen = Math.hypot(bx, bz) || 1
        const dirX = bx / bLen
        const dirZ = bz / bLen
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
        r.camState.trauma = Math.min(1, r.camState.trauma + 0.2)
      }
    }
    if (r.spinOutRemaining > 0) {
      activeSpeedMult *= 0.34
      activeSlippiness = Math.max(activeSlippiness, 0.88)
    }

    // Evaluate Track Hazards (Fanta-Flasche slips!)
    if (props.canDrive && !r.raceFinished && activeTrackHazards.value.length > 0) {
      for (const h of activeTrackHazards.value) {
        if (h.ownerId === r.config.id && nowMs - h.createdAtMs < 650) continue
        const dx = pos.x - h.pos[0]
        const dy = pos.y - h.pos[1]
        const dz = pos.z - h.pos[2]
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= 2.9) {
          activeTrackHazards.value = activeTrackHazards.value.filter(item => item.id !== h.id)
          if (props.isOnlineMode) {
            emit('hazardHit', h.id)
          }
          if (r.itemEffects.rammbockRemaining > 0) {
            raceAudio.playRammbockSmash()
            r.camState.trauma = Math.min(1, r.camState.trauma + 0.22)
            showBanner(r, 'FANTA ZERTRÜMMERT!', 1.5)
            pushFeedEvent({
              id: `fsmash-${r.config.id}-${Date.now()}`,
              text: formatRaceEventMessage('fantaSmash', { actor: h.ownerName, victim: r.config.name }),
              badge: 'RAMMBOCK',
              icon: 'i-lucide-shield-alert',
              accent: 'violet',
              faceId: r.config.avatar.faceId
            })
          } else {
            r.spinOutRemaining = SPIN_OUT_DURATION_SEC
            r.boostRemaining = 0
            r.boostBonusSpeed = 0
            r.camState.trauma = Math.min(1, r.camState.trauma + 0.58)
            r.impactFlash = Math.min(1, Math.max(r.impactFlash, 0.72))
            r.impactJolt = 1
            raceAudio.playFantaSlip()
            showBanner(r, 'FANTA-AUSRUTSCHER!', 1.9)
            void achievements.recordEvent({
              type: 'fanta_slip',
              displayName: r.config.name,
              participantCount: getRoundParticipantCount(),
              faceId: r.config.avatar.faceId
            })
            playFaceSound(r.config.avatar.faceId, 'wallCollision')
            r.controller.rumble(260, 0.75, 0.65)
            pushFeedEvent({
              id: `fslip-${r.config.id}-${Date.now()}`,
              text: formatRaceEventMessage('fantaSlip', { actor: h.ownerName, victim: r.config.name }),
              badge: 'FANTA SLIP',
              icon: 'i-lucide-cup-soda',
              accent: 'magenta',
              faceId: r.config.avatar.faceId
            })
          }
          break
        }
      }
    }

    // Checkpoints & Laps (only in Grand Prix mode — MMS-Klausur is a 90s timed tag match!)
    if (!r.raceFinished && props.gameMode !== 'mms_klausur') {
      for (const cp of cps) {
        if (!isPointInsideTransform(pos, cp.transform, 1.1)) continue

        if (cp.isFinishLine || cp.order === 0) {
          const nonFinishTotal = Math.max(0, cps.length - 1)
          const requiredCount = nonFinishTotal > 6
            ? Math.max(4, Math.ceil(nonFinishTotal * 0.82))
            : nonFinishTotal
          const hasPassedRequired = nonFinishTotal === 0
            ? r.lastCheckpointOrder === 0
            : r.passedCheckpoints.size >= requiredCount

          if (hasPassedRequired && nonFinishTotal > 0) {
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
              achievements.markPlayerCrossedFinish()
              r.finishOrderIdx = finishCounter++
              r.finishTimeMs = raceStartPerfMs !== null
                ? Math.max(1000, Math.round(nowMs - raceStartPerfMs))
                : 0
              if (firstFinisherPerfMs === null) {
                firstFinisherPerfMs = nowMs
              }
              if (props.isOnlineMode) {
                emit('playerFinish', {
                  playerId: r.config.id,
                  timeMs: r.finishTimeMs,
                  bestLapMs: r.bestLapMs
                })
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
              if (props.isOnlineMode) {
                emit('lapProgress', {
                  playerId: r.config.id,
                  lap: r.currentLap,
                  checkpoint: 0,
                  bestLapMs: r.bestLapMs
                })
              }
              if (r.currentLap === totalLaps) {
                showBanner(r, `FINAL LAP! (${r.currentLap}/${totalLaps})`, 2.6)
                raceAudio.playLap(true)
                gameMusic.triggerEvent('finalLap')
                playFaceSound(r.config.avatar.faceId, 'finalLap')
                pushFeedEvent({
                  id: `fl-${r.config.id}-${Date.now()}`,
                  text: formatRaceEventMessage('finalLap', { actor: r.config.name }),
                  badge: 'FINAL LAP',
                  icon: 'i-lucide-flag',
                  accent: 'yellow',
                  faceId: r.config.avatar.faceId
                })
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
          if (props.isOnlineMode) {
            emit('lapProgress', {
              playerId: r.config.id,
              lap: r.currentLap,
              checkpoint: r.passedCheckpoints.size,
              bestLapMs: r.bestLapMs
            })
          }
        }
      }
    }

    // Shared Item Boxes (rolls from all 5 Campus Chaos items!)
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
        if (!r.heldItemId) {
          const rank = livePositions.get(r.config.id) ?? 1
          const totalField = props.isOnlineMode
            ? racers.length + activeRemoteRacers.value.filter(p => p.status === 'racing').length + botSnapshots.value.length
            : racers.length + botSnapshots.value.length
          r.heldItemId = rollRandomItem(rank, totalField, props.chaosRules)
          const def = ITEM_DEFINITIONS[r.heldItemId]
          showBanner(r, `${def.shortName}!`, 1.9)
          raceAudio.playItemPickup()
          gameMusic.triggerEvent('item')
          playFaceSound(r.config.avatar.faceId, 'itemPickup')
          r.controller.rumble(110, 0.3, 0.15)
        }
      }
    }

    // Use held item OR spam Kaffee-Flatrate boosts
    const usePressed = r.controller.isUseItemPressed()
    if (usePressed && !r.wasUseItemPressed && props.canDrive && !r.raceFinished && r.itemEffects.taeuschungRemaining <= 0) {
      if (r.itemEffects.kaffeeFlatrateRemaining > 0 && r.kaffeeSpamCooldown <= 0) {
        r.kaffeeSpamCooldown = 0.48
        triggerBoost(r, 0.85, 15.5, 'ESPRESSO SPAM!', 1.15)
        void achievements.recordEvent({
          type: 'item_used',
          itemId: 'kaffee_flatrate',
          displayName: r.config.name,
          participantCount: getRoundParticipantCount(),
          faceId: r.config.avatar.faceId
        })
      } else if (r.heldItemId) {
        const used = r.heldItemId
        r.heldItemId = null
        activateLocalItem(r, used)
        void achievements.recordEvent({
          type: 'item_used',
          itemId: used,
          displayName: r.config.name,
          participantCount: getRoundParticipantCount(),
          faceId: r.config.avatar.faceId
        })
      }
    }
    r.wasUseItemPressed = usePressed

    if (r.boostRemaining > 0) {
      r.boostRemaining = Math.max(0, r.boostRemaining - dt)
      if (r.boostRemaining === 0) r.boostBonusSpeed = 0
    }

    const car = getCarForPlayer(r.config)
    const stats = car.meta.stats
    const maxBaseSpeed = (stats.maxSpeed || 22) * classSpec.speedMult
    const isMmsHolder = props.gameMode === 'mms_klausur' && activeMmsState.value?.holderId === r.config.id
    const rammbockBonus = r.itemEffects.rammbockRemaining > 0 ? 4.2 : 0
    const mmsChaseBonus = isMmsHolder ? 3.5 : 0
    const effectiveBoost = (r.boostRemaining > 0 ? r.boostBonusSpeed * classSpec.speedMult : 0) + rammbockBonus + mmsChaseBonus

    // Keep weather & skybox anchored near Player 1 in splitscreen
    if (r === racers[0]) {
      weatherAnchorPos[0] = pos.x
      weatherAnchorPos[1] = pos.y
      weatherAnchorPos[2] = pos.z
    }

    // Evaluate interactive placeable Track FX (Water Puddles & Wind Gust Tunnels)
    let onPuddleNow = false
    if (props.course.effects && props.course.effects.length > 0 && props.canDrive && !r.raceFinished) {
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

    const telemetry = r.controller.drive(rawBody, delta, {
      speedMultiplier: activeSpeedMult,
      slippiness: activeSlippiness,
      boostBonusSpeed: effectiveBoost,
      maxSpeed: maxBaseSpeed,
      acceleration: (stats.acceleration || 32) * classSpec.accelMult,
      turnSpeed: (stats.turnSpeed || 2.8) * classSpec.turnMult,
      invertSteer: props.mirrored,
      inputEnabled: props.canDrive && !r.raceFinished && r.itemEffects.taeuschungRemaining <= 0
    })

    if (telemetry.hopTriggered) {
      raceAudio.playHop()
      r.controller.rumble(55, 0.2, 0.08)
    }
    if (telemetry.hopLanded) {
      r.camState.trauma = Math.min(1, r.camState.trauma + 0.14)
    }
    if (telemetry.driftTierUp !== 0) {
      raceAudio.playDriftTierUp(telemetry.driftTierUp)
      r.controller.rumble(75, 0.25 + telemetry.driftTierUp * 0.1, 0.15)
    }
    const mtMult = mods.miniTurboBonusMultiplier
    const splitParticipants = getRoundParticipantCount()
    if (telemetry.miniTurboTriggered === 1) {
      triggerBoost(r, 0.65 * mtMult, 8.5 * mtMult, 'MINI-TURBO!', 0.85)
      void achievements.recordEvent({ type: 'drift_turbo', driftTier: 1, displayName: r.config.name, participantCount: splitParticipants, faceId: r.config.avatar.faceId })
    } else if (telemetry.miniTurboTriggered === 2) {
      triggerBoost(r, 1.05 * mtMult, 12.5 * mtMult, 'SUPER TURBO!', 1.1)
      void achievements.recordEvent({ type: 'drift_turbo', driftTier: 2, displayName: r.config.name, participantCount: splitParticipants, faceId: r.config.avatar.faceId })
    } else if (telemetry.miniTurboTriggered === 3) {
      triggerBoost(r, 1.5 * mtMult, 16.5 * mtMult, 'ULTRA TURBO!', 1.35)
      void achievements.recordEvent({ type: 'drift_turbo', driftTier: 3, displayName: r.config.name, participantCount: splitParticipants, faceId: r.config.avatar.faceId })
    }

    const rVel = rawBody.linvel()
    const rSpeedKmh = Math.round(Math.hypot(rVel.x, rVel.z) * 3.6)
    if (rSpeedKmh >= 110 && props.canDrive && !r.raceFinished) {
      void achievements.recordEvent({ type: 'top_speed', speedKmh: rSpeedKmh, displayName: r.config.name, participantCount: splitParticipants, faceId: r.config.avatar.faceId })
    }
    if (onPuddleNow && telemetry.driftDir !== 0 && props.canDrive && !r.raceFinished) {
      void achievements.recordEvent({ type: 'puddle_drift', displayName: r.config.name, participantCount: splitParticipants, faceId: r.config.avatar.faceId })
    }

    // Check kart-to-kart collisions with other local players (including Drehstuhl-Rammbock knockback!)
    let hitOtherPlayer = false
    if (props.canDrive && !r.raceFinished) {
      const rRad = getColliderRadiusForPlayer(r.config)
      const rHasShield = r.itemEffects.rammbockRemaining > 0
      for (const other of racers) {
        if (other === r || !other.body) continue
        const oPos = other.livePos
        const oRad = getColliderRadiusForPlayer(other.config)
        const oHasShield = other.itemEffects.rammbockRemaining > 0
        const dx = pos.x - oPos.x
        const dy = pos.y - oPos.y
        const dz = pos.z - oPos.z
        const margin = (rHasShield || oHasShield) ? 0.85 : 0.28
        const minDist = rRad + oRad + margin
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= minDist * minDist) {
          hitOtherPlayer = true
          const pairKey = r.config.id < other.config.id
            ? `${r.config.id}|${other.config.id}`
            : `${other.config.id}|${r.config.id}`
          const cooldownUntil = pairCollisionCooldowns.get(pairKey) ?? 0
          if (nowMs >= cooldownUntil) {
            pairCollisionCooldowns.set(pairKey, nowMs + 950)

            // Drehstuhl-Rammbock huge sideways + upward knockback!
            if (rHasShield && !oHasShield) {
              const pushLen = Math.hypot(dx, dz) || 1
              const cur = other.body.linvel()
              other.body.setLinvel(
                {
                  x: cur.x * 0.25 + (-dx / pushLen) * 28,
                  y: Math.max(cur.y, 6.5),
                  z: cur.z * 0.25 + (-dz / pushLen) * 28
                },
                true
              )
              other.camState.trauma = Math.min(1, other.camState.trauma + 0.85)
              other.impactFlash = 1
              other.impactJolt = 1
              r.camState.trauma = Math.min(1, r.camState.trauma + 0.35)
              raceAudio.playRammbockSmash()
              showBanner(r, `WEGGERAMMT: ${other.config.name}!`, 1.7)
              void achievements.recordEvent({
                type: 'rammbock_hit',
                displayName: r.config.name,
                participantCount: splitParticipants,
                faceId: r.config.avatar.faceId
              })
              showBanner(other, `GERAMMT VON ${r.config.name}!`, 1.9)
              playFaceSound(other.config.avatar.faceId, 'playerCollision')
              r.controller.rumble(180, 0.5, 0.65)
              other.controller.rumble(320, 0.9, 0.9)
              pushFeedEvent({
                id: `ramhit-${r.config.id}-${other.config.id}-${Date.now()}`,
                text: formatRaceEventMessage('rammbockHit', { actor: r.config.name, target: other.config.name }),
                badge: 'RAMMBOCK',
                icon: 'i-lucide-shield-alert',
                accent: 'violet',
                faceId: r.config.avatar.faceId
              })
            } else if (!rHasShield && oHasShield) {
              const pushLen = Math.hypot(dx, dz) || 1
              const cur = rawBody.linvel()
              rawBody.setLinvel(
                {
                  x: cur.x * 0.25 + (dx / pushLen) * 28,
                  y: Math.max(cur.y, 6.5),
                  z: cur.z * 0.25 + (dz / pushLen) * 28
                },
                true
              )
              r.camState.trauma = Math.min(1, r.camState.trauma + 0.85)
              r.impactFlash = 1
              r.impactJolt = 1
              other.camState.trauma = Math.min(1, other.camState.trauma + 0.35)
              raceAudio.playRammbockSmash()
              showBanner(other, `WEGGERAMMT: ${r.config.name}!`, 1.7)
              void achievements.recordEvent({
                type: 'rammbock_hit',
                displayName: other.config.name,
                participantCount: splitParticipants,
                faceId: other.config.avatar.faceId
              })
              showBanner(r, `GERAMMT VON ${other.config.name}!`, 1.9)
              playFaceSound(r.config.avatar.faceId, 'playerCollision')
              other.controller.rumble(180, 0.5, 0.65)
              r.controller.rumble(320, 0.9, 0.9)
              pushFeedEvent({
                id: `ramhit-${other.config.id}-${r.config.id}-${Date.now()}`,
                text: formatRaceEventMessage('rammbockHit', { actor: other.config.name, target: r.config.name }),
                badge: 'RAMMBOCK',
                icon: 'i-lucide-shield-alert',
                accent: 'violet',
                faceId: other.config.avatar.faceId
              })
            } else {
              r.camState.trauma = Math.min(1, r.camState.trauma + 0.36)
              other.camState.trauma = Math.min(1, other.camState.trauma + 0.36)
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
          }
          break
        }
      }

      // Check collisions against remote online opponents (including Drehstuhl-Rammbock knockback!)
      if (props.isOnlineMode && !hitOtherPlayer) {
        for (const peer of activeRemoteRacers.value) {
          if (peer.status !== 'racing') continue
          const peerCar = props.carsById?.[peer.kartId] ?? fallbackCar
          const oRad = Math.max(0.45, (peerCar.meta.collider.size[1] || 1.3) * 0.45)
          const dx = pos.x - peer.state.x
          const dy = pos.y - peer.state.y
          const dz = pos.z - peer.state.z
          const margin = rHasShield ? 0.85 : 0.28
          const minDist = rRad + oRad + margin
          if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= minDist * minDist) {
            hitOtherPlayer = true
            const pairKey = `${r.config.id}|remote:${peer.id}`
            const cooldownUntil = pairCollisionCooldowns.get(pairKey) ?? 0
            if (nowMs >= cooldownUntil) {
              pairCollisionCooldowns.set(pairKey, nowMs + 950)
              if (rHasShield && !peer.state.shieldActive) {
                const pushLen = Math.hypot(dx, dz) || 1
                emit('rammbockHit', {
                  playerId: r.config.id,
                  targetId: peer.id,
                  impulseX: (-dx / pushLen) * 28,
                  impulseY: 6.5,
                  impulseZ: (-dz / pushLen) * 28
                })
                r.camState.trauma = Math.min(1, r.camState.trauma + 0.35)
                raceAudio.playRammbockSmash()
                showBanner(r, `WEGGERAMMT: ${peer.name}!`, 1.7)
                void achievements.recordEvent({
                type: 'rammbock_hit',
                displayName: r.config.name,
                participantCount: splitParticipants,
                faceId: r.config.avatar.faceId
              })
                r.controller.rumble(180, 0.5, 0.65)
                pushFeedEvent({
                  id: `ramhit-${r.config.id}-${peer.id}-${Date.now()}`,
                  text: formatRaceEventMessage('rammbockHit', { actor: r.config.name, target: peer.name }),
                  badge: 'RAMMBOCK',
                  icon: 'i-lucide-shield-alert',
                  accent: 'violet',
                  faceId: r.config.avatar.faceId
                })
              } else {
                r.camState.trauma = Math.min(1, r.camState.trauma + 0.36)
                r.impactFlash = Math.min(1, Math.max(r.impactFlash, 0.48))
                r.impactJolt = Math.min(1, Math.max(r.impactJolt, 0.5))
                raceAudio.playPlayerBump(0.7)
                gameMusic.triggerEvent('bump')
                r.controller.rumble(130, 0.45, 0.45)
                if (nowMs - r.lastPlayerCollisionAt > 900) {
                  playFaceSound(r.config.avatar.faceId, 'playerCollision')
                  r.lastPlayerCollisionAt = nowMs
                }
              }
            }
            break
          }
        }
      }
    }

    // Wall impact (debounced)
    if (!hitOtherPlayer && telemetry.impactIntensity > 0) {
      if (nowMs - r.lastWallImpactAt > 360) {
        r.lastWallImpactAt = nowMs
        r.camState.trauma = Math.min(1, r.camState.trauma + 0.35 + telemetry.impactIntensity * 0.5)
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
    r.motion.shieldActive = r.itemEffects.rammbockRemaining > 0
    r.motion.spinOutProgress = r.spinOutRemaining > 0
      ? 1 - r.spinOutRemaining / SPIN_OUT_DURATION_SEC
      : 0
    r.motion.impactJolt = r.impactJolt
    r.motion.bigHead = mods.bigHead
    r.motion.mmsBombActive = isMmsHolder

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

  // Pairwise Overtake Trash-Talk Detection for couch viewers!
  if (props.canDrive && raceStartPerfMs !== null && nowMs - raceStartPerfMs > 2500) {
    const scores = racers.map(r => computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos))
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i]!
        const b = racers[j]!
        if (a.raceFinished || b.raceFinished) continue
        const key = `${a.config.id}|${b.config.id}`
        const diff = scores[i]! - scores[j]!
        const prev = pairAheadSign.get(key) ?? 0
        if (Math.abs(diff) < 8) continue
        const curr = diff > 0 ? 1 : -1
        if (prev !== 0 && curr !== prev) {
          const cdUntil = pairOvertakeCooldowns.get(key) ?? 0
          if (nowMs >= cdUntil) {
            pairOvertakeCooldowns.set(key, nowMs + 5000)
            const attacker = curr > 0 ? a : b
            const victim = curr > 0 ? b : a
            playFaceSound(attacker.config.avatar.faceId, 'select')
            pushFeedEvent({
              id: `ot-${attacker.config.id}-${victim.config.id}-${Math.floor(nowMs / 1000)}`,
              text: pickOvertakeLine(attacker.config.name, victim.config.name),
              badge: 'OVERTAKE',
              icon: 'i-lucide-chevrons-up',
              accent: 'green',
              faceId: attacker.config.avatar.faceId
            })
          }
        }
        pairAheadSign.set(key, curr)
      }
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

  // MMS-Klausur Mode: offline 90s tag simulation + online/offline pass detection!
  if (props.gameMode === 'mms_klausur' && props.canDrive && !raceCompletedEmitted) {
    const allParticipants: Array<{ id: string, name: string, faceId: string, kartId: string, avatar: LocalPlayerConfig['avatar'], x: number, y: number, z: number }> = [
      ...racers.map(r => ({
        id: r.config.id,
        name: r.config.name,
        faceId: r.config.avatar.faceId,
        kartId: r.config.kartId,
        avatar: r.config.avatar,
        x: r.livePos.x,
        y: r.livePos.y,
        z: r.livePos.z
      })),
      ...botSnapshots.value.map(b => ({
        id: b.id,
        name: b.name,
        faceId: b.avatar.faceId,
        kartId: b.kartId,
        avatar: b.avatar,
        x: b.x,
        y: b.y,
        z: b.z
      })),
      ...(props.isOnlineMode
        ? activeRemoteRacers.value.map(p => ({
            id: p.id,
            name: p.name,
            faceId: p.avatar.faceId,
            kartId: p.kartId,
            avatar: p.avatar,
            x: p.state.x,
            y: p.state.y,
            z: p.state.z
          }))
        : [])
    ]

    if (!props.isOnlineMode) {
      if (!localMmsState.value && allParticipants.length > 0) {
        const holds: Record<string, number> = {}
        for (const p of allParticipants) holds[p.id] = 0
        const initHolder = allParticipants[Math.floor(Math.random() * allParticipants.length)]!
        localMmsState.value = {
          holderId: initHolder.id,
          remainingMs: (getGameMode('mms_klausur').durationSec ?? 90) * 1000,
          fuseRemainingMs: 25_000,
          holdTimeByPlayerId: holds,
          lastPassAtEpochMs: nowMs
        }
        pushFeedEvent({
          id: `mms-start-${Date.now()}`,
          text: `MMS-KLAUSUR GESTARTET! ${initHolder.name} hat den Drittversuch — RENN WEG!!`,
          badge: 'MMS-KLAUSUR',
          icon: 'i-lucide-flame',
          accent: 'magenta',
          faceId: initHolder.faceId
        })
      }

      const st = localMmsState.value
      if (st) {
        const stepMs = dt * 1000
        st.remainingMs = Math.max(0, st.remainingMs - stepMs)
        st.fuseRemainingMs = Math.max(0, st.fuseRemainingMs - stepMs)
        if (st.holderId) {
          st.holdTimeByPlayerId[st.holderId] = (st.holdTimeByPlayerId[st.holderId] ?? 0) + stepMs
        }

        if (st.fuseRemainingMs <= 0 && st.holderId) {
          const victim = allParticipants.find(p => p.id === st.holderId)
          st.holdTimeByPlayerId[st.holderId] = (st.holdTimeByPlayerId[st.holderId] ?? 0) + 8000
          st.fuseRemainingMs = 25_000
          const others = allParticipants.filter(p => p.id !== st.holderId)
          if (others.length > 0) {
            st.holderId = others[Math.floor(Math.random() * others.length)]!.id
          }
          st.lastPassAtEpochMs = nowMs
          raceAudio.playRammbockSmash()
          if (victim) {
            pushFeedEvent({
              id: `mms-boom-${Date.now()}`,
              text: formatRaceEventMessage('mmsExplode', { actor: victim.name }),
              badge: 'DRITTVERSUCH!',
              icon: 'i-lucide-flame',
              accent: 'magenta',
              faceId: victim.faceId
            })
          }
        }

        if (nowMs - localMmsHudEmitAt >= 120) {
          localMmsHudEmitAt = nowMs
          emit('mmsStateUpdate', { ...st, holdTimeByPlayerId: { ...st.holdTimeByPlayerId } })
        }

        if (st.remainingMs <= 0) {
          raceCompletedEmitted = true
          const sorted = [...allParticipants].sort(
            (a, b) => (st.holdTimeByPlayerId[a.id] ?? 0) - (st.holdTimeByPlayerId[b.id] ?? 0)
          )
          emit('raceComplete', {
            raceId: props.raceId,
            courseId: props.course.meta.id,
            courseName: props.course.meta.name,
            laps: 0,
            gameMode: 'mms_klausur',
            finishedAt: Date.now(),
            entries: sorted.map((p, i) => {
              const holdMs = Math.round(st.holdTimeByPlayerId[p.id] ?? 0)
              return {
                playerId: p.id,
                name: p.name,
                position: i + 1,
                finished: true,
                timeMs: null,
                bestLapMs: null,
                points: 0,
                mmsHoldMs: holdMs,
                grade: computeMmsKlausurGrade(holdMs, i + 1, sorted.length),
                kartId: p.kartId,
                avatar: p.avatar
              }
            })
          })
        }
      }
    }

    // Pass collision check (offline or online!)
    const curState = activeMmsState.value
    if (curState?.holderId && nowMs - lastMmsPassEmitMs > 1500) {
      const holder = allParticipants.find(p => p.id === curState.holderId)
      const isLocallyControlled = Boolean(
        holder && (racers.some(r => r.config.id === holder.id) || props.aiBots.some(b => b.id === holder.id))
      )
      if (holder && isLocallyControlled) {
        for (const other of allParticipants) {
          if (other.id === holder.id) continue
          const dx = holder.x - other.x
          const dy = holder.y - other.y
          const dz = holder.z - other.z
          if (Math.abs(dy) <= 1.9 && dx * dx + dz * dz <= 3.6) {
            lastMmsPassEmitMs = nowMs
            raceAudio.playRammbockSmash()
            if (props.isOnlineMode) {
              emit('mmsTagPass', { fromId: holder.id, toId: other.id })
            } else if (localMmsState.value) {
              localMmsState.value.holderId = other.id
              localMmsState.value.fuseRemainingMs = 25_000
              localMmsState.value.lastPassAtEpochMs = nowMs
              pushFeedEvent({
                id: `mms-pass-${Date.now()}`,
                text: formatRaceEventMessage('mmsPass', { actor: holder.name, target: other.name }),
                badge: 'MMS-TAG!',
                icon: 'i-lucide-flame',
                accent: 'magenta',
                faceId: other.faceId
              })
            }
            const holderRacer = racers.find(r => r.config.id === holder.id)
            const victimRacer = racers.find(r => r.config.id === other.id)
            if (holderRacer) showBanner(holderRacer, 'MMS ABGEGEBEN!', 1.7)
            if (victimRacer) {
              showBanner(victimRacer, 'DU HAST DIE MMS-KLAUSUR!', 2.0)
              victimRacer.camState.trauma = Math.min(1, victimRacer.camState.trauma + 0.5)
              victimRacer.controller.rumble(260, 0.8, 0.7)
            }
            break
          }
        }
      }
    }
  }

  // Feed live human positions to AI bots for chase/rubber-banding
  if (props.aiBots.length > 0 && nowMs - lastHudEmit > 40) {
    racerPositionsForBots.value = racers.map(r => ({
      id: r.config.id,
      x: r.livePos.x,
      y: r.livePos.y,
      z: r.livePos.z,
      progressScore: computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos)
    }))
  }

  // Check race completion for local offline mode (in online mode, the server finalizes the race)
  if (!props.isOnlineMode && props.gameMode !== 'mms_klausur' && !raceCompletedEmitted) {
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
    const totalRacersCount = props.isOnlineMode
      ? racers.length + activeRemoteRacers.value.filter(p => p.status === 'racing').length
      : racers.length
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
      heldItem: r.heldItemId ? ITEM_DEFINITIONS[r.heldItemId].name : null,
      heldItemId: r.heldItemId,
      statusBanner: r.statusBanner,
      speedKmh: r.speedKmh,
      speedRatio: r.speedRatio,
      driftDir: r.motion.driftDir,
      driftTier: r.motion.driftTier,
      driftCharge: r.motion.driftDir !== 0 ? Math.min(1, (r.motion.driftTier ?? 0) / 3 + 0.22) : 0,
      boostIntensity: r.lastBoostIntensity,
      impactFlash: r.impactFlash,
      position: positions.get(r.config.id) ?? 1,
      totalRacers: totalRacersCount,
      bestLapMs: r.bestLapMs,
      finished: r.raceFinished,
      finishTimeMs: r.finishTimeMs,
      itemEffects: { ...r.itemEffects },
      posX: r.livePos.x,
      posZ: r.livePos.z
    })))
    lastHudEmit = nowMs
  }
}, -1)

// 2. Post-physics step: update all N independent follow cameras via shared arcade camera solver
onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  shakeClock += dt
  const rapierCtx = resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
  const baseFov = racers.length === 2 && props.splitLayout2P === 'horizontal' ? 62 : 58
  const classSpec = getSpeedClassConfig(props.speedClass)
  const nowMs = performance.now()
  const shouldSyncOnline = props.isOnlineMode && nowMs - lastTransformSync >= 33
  if (shouldSyncOnline) {
    lastTransformSync = nowMs
  }

  for (const r of racers) {
    const rawBody = r.body
    if (!rawBody) continue

    const rawSteer = props.canDrive && !r.raceFinished ? r.controller.getSteerInput() : 0
    const steerInput = props.mirrored ? -rawSteer : rawSteer
    r.motion.steer = steerInput
    const carPos = rawBody.translation()
    const carRot = rawBody.rotation()
    const carVel = rawBody.linvel()
    r.motion.speed = updateArcadeFollowCamera({
      camera: r.camera,
      state: r.camState,
      carPos,
      carRot,
      carVel,
      steerInput,
      driftDir: r.motion.driftDir ?? 0,
      isBoosting: r.boostRemaining > 0,
      activeSurface: r.lastActiveSurface,
      maxBaseSpeed: (getCarForPlayer(r.config).meta.stats.maxSpeed || 22) * classSpec.speedMult,
      dt,
      shakeClock,
      shakePhaseOffset: r.config.slotIndex * 1.9,
      baseFov,
      solidColliders: solidColliders.value,
      courseMeshes: props.course.meshes,
      rapierCtx
    })

    if (shouldSyncOnline) {
      const angVel = rawBody.angvel()
      emit('syncTransform', {
        playerId: r.config.id,
        x: carPos.x,
        y: carPos.y,
        z: carPos.z,
        qx: carRot.x,
        qy: carRot.y,
        qz: carRot.z,
        qw: carRot.w,
        vx: carVel.x,
        vy: carVel.y,
        vz: carVel.z,
        angY: angVel.y,
        steer: steerInput,
        shieldActive: r.itemEffects.rammbockRemaining > 0
      })
    }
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
    if (props.isOnlineMode) {
      emit('useItem', {
        playerId: payload.botId,
        item: 'fanta_bottle',
        pos: payload.pos,
        rotY: payload.rotY,
        hazardId
      })
    } else {
      pushFeedEvent({
        id: `fanta-drop-${Date.now().toString(36)}`,
        text: formatRaceEventMessage('fantaDrop', { actor: payload.botName }),
        badge: 'FANTA-FALLE',
        icon: 'i-lucide-cup-soda',
        accent: 'yellow',
        faceId: payload.botFaceId
      })
    }
    return
  }

  if (props.isOnlineMode) {
    emit('useItem', {
      playerId: payload.botId,
      item: payload.item,
      targetId: payload.targetId,
      isSelfFirst: payload.isSelfFirst
    })
    return
  }

  // Offline 2-4P Couch Splitscreen: execute bot item directly against couch players & other bots!
  if (payload.item === 'kaffee_flatrate') {
    pushFeedEvent({
      id: `kaffee-bot-${Date.now().toString(36)}`,
      text: formatRaceEventMessage('kaffeeFlatrate', { actor: payload.botName }),
      badge: 'FLATRATE',
      icon: 'i-lucide-coffee',
      accent: 'yellow',
      faceId: payload.botFaceId
    })
    return
  }

  if (payload.item === 'rammbock') {
    pushFeedEvent({
      id: `ram-bot-${Date.now().toString(36)}`,
      text: formatRaceEventMessage('rammbockActivate', { actor: payload.botName }),
      badge: 'RAMMBOCK',
      icon: 'i-lucide-shield-alert',
      accent: 'violet',
      faceId: payload.botFaceId
    })
    return
  }

  if (payload.item === 'overhead_projector') {
    const captions = getProjectorCaptions()
    const caption = captions[Math.floor(Math.random() * captions.length)] || 'BLINDED BY LIGHT!'
    applyIncomingItemEffect({
      kind: 'overhead_projector',
      attackerId: payload.botId,
      attackerName: payload.botName,
      caption,
      durationSec: 3.3
    })
    pushFeedEvent({
      id: `proj-bot-${Date.now().toString(36)}`,
      text: formatRaceEventMessage('overheadProjector', { actor: payload.botName }),
      badge: 'PROJEKTOR',
      icon: 'i-lucide-sun',
      accent: 'yellow',
      faceId: payload.botFaceId
    })
    return
  }

  if (payload.item === 'klausuren' && payload.targetId) {
    const humanTarget = racers.find(r => r.config.id === payload.targetId)
    const botTarget = props.aiBots.find(b => b.id === payload.targetId)
    if (humanTarget) {
      applyIncomingItemEffect({
        kind: 'klausuren',
        attackerId: payload.botId,
        attackerName: payload.botName,
        targetId: humanTarget.config.id,
        durationSec: 3.5
      })
    }
    const targetName = humanTarget?.config.name || botTarget?.name
    if (targetName) {
      pushFeedEvent({
        id: `kl-bot-${Date.now().toString(36)}`,
        text: formatRaceEventMessage('klausurenHit', { actor: payload.botName, target: targetName }),
        badge: 'KLAUSUR 5,0',
        icon: 'i-lucide-file-warning',
        accent: 'yellow',
        faceId: payload.botFaceId
      })
    }
    return
  }

  if (payload.item === 'eduroam_lag' && payload.targetId) {
    const humanTarget = racers.find(r => r.config.id === payload.targetId)
    const botTarget = props.aiBots.find(b => b.id === payload.targetId)
    if (humanTarget) {
      applyIncomingItemEffect({
        kind: 'eduroam_lag',
        attackerId: payload.botId,
        attackerName: payload.botName,
        targetId: humanTarget.config.id,
        durationSec: 2.8
      })
    }
    const targetName = humanTarget?.config.name || botTarget?.name
    if (targetName) {
      pushFeedEvent({
        id: `edu-bot-${Date.now().toString(36)}`,
        text: formatRaceEventMessage('eduroamHit', { actor: payload.botName, target: targetName }),
        badge: 'EDUROAM 999ms',
        icon: 'i-lucide-wifi-off',
        accent: 'cyan',
        faceId: payload.botFaceId
      })
    }
    return
  }

  if (payload.item === 'vr_teleport' && payload.targetId) {
    const botTransform = aiBotsRef.value?.getBotTransformState(payload.botId)
    if (!botTransform) return
    const humanTarget = racers.find(r => r.config.id === payload.targetId)
    if (humanTarget?.body) {
      const tPos = humanTarget.body.translation()
      const tRot = humanTarget.body.rotation()
      const tVel = humanTarget.body.linvel()
      const tAng = humanTarget.body.angvel()
      const targetState: CarTransformState = {
        x: tPos.x,
        y: tPos.y,
        z: tPos.z,
        qx: tRot.x,
        qy: tRot.y,
        qz: tRot.z,
        qw: tRot.w,
        vx: tVel.x,
        vy: tVel.y,
        vz: tVel.z,
        angY: tAng.y,
        timestamp: Date.now()
      }
      applyVrTeleportSwap({
        beamId: `vr-bot-${Date.now().toString(36)}`,
        actorId: payload.botId,
        targetId: humanTarget.config.id,
        fromPos: [botTransform.state.x, botTransform.state.y, botTransform.state.z],
        toPos: [tPos.x, tPos.y, tPos.z],
        actorNewState: targetState,
        targetNewState: botTransform.state,
        actorNewLap: humanTarget.currentLap,
        actorNewCheckpoint: humanTarget.passedCheckpoints.size,
        targetNewLap: botTransform.lap,
        targetNewCheckpoint: botTransform.checkpoint
      })
      pushFeedEvent({
        id: `vr-bot-${Date.now().toString(36)}`,
        text: formatRaceEventMessage(payload.isSelfFirst ? 'vrTeleportFirstToLast' : 'vrTeleportSwap', {
          actor: payload.botName,
          target: humanTarget.config.name
        }),
        badge: 'VR TELEPORT',
        icon: 'i-lucide-sparkles',
        accent: 'cyan',
        faceId: payload.botFaceId
      })
    } else {
      const otherBot = aiBotsRef.value?.getBotTransformState(payload.targetId)
      const otherBotCfg = props.aiBots.find(b => b.id === payload.targetId)
      if (otherBot && otherBotCfg) {
        addVrBeam(
          [botTransform.state.x, botTransform.state.y, botTransform.state.z],
          [otherBot.state.x, otherBot.state.y, otherBot.state.z]
        )
        raceAudio.playVrTeleport()
        aiBotsRef.value?.teleportBot(payload.botId, otherBot.state, otherBot.lap, otherBot.checkpoint)
        aiBotsRef.value?.teleportBot(payload.targetId, botTransform.state, botTransform.lap, botTransform.checkpoint)
        pushFeedEvent({
          id: `vr-bot-${Date.now().toString(36)}`,
          text: formatRaceEventMessage(payload.isSelfFirst ? 'vrTeleportFirstToLast' : 'vrTeleportSwap', {
            actor: payload.botName,
            target: otherBotCfg.name
          }),
          badge: 'VR TELEPORT',
          icon: 'i-lucide-sparkles',
          accent: 'cyan',
          faceId: payload.botFaceId
        })
      }
    }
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
  if (props.isOnlineMode) {
    emit('rammbockHit', {
      playerId: payload.botId,
      targetId: payload.targetId,
      impulseX: payload.impulseX,
      impulseY: payload.impulseY,
      impulseZ: payload.impulseZ
    })
    return
  }

  applyIncomingItemEffect({
    kind: 'rammbock_knockback',
    attackerId: payload.botId,
    attackerName: payload.botName,
    targetId: payload.targetId,
    impulse: [payload.impulseX, payload.impulseY, payload.impulseZ]
  })
}

const isItemActive = (itemId: string) => {
  const until = itemCooldowns.value[itemId] || 0
  return performance.now() >= until
}

const weatherAnchorPos: [number, number, number] = [0, 2, 0]
</script>

<template>
  <!-- Default placeholder camera (actual multi-camera rendering is driven by our splitscreen render pass) -->
  <TresPerspectiveCamera
    :position="[0, 12, 20]"
    :look-at="[0, 0, 0]"
    :far="2000"
  />
  <CourseEnvironment
    :course="course"
    :anchor-pos="weatherAnchorPos"
  />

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

  <!-- 2. Shared Prismatic Campus Mystery Item Boxes -->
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

  <!-- 4. Single Shared Rapier Physics World with All 2-4 Local Karts + Optional AI Bots! -->
  <Physics
    ref="physicsRef"
    :gravity="effectiveGravity"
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
      <KartBallCollider
        :radius="getColliderRadiusForPlayer(r.config)"
        :friction="0"
      />

      <KartModel
        :car="getCarForPlayer(r.config)"
        :avatar="sanitizeAvatarSelection(r.config.avatar)"
        :motion="r.motion"
      />
    </RigidBody>

    <!-- Optional Campus AI Bots (offline or host-simulated online!) -->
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
      :mms-holder-id="activeMmsState?.holderId ?? null"
      :track-hazards="activeTrackHazards"
      :item-cooldowns="itemCooldowns"
      :sync-online="isOnlineMode"
      @snapshot="botSnapshots = $event; emit('botsSnapshot', $event)"
      @sync-transform="emit('syncTransform', $event)"
      @lap-progress="emit('lapProgress', $event)"
      @player-finish="emit('playerFinish', $event)"
      @hazard-hit="removeTrackHazard($event.hazardId); if (isOnlineMode) emit('hazardHit', $event.hazardId)"
      @item-box-picked-up="handleBotItemBoxPickedUp"
      @bot-use-item="handleBotUseItem"
      @bot-rammbock-hit="handleBotRammbockHit"
    />

    <!-- Remote Online Players (when running splitscreen in an online party room) -->
    <template v-if="isOnlineMode">
      <CarGameRemoteCar
        v-for="peer in activeRemoteRacers"
        :key="peer.id"
        :player="peer"
        :car="carsById?.[peer.kartId] || null"
        :big-head="chaosMods.bigHead"
        :mms-bomb-active="gameMode === 'mms_klausur' && activeMmsState?.holderId === peer.id"
      />
    </template>

    <!-- Solid Course Colliders -->
    <CourseCollider
      v-for="col in solidColliders"
      :key="col.id"
      :collider="col"
      @rapier-ready="onRapierReady"
      @collider-ready="onSolidColliderReady"
    />
  </Physics>
</template>

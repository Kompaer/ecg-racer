<script setup lang="ts">
import { shallowRef, ref, computed, watch, onMounted, onUnmounted } from 'vue'
import * as THREE from 'three'
import { useTresContext, useLoop } from '@tresjs/core'
import { Physics, RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import KartBallCollider from '~/components/Kart/KartBallCollider.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import CourseEditorGltfModel from '~/components/CourseEditor/GltfModel.client.vue'
import CourseCollider from '~/components/CourseEditor/CourseCollider.client.vue'
import CourseEnvironment from '~/components/CourseEditor/CourseEnvironment.client.vue'
import SecurityGuardModel from '~/components/Minigames/SecurityGuardModel.client.vue'
import OfficePropModel from '~/components/Minigames/OfficePropModel.client.vue'
import MinigameWorldProps from '~/components/Minigames/MinigameWorldProps.client.vue'
import type { MinigameKoBurst } from '~/components/Minigames/MinigameWorldProps.client.vue'

export interface MinigameSpectateInfo {
  targetId: string | null
  targetName: string | null
  deathAnimActive: boolean
  aliveCount: number
}
import { useSharedKeyboardState } from '~/composables/useCarControls'
import { useFaceSounds } from '~/composables/useFaceSounds'
import { useRaceAudio } from '~/composables/useRaceAudio'
import { useGameMusic } from '~/composables/useGameMusic'
import { useAchievements } from '~/composables/useAchievements'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import { sanitizeAvatarSelection } from '~/types/avatar'
import type { CourseData, TransformData } from '~/types/course'
import type { ArenaMinigameModeId, ChaosRuleId } from '~/types/gameModes'
import { resolveChaosModifiers } from '~/types/gameModes'
import type { RaceFeedEvent, RaceSpeedClass } from '~/types/items'
import { getSpeedClassConfig } from '~/types/items'
import type { RaceResults } from '~/types/race'
import type { LocalPlayerConfig } from '~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue'
import type { AiBotConfig } from '~/components/Race/AiBotKarts.client.vue'
import type { CarTransformState, RemotePlayerEntry } from '~/composables/useMultiplayerSession'
import { getGridTransform } from '~/utils/raceMath'
import { warmCustomMeshColliders } from '~/utils/cameraCollision'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import { createFollowCameraState, resolveRapierCameraContext, updateArcadeFollowCamera } from '~/utils/followCamera'
import type { FollowCameraState } from '~/utils/followCamera'
import { resolveGroundedFloorY } from '~/utils/aiBotDriver'
import {
  buildMinigameRaceResults,
  createFirstPersonSecurityController,
  createKartMinigameController,
  createMinigameEngine,
  createPropHideController,
  extractMinigameSpawnContext
} from '~/minigames'
import type { IMinigamePlayerController } from '~/minigames/controllers/baseController'
import type {
  AnyMinigameState,
  IMinigameEngine,
  MinigameImpulseEvent,
  MinigameParticipant,
  MinigamePlayerAction,
  MinigamePlayerPose,
  PropDisguiseId,
  Vec3
} from '~/minigames/types'

const props = withDefaults(
  defineProps<{
    course: CourseData
    gameMode: ArenaMinigameModeId
    players: LocalPlayerConfig[]
    aiBots?: AiBotConfig[]
    carsById?: Record<string, CarData>
    canDrive: boolean
    splitLayout2P?: 'horizontal' | 'vertical'
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    chaosRules?: ChaosRuleId[]
    raceId: string
    isOnlineMode?: boolean
    isHost?: boolean
    remotePlayers?: RemotePlayerEntry[]
    gridIndicesByPlayerId?: Record<string, number>
    externalMinigameState?: AnyMinigameState | null
  }>(),
  {
    aiBots: () => [],
    carsById: () => ({}),
    splitLayout2P: 'horizontal',
    speedClass: '100cc',
    mirrored: false,
    chaosRules: () => [],
    isOnlineMode: false,
    isHost: true,
    remotePlayers: () => [],
    gridIndicesByPlayerId: () => ({}),
    externalMinigameState: null
  }
)

const emit = defineEmits<{
  stateUpdate: [state: AnyMinigameState]
  spectateUpdate: [map: Record<string, MinigameSpectateInfo>]
  raceComplete: [results: RaceResults]
  raceEvent: [event: Omit<RaceFeedEvent, 'createdAt'>]
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'> & { playerId: string }]
  minigameAction: [action: MinigamePlayerAction]
  minigameImpulse: [impulse: MinigameImpulseEvent]
}>()

const { renderer, scene, sizes } = useTresContext()
const { keys } = useSharedKeyboardState()
const { playFaceSound } = useFaceSounds()
const raceAudio = useRaceAudio()
const gameMusic = useGameMusic()
const achievements = useAchievements()

const chaosMods = computed(() => resolveChaosModifiers(props.chaosRules))
const effectiveGravity = computed<[number, number, number]>(() => {
  const base = props.course.meta.gravity || [0, -9.81, 0]
  return [base[0], base[1] * chaosMods.value.gravityMultiplier, base[2]]
})

const physicsRef = shallowRef<Record<string, unknown> | null>(null)
const directRapierCtx = shallowRef<RapierCameraQueryContext | null>(null)
const fallbackCar = createDefaultOfficeChairCar()

const solidColliders = computed(() =>
  props.course.colliders.filter(
    col => !col.isSensor && !col.outOfBounds && col.physics.surface !== 'out_of_bounds'
  )
)

watch(
  solidColliders,
  (cols) => {
    warmCustomMeshColliders(cols)
  },
  { immediate: true }
)

const readySolidColliderIds = ref<Set<string>>(new Set())
const allSolidCollidersReady = computed(() => {
  const cols = solidColliders.value
  if (cols.length === 0) return true
  const ready = readySolidColliderIds.value
  return cols.every(c => ready.has(c.id))
})

function onRapierReady(ctx: RapierCameraQueryContext) {
  if (ctx.rapier && ctx.world) directRapierCtx.value = ctx
}

function onSolidColliderReady(colliderId: string) {
  if (!readySolidColliderIds.value.has(colliderId)) {
    const next = new Set(readySolidColliderIds.value)
    next.add(colliderId)
    readySolidColliderIds.value = next
  }
}

const activeRemoteRacers = computed(() =>
  (props.remotePlayers || []).filter(p => p.status !== 'waiting')
)

const spawnCtx = computed(() => extractMinigameSpawnContext(props.course))

// Build full participant list (local players + AI bots + online remote players)
const allParticipants = computed<MinigameParticipant[]>(() => {
  const list: MinigameParticipant[] = [
    ...props.players.map(p => ({
      id: p.id,
      name: p.name,
      kartId: p.kartId,
      avatar: p.avatar,
      isBot: false
    })),
    ...props.aiBots.map(b => ({
      id: b.id,
      name: b.name,
      kartId: b.kartId,
      avatar: b.avatar,
      isBot: true
    }))
  ]
  if (props.isOnlineMode) {
    for (const rp of activeRemoteRacers.value) {
      if (!list.some(x => x.id === rp.id)) {
        list.push({
          id: rp.id,
          name: rp.name,
          kartId: rp.kartId,
          avatar: rp.avatar,
          isBot: Boolean(rp.isBot)
        })
      }
    }
  }
  return list
})

const isAuthoritative = computed(() => !props.isOnlineMode || props.isHost)

const engine: IMinigameEngine | null = isAuthoritative.value
  ? createMinigameEngine(props.gameMode, allParticipants.value, spawnCtx.value, {
      preferredGuardId: props.players[0]?.id
    })
  : null

const liveState = ref<AnyMinigameState>(
  props.externalMinigameState
    ?? engine?.getState()
    ?? createMinigameEngine(props.gameMode, allParticipants.value, spawnCtx.value).getState()
)

watch(
  () => props.externalMinigameState,
  (ext) => {
    if (ext && !isAuthoritative.value) {
      liveState.value = ext
    }
  }
)

function getCarForKartId(kartId?: string): CarData {
  return (kartId && props.carsById?.[kartId]) || fallbackCar
}

function getGridForId(id: string, fallbackIdx: number): TransformData {
  const idx = props.gridIndicesByPlayerId?.[id] ?? fallbackIdx
  return getGridTransform(props.course, idx)
}

function getSafeFloorY(t: TransformData): number {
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

function snapBody(body: NonNullable<ExposedRigidBody['instance']>, t: TransformData, extraY = 0.16) {
  const floorY = allSolidCollidersReady.value ? getSafeFloorY(t) : t.pos[1]
  body.setTranslation({ x: t.pos[0], y: floorY + extraY, z: t.pos[2] }, true)
  body.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
  body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  body.setAngvel({ x: 0, y: 0, z: 0 }, true)
}

// ============================================================================
// LOCAL PLAYER RUNTIMES (each gets the modular controller matching its role!)
// ============================================================================
interface LocalPlayerRuntime {
  config: LocalPlayerConfig
  controller: IMinigamePlayerController
  camera: THREE.PerspectiveCamera
  camState: FollowCameraState
  motion: KartMotion
  spawn: TransformData
  body: ExposedRigidBody['instance'] | null
  spawnGrounded: boolean
  speed: number
  lastWallImpact: number
  lookYaw: number
  lookPitch: number
  // Elimination death-animation & live survivor spectating state
  wasEliminated: boolean
  deathAnimTimer: number
  deathSpot: Vec3
  spectateTargetId: string | null
  wasSwitchLeftHeld: boolean
  wasSwitchRightHeld: boolean
}

function createControllerForLocalPlayer(cfg: LocalPlayerConfig): IMinigamePlayerController {
  const effectiveBinding = props.players.length === 1 ? 'all' : cfg.binding
  if (props.gameMode === 'achtung_security') {
    const st = liveState.value
    const isGuard = st.kind === 'achtung_security' && st.guardId === cfg.id
    return isGuard
      ? createFirstPersonSecurityController(effectiveBinding, () => keys.value, 0)
      : createPropHideController(effectiveBinding, () => keys.value, 0)
  }
  return createKartMinigameController(effectiveBinding, () => keys.value)
}

const localRuntimes: LocalPlayerRuntime[] = props.players.map((cfg, idx) => {
  const spawn = getGridForId(cfg.id, idx)
  const cam = new THREE.PerspectiveCamera(props.gameMode === 'achtung_security' ? 72 : 58, 16 / 9, 0.12, 1200)
  cam.position.set(spawn.pos[0], spawn.pos[1] + 4, spawn.pos[2] + 8)
  return {
    config: cfg,
    controller: createControllerForLocalPlayer(cfg),
    camera: cam,
    camState: createFollowCameraState(
      [spawn.pos[0], spawn.pos[1] + 5, spawn.pos[2] + 10],
      [spawn.pos[0], spawn.pos[1], spawn.pos[2]],
      58
    ),
    motion: {
      speed: 0,
      steer: 0,
      accel: 0,
      hopOffset: 0,
      boostActive: false,
      shieldActive: false,
      bigHead: chaosMods.value.bigHead
    },
    spawn,
    body: null,
    spawnGrounded: false,
    speed: 0,
    lastWallImpact: 0,
    lookYaw: 0,
    lookPitch: -0.06,
    wasEliminated: false,
    deathAnimTimer: 0,
    deathSpot: [...spawn.pos],
    spectateTargetId: null,
    wasSwitchLeftHeld: false,
    wasSwitchRightHeld: false
  }
})

// Re-sync local Security Guard vs Prop controller once online external state designates guardId
watch(
  () => (liveState.value.kind === 'achtung_security' ? liveState.value.guardId : null),
  (guardId) => {
    if (!guardId || props.gameMode !== 'achtung_security') return
    for (const r of localRuntimes) {
      const shouldBeGuard = r.config.id === guardId
      if (shouldBeGuard && r.controller.kind !== 'fps_security') {
        const b = props.players.length === 1 ? 'all' : r.config.binding
        r.controller = createFirstPersonSecurityController(b, () => keys.value, r.lookYaw)
      } else if (!shouldBeGuard && r.controller.kind !== 'prop_hider') {
        const b = props.players.length === 1 ? 'all' : r.config.binding
        r.controller = createPropHideController(b, () => keys.value, r.lookYaw)
      }
    }
  },
  { immediate: true }
)

// ============================================================================
// MINIGAME AI BOT RUNTIMES (mode-aware steering for all 6 minigames!)
// ============================================================================
interface MinigameBotRuntime {
  config: AiBotConfig
  spawn: TransformData
  body: ExposedRigidBody['instance'] | null
  spawnGrounded: boolean
  motion: KartMotion
  speed: number
  yaw: number
  targetPos: Vec3
  retargetTimer: number
  actionCooldown: number
  hiddenLocked: boolean
}

const botRuntimes: MinigameBotRuntime[] = props.aiBots.map((cfg, idx) => {
  const spawn = getGridForId(cfg.id, props.players.length + idx)
  const rooms = spawnCtx.value.rooms
  const targetRoom = rooms[(idx + 1) % rooms.length] ?? rooms[0]!
  return {
    config: cfg,
    spawn,
    body: null,
    spawnGrounded: false,
    motion: {
      speed: 0,
      steer: 0,
      accel: 0,
      hopOffset: 0,
      boostActive: false,
      shieldActive: false,
      bigHead: chaosMods.value.bigHead
    },
    speed: 0,
    yaw: 0,
    targetPos: [...targetRoom.center],
    retargetTimer: 0.4 + idx * 0.25,
    actionCooldown: 1.5,
    hiddenLocked: false
  }
})

function setLocalBodyRef(idx: number, el: unknown) {
  const exposed = el as ExposedRigidBody | null
  const r = localRuntimes[idx]
  if (!r) return
  r.body = exposed?.instance ?? null
}

function setBotBodyRef(idx: number, el: unknown) {
  const exposed = el as ExposedRigidBody | null
  const b = botRuntimes[idx]
  if (!b) return
  b.body = exposed?.instance ?? null
}

// ============================================================================
// POINTER-LOCK MOUSE LOOK & CLICK-TO-GRAB FOR FIRST-PERSON SECURITY GUARD
// ============================================================================
const hasLocalFpsGuard = computed(() =>
  props.gameMode === 'achtung_security'
  && liveState.value.kind === 'achtung_security'
  && localRuntimes.some(r => r.config.id === (liveState.value as { guardId: string }).guardId)
)

function handleMouseMove(e: MouseEvent) {
  if (!hasLocalFpsGuard.value || document.pointerLockElement == null) return
  const guardId = liveState.value.kind === 'achtung_security' ? liveState.value.guardId : null
  const guardRuntime = localRuntimes.find(r => r.config.id === guardId)
  guardRuntime?.controller.addLookDelta?.(e.movementX, e.movementY)
}

function handleMouseDown(e: MouseEvent) {
  if (!hasLocalFpsGuard.value || e.button !== 0) return
  const guardId = liveState.value.kind === 'achtung_security' ? liveState.value.guardId : null
  const guardRuntime = localRuntimes.find(r => r.config.id === guardId)
  if (!guardRuntime) return

  if (document.pointerLockElement == null && props.players.length === 1) {
    const canvas = renderer.instance?.domElement
    canvas?.requestPointerLock?.()
  }
  guardRuntime.controller.triggerPointerPrimary?.()
}

onMounted(() => {
  window.addEventListener('mousemove', handleMouseMove)
  window.addEventListener('mousedown', handleMouseDown)
})

onUnmounted(() => {
  window.removeEventListener('mousemove', handleMouseMove)
  window.removeEventListener('mousedown', handleMouseDown)
  if (document.pointerLockElement) {
    document.exitPointerLock?.()
  }
})

// ============================================================================
// IMPULSE & EXTERNAL ACTION API (for online multiplayer sync)
// ============================================================================
function applyIncomingImpulse(imp: MinigameImpulseEvent) {
  const localTarget = localRuntimes.find(r => r.config.id === imp.targetId)
  if (localTarget?.body) {
    const cur = localTarget.body.linvel()
    localTarget.body.setLinvel({
      x: cur.x * 0.25 + imp.impulseX,
      y: Math.max(cur.y, imp.impulseY),
      z: cur.z * 0.25 + imp.impulseZ
    }, true)
    raceAudio.playPlayerBump(0.85)
    return
  }
  const botTarget = botRuntimes.find(b => b.config.id === imp.targetId)
  if (botTarget?.body) {
    const cur = botTarget.body.linvel()
    botTarget.body.setLinvel({
      x: cur.x * 0.25 + imp.impulseX,
      y: Math.max(cur.y, imp.impulseY),
      z: cur.z * 0.25 + imp.impulseZ
    }, true)
  }
}

const koBursts = ref<MinigameKoBurst[]>([])
const prevAliveIds = new Set<string>(allParticipants.value.map(p => p.id))

function spawnKoBurstAt(pos: Vec3) {
  const id = `ko-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
  koBursts.value = [...koBursts.value.slice(-5), { id, pos: [...pos], createdAtMs: performance.now() }]
}

function getWorldPoseForPlayer(playerId: string): {
  pos: { x: number, y: number, z: number }
  rot: { x: number, y: number, z: number, w: number }
  vel: { x: number, y: number, z: number }
} | null {
  const lr = localRuntimes.find(r => r.config.id === playerId)
  if (lr?.body) {
    return { pos: lr.body.translation(), rot: lr.body.rotation(), vel: lr.body.linvel() }
  }
  const br = botRuntimes.find(b => b.config.id === playerId)
  if (br?.body) {
    return { pos: br.body.translation(), rot: br.body.rotation(), vel: br.body.linvel() }
  }
  const rp = activeRemoteRacers.value.find(p => p.id === playerId)
  if (rp) {
    return {
      pos: { x: rp.state.x, y: rp.state.y, z: rp.state.z },
      rot: { x: rp.state.qx, y: rp.state.qy, z: rp.state.qz, w: rp.state.qw },
      vel: { x: rp.state.vx || 0, y: rp.state.vy || 0, z: rp.state.vz || 0 }
    }
  }
  return null
}

function getLiveSurvivorIds(excludeId?: string): string[] {
  const st = liveState.value
  let list: string[] = []
  if (st.kind === 'le_sumo' || st.kind === 'workday_begins') {
    list = st.aliveIds
  } else if (st.kind === 'achtung_security') {
    list = allParticipants.value
      .map(p => p.id)
      .filter(id => !st.caughtIds.includes(id))
  } else {
    list = allParticipants.value.map(p => p.id)
  }
  return excludeId ? list.filter(id => id !== excludeId) : list
}

function cycleSpectateTarget(playerId: string, dir: -1 | 1) {
  const r = localRuntimes.find(x => x.config.id === playerId)
  if (!r) return
  const survivors = getLiveSurvivorIds(playerId)
  if (survivors.length === 0) {
    r.spectateTargetId = null
    return
  }
  const curIdx = r.spectateTargetId ? survivors.indexOf(r.spectateTargetId) : -1
  const nextIdx = curIdx < 0
    ? 0
    : (curIdx + dir + survivors.length) % survivors.length
  r.spectateTargetId = survivors[nextIdx] ?? null
  emitSpectateSnapshot()
}

function emitSpectateSnapshot() {
  const map: Record<string, MinigameSpectateInfo> = {}
  for (const r of localRuntimes) {
    const survivors = getLiveSurvivorIds(r.config.id)
    const targetName = r.spectateTargetId
      ? (allParticipants.value.find(p => p.id === r.spectateTargetId)?.name ?? null)
      : null
    map[r.config.id] = {
      targetId: r.spectateTargetId,
      targetName,
      deathAnimActive: r.deathAnimTimer > 0,
      aliveCount: survivors.length
    }
  }
  emit('spectateUpdate', map)
}

function applyRemoteAction(action: MinigamePlayerAction) {
  if (!engine) return
  const poses = collectAllPoses()
  const out = engine.applyAction(action, poses)
  handleEngineOutput(out)
}

defineExpose({
  applyIncomingImpulse,
  applyRemoteAction,
  cycleSpectateTarget
})

function collectAllPoses(): MinigamePlayerPose[] {
  const poses: MinigamePlayerPose[] = []
  for (const r of localRuntimes) {
    if (!r.body) continue
    const p = r.body.translation()
    const rot = r.body.rotation()
    const fx = -2 * (rot.x * rot.z + rot.w * rot.y)
    const fz = -(1 - 2 * (rot.x * rot.x + rot.y * rot.y))
    poses.push({
      id: r.config.id,
      x: p.x,
      y: p.y,
      z: p.z,
      forwardX: fx,
      forwardZ: fz,
      speed: Math.abs(r.speed),
      wallImpact: r.lastWallImpact
    })
    r.lastWallImpact = 0
  }
  for (const b of botRuntimes) {
    if (!b.body) continue
    const p = b.body.translation()
    poses.push({
      id: b.config.id,
      x: p.x,
      y: p.y,
      z: p.z,
      forwardX: -Math.sin(b.yaw),
      forwardZ: -Math.cos(b.yaw),
      speed: b.speed,
      wallImpact: 0
    })
  }
  if (props.isOnlineMode) {
    for (const rp of activeRemoteRacers.value) {
      if (poses.some(x => x.id === rp.id)) continue
      const rot = rp.state
      const fx = -2 * (rot.qx * rot.qz + rot.qw * rot.qy)
      const fz = -(1 - 2 * (rot.qx * rot.qx + rot.qy * rot.qy))
      poses.push({
        id: rp.id,
        x: rp.state.x,
        y: rp.state.y,
        z: rp.state.z,
        forwardX: fx,
        forwardZ: fz,
        speed: Math.hypot(rp.state.vx, rp.state.vz),
        wallImpact: 0
      })
    }
  }
  return poses
}

let matchFinishedEmitted = false
let lastStateEmitMs = 0
let lastTransformSyncMs = 0
let lastSumoRound = 1
let shakeClock = 0

function handleEngineOutput(out: ReturnType<IMinigameEngine['step']>) {
  liveState.value = out.state
  for (const imp of out.impulses) {
    const isLocalOrBot = localRuntimes.some(r => r.config.id === imp.targetId)
      || botRuntimes.some(b => b.config.id === imp.targetId)
    if (isLocalOrBot) {
      applyIncomingImpulse(imp)
    } else if (props.isOnlineMode) {
      emit('minigameImpulse', imp)
    }
  }
  for (const ev of out.events) {
    const actor = allParticipants.value.find(p => p.id === ev.actorId)
    emit('raceEvent', {
      id: `mg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      text: ev.text,
      badge: ev.badge,
      icon: ev.icon,
      accent: ev.accent,
      faceId: actor?.avatar.faceId
    })
  }

  // On new LE-Foyer Sumo round start, snap everyone back to their perimeter pads & reset death state!
  if (out.state.kind === 'le_sumo' && out.state.round !== lastSumoRound && out.state.phase === 'fighting') {
    lastSumoRound = out.state.round
    prevAliveIds.clear()
    for (const id of out.state.aliveIds) prevAliveIds.add(id)
    for (const r of localRuntimes) {
      r.wasEliminated = false
      r.deathAnimTimer = 0
      r.spectateTargetId = null
      r.motion.spinOutProgress = 0
      if (r.body) snapBody(r.body, r.spawn, 0.2)
    }
    for (const b of botRuntimes) {
      b.motion.spinOutProgress = 0
      if (b.body) snapBody(b.body, b.spawn, 0.2)
    }
    emitSpectateSnapshot()
  }

  if (out.finished && !matchFinishedEmitted && engine) {
    matchFinishedEmitted = true
    raceAudio.playFinish()
    const results = buildMinigameRaceResults({
      raceId: props.raceId,
      courseId: props.course.meta.id,
      courseName: props.course.meta.name,
      modeId: props.gameMode,
      engine
    })

    // Record Minigame Achievements for local human player(s) with full state detail
    if (achievements.claimRaceResultId(results.raceId)) {
      const st = out.state
      for (const lr of localRuntimes) {
        const entry = results.entries.find(e => e.playerId === lr.config.id)
        const won = entry?.position === 1
        const role = st.kind === 'achtung_security'
          ? (st.guardId === lr.config.id ? 'guard' as const : 'hider' as const)
          : undefined
        const score = st.kind === 'ects_jagd' || st.kind === 'hiwi_delivery'
          ? (st.scoresByPlayerId[lr.config.id] ?? 0)
          : undefined
        const koCount = st.kind === 'le_sumo'
          ? (st.koCountByPlayerId[lr.config.id] ?? 0)
          : undefined
        const securityCaughtWithin60s = st.kind === 'achtung_security' && st.guardId === lr.config.id
          ? st.caughtIds.filter(id => (st.survivalMsByPlayerId[id] ?? 999_999) <= 60_000).length
          : undefined
        const hiwiHoldMs = st.kind === 'hiwi_delivery'
          ? (st.holdMsByPlayerId[lr.config.id] ?? 0)
          : undefined
        const hiwiMatchDurationMs = st.kind === 'hiwi_delivery'
          ? st.matchDurationMs
          : undefined
        const hiwiDeliveries = st.kind === 'hiwi_delivery'
          ? (st.deliveriesByPlayerId[lr.config.id] ?? 0)
          : undefined
        const sumoFirstOutRounds = st.kind === 'le_sumo'
          ? (st.firstOutCountByPlayerId[lr.config.id] ?? 0)
          : undefined
        void achievements.recordEvent({
          type: 'minigame_finish',
          displayName: lr.config.name,
          participantCount: results.entries.length,
          faceId: lr.config.avatar.faceId,
          gameMode: props.gameMode,
          won,
          role,
          score,
          koCount,
          securityCaughtWithin60s,
          hiwiHoldMs,
          hiwiMatchDurationMs,
          hiwiDeliveries,
          sumoFirstOutRounds
        })
      }
    }

    emit('stateUpdate', out.state)
    emit('raceComplete', results)
  }
}

// Compute live world position of carrier (Apple Vision Pro) so 3D headset hovers above them!
const carrierWorldPos = computed<Vec3 | null>(() => {
  const st = liveState.value
  const cid = st.kind === 'hiwi_delivery' ? st.carrierId : null
  if (!cid) return null
  const lr = localRuntimes.find(r => r.config.id === cid)
  if (lr?.body) {
    const t = lr.body.translation()
    return [t.x, t.y, t.z]
  }
  const br = botRuntimes.find(b => b.config.id === cid)
  if (br?.body) {
    const t = br.body.translation()
    return [t.x, t.y, t.z]
  }
  const rp = activeRemoteRacers.value.find(p => p.id === cid)
  if (rp) return [rp.state.x, rp.state.y, rp.state.z]
  return null
})

function isPlayerEliminated(playerId: string): boolean {
  const st = liveState.value
  if (st.kind === 'workday_begins' || st.kind === 'le_sumo') {
    return !st.aliveIds.includes(playerId)
  }
  if (st.kind === 'achtung_security') {
    return st.caughtIds.includes(playerId)
  }
  return false
}

function getPropDisguiseFor(playerId: string): PropDisguiseId {
  if (liveState.value.kind === 'achtung_security') {
    return liveState.value.disguiseByPlayerId[playerId] ?? 'office_chair'
  }
  return 'office_chair'
}

function isPropLockedFor(playerId: string): boolean {
  if (liveState.value.kind === 'achtung_security') {
    return Boolean(liveState.value.lockedByPlayerId[playerId])
  }
  return false
}

function getSecurityGrabProgress(playerId: string): number {
  const st = liveState.value
  if (st.kind !== 'achtung_security' || st.guardId !== playerId) return 0
  return Math.min(1, st.guardGrabAnimMs / 520)
}

function stepMinigameBot(b: MinigameBotRuntime, dt: number, poses: MinigamePlayerPose[]) {
  if (!b.body) return
  const st = liveState.value
  const pos = b.body.translation()

  if (!props.canDrive || isPlayerEliminated(b.config.id)) {
    const vel = b.body.linvel()
    if (isPlayerEliminated(b.config.id) && props.gameMode === 'le_sumo') {
      // Park eliminated bots cleanly off-stage once they drop below the rim so they don't fall forever!
      if (pos.y < spawnCtx.value.floorY - 6) {
        b.body.setTranslation({ x: 0, y: -38, z: 0 }, true)
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      } else {
        b.body.setLinvel({ x: vel.x * 0.92, y: vel.y, z: vel.z * 0.92 }, true)
        b.motion.spinOutProgress = ((b.motion.spinOutProgress ?? 0) + dt * 1.4) % 1
      }
    } else {
      b.body.setLinvel({ x: vel.x * 0.85, y: vel.y, z: vel.z * 0.85 }, true)
    }
    b.speed = 0
    return
  }

  // Achtung! Security bot logic (Hider locks into a room corner; Guard patrols & grabs!)
  if (st.kind === 'achtung_security') {
    if (st.guardId === b.config.id) {
      if (st.phase === 'hide' || st.guardStunMs > 0) {
        b.body.setLinvel({ x: 0, y: b.body.linvel().y, z: 0 }, true)
        b.speed = 0
        return
      }
      // Guard bot chases nearest sonar ping or patrols rooms
      b.retargetTimer -= dt
      if (st.sonarPings.length > 0) {
        const ping = st.sonarPings[st.sonarPings.length - 1]!
        b.targetPos = [...ping.pos]
      } else if (b.retargetTimer <= 0 || Math.hypot(b.targetPos[0] - pos.x, b.targetPos[2] - pos.z) < 2.2) {
        b.retargetTimer = 3.5
        const room = spawnCtx.value.rooms[Math.floor(Math.random() * spawnCtx.value.rooms.length)]!
        b.targetPos = [...room.center]
      }
      b.actionCooldown -= dt
      if (b.actionCooldown <= 0 && engine) {
        // Grab if an uncaught prop is right in front!
        const nearby = poses.find(
          p => p.id !== b.config.id && !st.caughtIds.includes(p.id) && Math.hypot(p.x - pos.x, p.z - pos.z) < 3.1
        )
        if (nearby) {
          b.actionCooldown = 1.6
          const out = engine.applyAction({ type: 'security_grab', playerId: b.config.id }, poses)
          handleEngineOutput(out)
        }
      }
    } else {
      // Hider bot: during hide phase pick a quiet room edge and freeze!
      if (b.hiddenLocked && st.phase === 'seek') {
        b.body.setLinvel({ x: 0, y: Math.min(b.body.linvel().y, 0), z: 0 }, true)
        b.speed = 0
        return
      }
      if (Math.hypot(b.targetPos[0] - pos.x, b.targetPos[2] - pos.z) < 2.0) {
        b.hiddenLocked = true
        if (engine && !st.lockedByPlayerId[b.config.id]) {
          engine.applyAction({ type: 'security_toggle_lock', playerId: b.config.id }, poses)
        }
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
        b.speed = 0
        return
      }
    }
  } else if (st.kind === 'workday_begins') {
    if (st.phase === 'scramble' && st.desks.length > 0) {
      // Sprint to nearest unoccupied (or closest) PC workplace!
      let best = st.desks[0]!
      let bestScore = Infinity
      for (const d of st.desks) {
        const dist = Math.hypot(d.pos[0] - pos.x, d.pos[2] - pos.z) + (d.occupantId && d.occupantId !== b.config.id ? 6 : 0)
        if (dist < bestScore) {
          bestScore = dist
          best = d
        }
      }
      b.targetPos = [...best.pos]
      // Park cleanly once inside desk!
      if (Math.hypot(best.pos[0] - pos.x, best.pos[2] - pos.z) < 1.35) {
        b.body.setLinvel({ x: 0, y: b.body.linvel().y, z: 0 }, true)
        b.speed = 0
        return
      }
    } else {
      b.retargetTimer -= dt
      if (b.retargetTimer <= 0 || Math.hypot(b.targetPos[0] - pos.x, b.targetPos[2] - pos.z) < 2.5) {
        b.retargetTimer = 2.6
        const room = spawnCtx.value.rooms[Math.floor(Math.random() * spawnCtx.value.rooms.length)]!
        b.targetPos = [...room.center]
      }
    }
  } else if (st.kind === 'hiwi_delivery') {
    if (st.carrierId === b.config.id) {
      b.targetPos = st.officeOpen ? [...st.officePos] : [...spawnCtx.value.rooms[0]!.center]
    } else if (st.carrierId) {
      const cp = poses.find(p => p.id === st.carrierId)
      b.targetPos = cp ? [cp.x, cp.y, cp.z] : [...st.officePos]
    } else {
      b.targetPos = [...st.pickupPos]
    }
  } else if (st.kind === 'ects_jagd') {
    if (st.tokens.length > 0) {
      let best = st.tokens[0]!
      let bestScore = Infinity
      for (const tok of st.tokens) {
        const dist = Math.hypot(tok.pos[0] - pos.x, tok.pos[2] - pos.z) / (tok.value >= 6 ? 1.55 : 1)
        if (dist < bestScore) {
          bestScore = dist
          best = tok
        }
      }
      b.targetPos = [...best.pos]
    }
  } else if (st.kind === 'le_sumo') {
    const distFromCenter = Math.hypot(pos.x - st.ringCenter[0], pos.z - st.ringCenter[2])
    if (distFromCenter > st.ringRadius * 0.72) {
      b.targetPos = [...st.ringCenter]
    } else {
      const rival = poses.find(p => p.id !== b.config.id && st.aliveIds.includes(p.id))
      b.targetPos = rival ? [rival.x, rival.y, rival.z] : [...st.ringCenter]
      b.actionCooldown -= dt
      if (rival && b.actionCooldown <= 0 && Math.hypot(rival.x - pos.x, rival.z - pos.z) < 6.5 && engine) {
        b.actionCooldown = 2.5
        const out = engine.applyAction({ type: 'sumo_dash', playerId: b.config.id }, poses)
        handleEngineOutput(out)
      }
    }
  }

  // Smooth steering toward `b.targetPos`
  const dx = b.targetPos[0] - pos.x
  const dz = b.targetPos[2] - pos.z
  const dist = Math.hypot(dx, dz)
  if (dist > 0.35) {
    const desiredYaw = Math.atan2(-dx, -dz)
    let diff = desiredYaw - b.yaw
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    b.yaw += Math.max(-4.0 * dt, Math.min(4.0 * dt, diff))
  }

  const classMult = getSpeedClassConfig(props.speedClass).speedMult
  const maxSpd = (st.kind === 'achtung_security' ? 7.6 : 14.2) * classMult * b.config.skill
  const fwdX = -Math.sin(b.yaw)
  const fwdZ = -Math.cos(b.yaw)
  const vel = b.body.linvel()
  const blend = 1 - Math.exp(-7 * dt)
  const nextVx = vel.x + (fwdX * maxSpd - vel.x) * blend
  const nextVz = vel.z + (fwdZ * maxSpd - vel.z) * blend

  const halfYaw = b.yaw * 0.5
  b.body.setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) }, true)
  b.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  b.body.setLinvel({ x: nextVx, y: vel.y, z: nextVz }, true)
  b.speed = Math.hypot(nextVx, nextVz)
  b.motion.speed = b.speed
  b.motion.bigHead = chaosMods.value.bigHead
}

// ============================================================================
// MAIN LOOP: PHYSICS + MODULAR CONTROLLERS + ENGINE TICK + CAMERA/SPLITSCREEN
// ============================================================================
const { onBeforeRender, render } = useLoop()
const fpsEuler = new THREE.Euler(0, 0, 0, 'YXZ')
const bgClearColor = new THREE.Color('#0b0e1f')

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  const nowMs = performance.now()
  shakeClock += dt

  // 1. Floor-safe spawn hold until ALL solid colliders are built
  if (!allSolidCollidersReady.value) {
    for (const r of localRuntimes) {
      if (r.body) snapBody(r.body, r.spawn, 0.35)
      r.spawnGrounded = false
    }
    for (const b of botRuntimes) {
      if (b.body) snapBody(b.body, b.spawn, 0.35)
      b.spawnGrounded = false
    }
    return
  }

  for (const r of localRuntimes) {
    if (r.body && !r.spawnGrounded) {
      r.spawnGrounded = true
      snapBody(r.body, r.spawn, 0.16)
    }
  }
  for (const b of botRuntimes) {
    if (b.body && !b.spawnGrounded) {
      b.spawnGrounded = true
      snapBody(b.body, b.spawn, 0.16)
    }
  }

  const st = liveState.value
  const classSpec = getSpeedClassConfig(props.speedClass)
  const mods = chaosMods.value

  // Expire finished 3D KO bursts & detect newly eliminated players (bots/remotes too!) for bursts
  if (koBursts.value.length > 0) {
    const aliveBursts = koBursts.value.filter(b => nowMs - b.createdAtMs < 1450)
    if (aliveBursts.length !== koBursts.value.length) koBursts.value = aliveBursts
  }
  if (st.kind === 'le_sumo') {
    const currentAlive = new Set(st.aliveIds)
    for (const prevId of Array.from(prevAliveIds)) {
      if (!currentAlive.has(prevId)) {
        prevAliveIds.delete(prevId)
        const pose = getWorldPoseForPlayer(prevId)
        if (pose) {
          spawnKoBurstAt([pose.pos.x, Math.max(pose.pos.y, spawnCtx.value.floorY - 2.4), pose.pos.z])
        }
      }
    }
    for (const id of currentAlive) prevAliveIds.add(id)
  }

  let spectateStateChanged = false

  // 2. Step each local player via its modular controller!
  for (const r of localRuntimes) {
    if (!r.body) continue

    // Keep pinned cleanly above floor during pre-GO countdown
    if (!props.canDrive) {
      const p = r.body.translation()
      const fy = getSafeFloorY(r.spawn)
      if (p.y < fy - 0.12) snapBody(r.body, r.spawn, 0.16)
    }

    const eliminated = isPlayerEliminated(r.config.id)
    const isSecurityGuard = st.kind === 'achtung_security' && st.guardId === r.config.id
    const isGuardFrozen = isSecurityGuard && (st.phase === 'hide' || st.guardStunMs > 0)
    const isPropFrozen = st.kind === 'achtung_security' && !isSecurityGuard && Boolean(st.lockedByPlayerId[r.config.id])
    const isVisionProCarrier = st.kind === 'hiwi_delivery' && st.carrierId === r.config.id

    // Trigger dramatic Ring-Out / Elimination Death Animation the exact tick this player goes out!
    if (eliminated && !r.wasEliminated) {
      r.wasEliminated = true
      r.deathAnimTimer = props.gameMode === 'le_sumo' ? 1.45 : 1.05
      const curPos = r.body.translation()
      r.deathSpot = [curPos.x, Math.max(curPos.y, spawnCtx.value.floorY - 2.6), curPos.z]
      r.camState.trauma = 0.85
      raceAudio.playImpact(1.0)
      playFaceSound(r.config.avatar.faceId, 'wallCollision')
      if (props.gameMode === 'le_sumo') {
        spawnKoBurstAt(r.deathSpot)
        // Dramatic Smash-style outward & upward spinning Star-KO launch!
        const dxOut = curPos.x - spawnCtx.value.arenaCenter[0]
        const dzOut = curPos.z - spawnCtx.value.arenaCenter[2]
        const lenOut = Math.hypot(dxOut, dzOut) || 1
        r.body.setLinvel({
          x: (dxOut / lenOut) * 14,
          y: 11.5,
          z: (dzOut / lenOut) * 14
        }, true)
      }
      spectateStateChanged = true
    }

    if (eliminated) {
      if (r.deathAnimTimer > 0) {
        r.deathAnimTimer = Math.max(0, r.deathAnimTimer - dt)
        r.motion.spinOutProgress = (1 - r.deathAnimTimer / 1.45) % 1
        if (r.deathAnimTimer === 0) {
          spectateStateChanged = true
        }
      } else {
        // Park eliminated body safely off-stage so it NEVER falls forever into the void!
        if (props.gameMode === 'le_sumo') {
          r.body.setTranslation({ x: 0, y: -38, z: 0 }, true)
          r.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
          r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
        }
        r.motion.spinOutProgress = 0
      }

      // Allow switching between live survivors with A/D or Left/Right while spectating!
      const k = keys.value
      const leftNow = Boolean(r.config.binding === 'kb_arrows' ? k.ArrowLeft : (k.KeyA || (localRuntimes.length === 1 && k.ArrowLeft)))
      const rightNow = Boolean(r.config.binding === 'kb_arrows' ? k.ArrowRight : (k.KeyD || (localRuntimes.length === 1 && k.ArrowRight)))
      if (leftNow && !r.wasSwitchLeftHeld && r.deathAnimTimer <= 0) {
        cycleSpectateTarget(r.config.id, -1)
      } else if (rightNow && !r.wasSwitchRightHeld && r.deathAnimTimer <= 0) {
        cycleSpectateTarget(r.config.id, 1)
      }
      r.wasSwitchLeftHeld = leftNow
      r.wasSwitchRightHeld = rightNow

      // Auto-pick a live survivor to watch if none selected or watched survivor just died
      const survivors = getLiveSurvivorIds(r.config.id)
      if (!r.spectateTargetId || !survivors.includes(r.spectateTargetId)) {
        const nextTarget = survivors[0] ?? null
        if (nextTarget !== r.spectateTargetId) {
          r.spectateTargetId = nextTarget
          spectateStateChanged = true
        }
      }

      // Camera while dead: 1) Dramatic Ring-Out Kill-Cam during deathAnimTimer, 2) Live Survivor Spectator Follow-Cam!
      if (r.deathAnimTimer > 0) {
        const ac = spawnCtx.value.arenaCenter
        const dx = r.deathSpot[0] - ac[0]
        const dz = r.deathSpot[2] - ac[2]
        const len = Math.hypot(dx, dz) || 1
        // Place kill-cam dramatically inside the arena rim looking outward at the flying kart!
        const camX = ac[0] + (dx / len) * Math.max(2, len * 0.48)
        const camZ = ac[2] + (dz / len) * Math.max(2, len * 0.48)
        const jitter = (r.deathAnimTimer / 1.45) * 0.25
        r.camera.position.lerp(
          new THREE.Vector3(
            camX + Math.sin(shakeClock * 42) * jitter,
            spawnCtx.value.floorY + 7.5 + Math.cos(shakeClock * 38) * jitter,
            camZ
          ),
          Math.min(1, dt * 8)
        )
        const tumblePos = r.body.translation()
        r.camera.lookAt(tumblePos.x, Math.max(tumblePos.y, spawnCtx.value.floorY - 4), tumblePos.z)
      } else {
        const watchPose = r.spectateTargetId ? getWorldPoseForPlayer(r.spectateTargetId) : null
        if (watchPose) {
          updateArcadeFollowCamera({
            camera: r.camera,
            state: r.camState,
            carPos: watchPose.pos,
            carRot: watchPose.rot,
            carVel: watchPose.vel,
            steerInput: 0,
            driftDir: 0,
            isBoosting: false,
            activeSurface: 'road',
            maxBaseSpeed: 22,
            dt,
            shakeClock,
            solidColliders: solidColliders.value,
            courseMeshes: props.course.meshes,
            rapierCtx: resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
          })
        } else {
          // Graceful high overview orbit of the arena when no survivors remain
          const ac = spawnCtx.value.arenaCenter
          const orbitAng = shakeClock * 0.35
          const orbitR = Math.max(15, spawnCtx.value.arenaRadius + 5)
          r.camera.position.lerp(
            new THREE.Vector3(
              ac[0] + Math.sin(orbitAng) * orbitR,
              spawnCtx.value.floorY + 13.5,
              ac[2] + Math.cos(orbitAng) * orbitR
            ),
            Math.min(1, dt * 4)
          )
          r.camera.lookAt(ac[0], spawnCtx.value.floorY + 0.5, ac[2])
        }
      }
      continue
    }

    const car = getCarForKartId(r.config.kartId)
    const tel = r.controller.step(r.body, dt, {
      inputEnabled: props.canDrive && !eliminated && !isGuardFrozen && !matchFinishedEmitted,
      frozen: isPropFrozen || isGuardFrozen,
      speedMultiplier: mods.speedMultiplier * (isVisionProCarrier ? 0.88 : 1.0),
      invertSteer: props.mirrored,
      maxSpeed: (car.meta.stats.maxSpeed || 21) * classSpec.speedMult,
      acceleration: (car.meta.stats.acceleration || 32) * classSpec.accelMult,
      turnSpeed: (car.meta.stats.turnSpeed || 2.9) * classSpec.turnMult,
      slippiness: props.gameMode === 'le_sumo' ? 0.22 : 0
    })

    r.speed = tel.speed
    r.lastWallImpact = Math.max(r.lastWallImpact, tel.wallImpact)
    r.lookYaw = tel.lookYaw
    r.lookPitch = tel.lookPitch
    r.motion.speed = tel.speed
    r.motion.steer = tel.steer
    r.motion.accel = tel.accel
    r.motion.hopOffset = tel.hopOffset
    r.motion.bigHead = mods.bigHead

    // Dispatch modular primary/secondary actions (Grab, Lock, Cycle Prop, Sumo Dash)
    if (tel.primaryActionPressed && props.canDrive && !eliminated) {
      let action: MinigamePlayerAction | null = null
      if (props.gameMode === 'achtung_security') {
        action = isSecurityGuard
          ? { type: 'security_grab', playerId: r.config.id }
          : { type: 'security_toggle_lock', playerId: r.config.id }
      } else if (props.gameMode === 'le_sumo') {
        action = { type: 'sumo_dash', playerId: r.config.id }
        raceAudio.playBoost(1.0)
      }
      if (action) {
        if (engine) {
          const out = engine.applyAction(action, collectAllPoses())
          handleEngineOutput(out)
        } else if (props.isOnlineMode) {
          emit('minigameAction', action)
        }
      }
    }

    if (tel.secondaryActionPressed && props.gameMode === 'achtung_security' && !isSecurityGuard && !eliminated) {
      const action: MinigamePlayerAction = { type: 'security_cycle_prop', playerId: r.config.id }
      if (engine) {
        const out = engine.applyAction(action, collectAllPoses())
        handleEngineOutput(out)
      } else if (props.isOnlineMode) {
        emit('minigameAction', action)
      }
    }

    // Update Camera (First-Person Eye Cam for Security Guard, Arcade Follow Cam for everyone else!)
    const pos = r.body.translation()
    const rot = r.body.rotation()
    const vel = r.body.linvel()

    if (tel.isFirstPerson) {
      r.camera.position.set(pos.x, pos.y + 1.56, pos.z)
      fpsEuler.set(tel.lookPitch, tel.lookYaw, 0, 'YXZ')
      r.camera.quaternion.setFromEuler(fpsEuler)
    } else {
      updateArcadeFollowCamera({
        camera: r.camera,
        state: r.camState,
        carPos: pos,
        carRot: rot,
        carVel: vel,
        steerInput: tel.steer,
        driftDir: 0,
        isBoosting: false,
        activeSurface: 'road',
        maxBaseSpeed: 22,
        dt,
        shakeClock,
        solidColliders: solidColliders.value,
        courseMeshes: props.course.meshes,
        rapierCtx: resolveRapierCameraContext(directRapierCtx.value, physicsRef.value)
      })
    }
  }

  if (spectateStateChanged) {
    emitSpectateSnapshot()
  }

  // 3. Step AI Bots + Authoritative Minigame Engine
  const poses = collectAllPoses()
  for (const b of botRuntimes) {
    stepMinigameBot(b, dt, poses)
  }

  if (engine && props.canDrive && !matchFinishedEmitted) {
    const out = engine.step(dt, collectAllPoses())
    handleEngineOutput(out)
    if (nowMs - lastStateEmitMs >= 80) {
      lastStateEmitMs = nowMs
      emit('stateUpdate', out.state)
    }
  }

  // 4. Network transform sync (30Hz) in Online Mode
  if (props.isOnlineMode && nowMs - lastTransformSyncMs >= 33) {
    lastTransformSyncMs = nowMs
    for (const r of localRuntimes) {
      if (!r.body) continue
      const p = r.body.translation()
      const q = r.body.rotation()
      const v = r.body.linvel()
      const a = r.body.angvel()
      emit('syncTransform', {
        playerId: r.config.id,
        x: p.x,
        y: p.y,
        z: p.z,
        qx: q.x,
        qy: q.y,
        qz: q.z,
        qw: q.w,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        angY: a.y,
        steer: r.motion.steer
      })
    }
    if (props.isHost) {
      for (const b of botRuntimes) {
        if (!b.body) continue
        const p = b.body.translation()
        const q = b.body.rotation()
        const v = b.body.linvel()
        emit('syncTransform', {
          playerId: b.config.id,
          x: p.x,
          y: p.y,
          z: p.z,
          qx: q.x,
          qy: q.y,
          qz: q.z,
          qw: q.w,
          vx: v.x,
          vy: v.y,
          vz: v.z,
          angY: 0,
          steer: 0
        })
      }
    }
  }

  // Audio updates
  const leadSpeed = localRuntimes[0]?.speed ?? 0
  gameMusic.updateGameplayState({
    speedRatio: props.canDrive ? Math.min(1, leadSpeed / 20) : 0,
    isBoosting: false,
    isDrifting: false,
    driftTier: 0,
    isFinalLap: false,
    offroad: false
  })
}, -1)

// Custom viewport renderer (supports 1P fullscreen AND 2-4P crisp splitscreen!)
render(() => {
  const gl = renderer.instance
  const scn = scene.value
  const w = sizes.width.value
  const h = sizes.height.value
  if (!gl || !scn || w <= 0 || h <= 0) return

  const count = localRuntimes.length
  if (count > 0) {
    const c0 = localRuntimes[0]!.camera.position
    weatherAnchorPos[0] = c0.x
    weatherAnchorPos[1] = c0.y
    weatherAnchorPos[2] = c0.z
  }
  gl.setScissorTest(true)
  gl.setClearColor(bgClearColor, 1)
  gl.setViewport(0, 0, w, h)
  gl.setScissor(0, 0, w, h)
  gl.clear(true, true, true)

  for (let i = 0; i < count; i++) {
    const r = localRuntimes[i]!
    let vx = 0
    let vy = 0
    let vw = w
    let vh = h

    if (count === 2) {
      if (props.splitLayout2P === 'vertical') {
        vw = Math.floor(w / 2)
        vx = i === 0 ? 0 : vw
      } else {
        vh = Math.floor(h / 2)
        vy = i === 0 ? vh : 0
      }
    } else if (count >= 3) {
      vw = Math.floor(w / 2)
      vh = Math.floor(h / 2)
      vx = (i % 2) * vw
      vy = i < 2 ? vh : 0
    }

    r.camera.aspect = vw / Math.max(1, vh)
    r.camera.updateProjectionMatrix()
    gl.setViewport(vx, vy, vw, vh)
    gl.setScissor(vx, vy, vw, vh)
    gl.render(scn, r.camera)
  }

  gl.setScissorTest(false)
})

function isGuardPlayer(id: string): boolean {
  return props.gameMode === 'achtung_security' && liveState.value.kind === 'achtung_security' && liveState.value.guardId === id
}

function getRemoteSpeed(rp: RemotePlayerEntry): number {
  return Math.hypot(rp.state.vx || 0, rp.state.vz || 0)
}

const weatherAnchorPos: [number, number, number] = [0, 4, 0]
</script>

<template>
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
        :args="[0.5, 0.5, 1, 32]"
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

  <!-- 2. Mode-Specific 3D World Props (PC Desks, Vision Pro, ECTS Coins, Sumo Ring & KO Bursts) -->
  <MinigameWorldProps
    :state="liveState"
    :carrier-world-pos="carrierWorldPos"
    :ko-bursts="koBursts"
  />

  <!-- 3. Rapier Physics World -->
  <Physics
    ref="physicsRef"
    :gravity="effectiveGravity"
    time-step="vary"
  >
    <!-- Local Players -->
    <RigidBody
      v-for="(r, idx) in localRuntimes"
      :key="r.config.id"
      :ref="(el) => setLocalBodyRef(idx, el)"
      type="dynamic"
      :position="r.spawn.pos"
      :quaternion="r.spawn.rot"
      :linear-damping="0.45"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      :collider="false"
    >
      <KartBallCollider
        :radius="gameMode === 'achtung_security' ? 0.54 : 0.58"
        :friction="0"
      />

      <!-- Achtung! Security: Mixamo Security Guard OR Full-Scale Office Prop! -->
      <SecurityGuardModel
        v-if="isGuardPlayer(r.config.id)"
        :motion="r.motion"
        :grab-progress="getSecurityGrabProgress(r.config.id)"
        :first-person-local="localRuntimes.length === 1"
      />
      <OfficePropModel
        v-else-if="gameMode === 'achtung_security'"
        :disguise="getPropDisguiseFor(r.config.id)"
        :locked="isPropLockedFor(r.config.id)"
        is-local-self
      />
      <!-- All other minigames: Standard Kart + Avatar -->
      <KartModel
        v-else
        :car="getCarForKartId(r.config.kartId)"
        :avatar="sanitizeAvatarSelection(r.config.avatar)"
        :motion="r.motion"
      />
    </RigidBody>

    <!-- Minigame AI Bots -->
    <RigidBody
      v-for="(b, idx) in botRuntimes"
      :key="b.config.id"
      :ref="(el) => setBotBodyRef(idx, el)"
      type="dynamic"
      :position="b.spawn.pos"
      :quaternion="b.spawn.rot"
      :linear-damping="0.45"
      :angular-damping="2.5"
      :friction="0"
      :enabled-rotations="[false, true, false]"
      :collider="false"
    >
      <KartBallCollider
        :radius="gameMode === 'achtung_security' ? 0.54 : 0.58"
        :friction="0"
      />

      <SecurityGuardModel
        v-if="isGuardPlayer(b.config.id)"
        :motion="b.motion"
        :grab-progress="getSecurityGrabProgress(b.config.id)"
      />
      <OfficePropModel
        v-else-if="gameMode === 'achtung_security'"
        :disguise="getPropDisguiseFor(b.config.id)"
        :locked="isPropLockedFor(b.config.id)"
      />
      <KartModel
        v-else
        :car="getCarForKartId(b.config.kartId)"
        :avatar="sanitizeAvatarSelection(b.config.avatar)"
        :motion="b.motion"
      />
    </RigidBody>

    <!-- Remote Online Players -->
    <template v-if="isOnlineMode">
      <TresGroup
        v-for="rp in activeRemoteRacers"
        :key="`mg-remote-${rp.id}`"
        :position="[rp.state.x, rp.state.y, rp.state.z]"
        :quaternion="[rp.state.qx, rp.state.qy, rp.state.qz, rp.state.qw]"
      >
        <SecurityGuardModel
          v-if="isGuardPlayer(rp.id)"
          :speed="getRemoteSpeed(rp)"
          :grab-progress="getSecurityGrabProgress(rp.id)"
        />
        <OfficePropModel
          v-else-if="gameMode === 'achtung_security'"
          :disguise="getPropDisguiseFor(rp.id)"
          :locked="isPropLockedFor(rp.id)"
        />
        <KartModel
          v-else
          :car="getCarForKartId(rp.kartId)"
          :avatar="sanitizeAvatarSelection(rp.avatar)"
          :motion="{ speed: getRemoteSpeed(rp), steer: rp.state.steer || 0, bigHead: chaosMods.bigHead }"
        />
      </TresGroup>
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

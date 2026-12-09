<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import * as THREE from 'three'
import { useLoop } from '#imports'
import { RigidBody } from '@tresjs/rapier'
import type { ExposedRigidBody } from '@tresjs/rapier'
import KartBallCollider from '~/components/Kart/KartBallCollider.client.vue'
import KartModel from '~/components/Kart/KartModel.client.vue'
import type { KartMotion } from '~/components/Kart/KartModel.client.vue'
import {
  buildTrackNavigationPath,
  createAiBotControlState,
  resolveGroundedFloorY,
  stepAiBotDriver
} from '~/utils/aiBotDriver'
import type { AiBotControlState } from '~/utils/aiBotDriver'
import type { RapierCameraQueryContext } from '~/utils/cameraCollision'
import {
  computeProgressScore,
  getGridTransform,
  isPointInsideTransform,
  sortCheckpoints
} from '~/utils/raceMath'
import { sanitizeAvatarSelection } from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import { createDefaultOfficeChairCar } from '~/types/car'
import type { CarData } from '~/types/car'
import type { CourseColliderEntry, CourseData, TransformData } from '~/types/course'
import { getSpeedClassConfig, rollRandomItem } from '~/types/items'
import type { ItemId, RaceSpeedClass, TrackHazardEntry } from '~/types/items'
import { resolveChaosModifiers } from '~/types/gameModes'
import type { ChaosRuleId, GameModeId } from '~/types/gameModes'
import type { CarTransformState } from '~/composables/useMultiplayerSession'

export interface AiBotConfig {
  id: string
  name: string
  kartId: string
  avatar: AvatarSelection
  gridIndex: number
  skill: number
}

export interface AiBotSnapshotEntry {
  id: string
  name: string
  kartId: string
  avatar: AvatarSelection
  x: number
  y: number
  z: number
  lap: number
  checkpoint: number
  finished: boolean
  finishTimeMs: number | null
  bestLapMs: number | null
  progressScore: number
  shieldActive: boolean
}

export interface BotUseItemPayload {
  botId: string
  botName: string
  botFaceId: string
  item: ItemId
  targetId?: string
  isSelfFirst?: boolean
  pos?: [number, number, number]
  rotY?: number
  hazardId?: string
}

const props = withDefaults(
  defineProps<{
    course: CourseData
    bots: AiBotConfig[]
    carsById?: Record<string, CarData>
    canDrive: boolean
    speedClass?: RaceSpeedClass
    gameMode?: GameModeId
    chaosRules?: ChaosRuleId[]
    solidColliders: CourseColliderEntry[]
    collidersReady?: boolean
    rapierCtx?: RapierCameraQueryContext | null
    /** Optional list of human/all racer world positions for MMS-Klausur chase & rubber-banding. */
    racerPositions?: Array<{ id: string, x: number, y: number, z: number, progressScore: number }>
    /** Active MMS-Klausur bomb holder ID (when gameMode === 'mms_klausur'). */
    mmsHolderId?: string | null
    /** Dropped Fanta hazards on the track. */
    trackHazards?: TrackHazardEntry[]
    /** Shared item-box cooldown map (itemId -> performance.now() timestamp when it respawns). */
    itemCooldowns?: Record<string, number>
    /** When true, emit 30Hz online transform & progress sync events for each bot (Host only). */
    syncOnline?: boolean
  }>(),
  {
    carsById: () => ({}),
    speedClass: '100cc',
    gameMode: 'grand_prix',
    chaosRules: () => [],
    collidersReady: true,
    rapierCtx: null,
    racerPositions: () => [],
    mmsHolderId: null,
    trackHazards: () => [],
    itemCooldowns: () => ({}),
    syncOnline: false
  }
)

const emit = defineEmits<{
  snapshot: [bots: AiBotSnapshotEntry[]]
  syncTransform: [payload: Omit<CarTransformState, 'timestamp'> & { playerId: string }]
  lapProgress: [payload: { playerId: string, lap: number, checkpoint: number, bestLapMs: number | null }]
  playerFinish: [payload: { playerId: string, timeMs: number, bestLapMs: number | null }]
  hazardHit: [payload: { hazardId: string, botId: string, botName: string, smashedByShield?: boolean }]
  itemBoxPickedUp: [payload: { itemId: string, cooldownUntilMs: number }]
  botUseItem: [payload: BotUseItemPayload]
  botRammbockHit: [payload: {
    botId: string
    botName: string
    targetId: string
    impulseX: number
    impulseY: number
    impulseZ: number
  }]
}>()

const fallbackCar = createDefaultOfficeChairCar()
const sortedCheckpoints = computed(() => sortCheckpoints(props.course))
const navPath = computed(() => buildTrackNavigationPath(props.course))
const chaosMods = computed(() => resolveChaosModifiers(props.chaosRules))

function getCarForBot(bot: AiBotConfig): CarData {
  return props.carsById?.[bot.kartId] ?? fallbackCar
}

function getColliderRadius(bot: AiBotConfig): number {
  const car = getCarForBot(bot)
  return Math.max(0.45, (car.meta.collider.size[1] || 1.3) * 0.45)
}

interface BotRuntime {
  config: AiBotConfig
  spawn: TransformData
  lastRespawn: TransformData
  body: ExposedRigidBody['instance'] | null
  spawnApplied: boolean
  spawnGrounded: boolean
  aiState: AiBotControlState
  motion: KartMotion
  currentLap: number
  passedCheckpoints: Set<string>
  lastCheckpointOrder: number
  lapStartPerfMs: number | null
  bestLapMs: number | null
  finished: boolean
  finishTimeMs: number | null
  boostRemaining: number
  spinOutRemaining: number
  eduroamLagRemaining: number
  eduroamTickTimer: number
  taeuschungRemaining: number
  klausurenRemaining: number
  rammbockRemaining: number
  kaffeeFlatrateRemaining: number
  kaffeePulseTimer: number
  heldItemId: ItemId | null
  itemUseDelay: number
  rammbockHitCooldowns: Map<string, number>
  livePos: { x: number, y: number, z: number }
}

const runtimes: BotRuntime[] = props.bots.map((cfg, idx) => {
  const spawn = getGridTransform(props.course, cfg.gridIndex)
  return {
    config: cfg,
    spawn,
    lastRespawn: spawn,
    body: null,
    spawnApplied: false,
    spawnGrounded: false,
    aiState: createAiBotControlState(idx),
    motion: {
      speed: 0,
      steer: 0,
      accel: 0,
      boostActive: false,
      shieldActive: false,
      spinOutProgress: 0,
      bigHead: chaosMods.value.bigHead,
      mmsBombActive: false
    },
    currentLap: 1,
    passedCheckpoints: new Set<string>(),
    lastCheckpointOrder: -1,
    lapStartPerfMs: null,
    bestLapMs: null,
    finished: false,
    finishTimeMs: null,
    boostRemaining: 0,
    spinOutRemaining: 0,
    eduroamLagRemaining: 0,
    eduroamTickTimer: 0,
    taeuschungRemaining: 0,
    klausurenRemaining: 0,
    rammbockRemaining: 0,
    kaffeeFlatrateRemaining: 0,
    kaffeePulseTimer: 0,
    heldItemId: null,
    itemUseDelay: 0,
    rammbockHitCooldowns: new Map<string, number>(),
    livePos: { x: spawn.pos[0], y: spawn.pos[1], z: spawn.pos[2] }
  }
})

let raceStartPerfMs: number | null = null
let lastSyncMs = 0
let lastSnapshotMs = 0
const SPIN_OUT_SEC = 1.15
const botBackVec = new THREE.Vector3()
const botQuatTmp = new THREE.Quaternion()

function setBodyRef(idx: number, el: unknown) {
  const exposed = el as ExposedRigidBody | null
  const r = runtimes[idx]
  if (!r) return
  r.body = exposed?.instance ?? null
  if (r.body && !r.spawnApplied) {
    r.spawnApplied = true
    const t = r.spawn
    r.body.setTranslation({ x: t.pos[0], y: t.pos[1] + 0.12, z: t.pos[2] }, true)
    r.body.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
    r.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }
}

/** Public methods so parent playtests can apply VR-Teleport swaps, Täuschungsversuch, or Eduroam-Lag to bots! */
function teleportBot(botId: string, state: CarTransformState, lap?: number, checkpoint?: number) {
  const r = runtimes.find(b => b.config.id === botId)
  if (!r?.body) return
  r.body.setTranslation({ x: state.x, y: state.y + 0.6, z: state.z }, true)
  r.body.setRotation({ x: state.qx, y: state.qy, z: state.qz, w: state.qw }, true)
  r.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  r.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  if (typeof lap === 'number') r.currentLap = lap
  if (typeof checkpoint === 'number') {
    const cps = sortedCheckpoints.value.filter(c => !c.isFinishLine && c.order !== 0)
    r.passedCheckpoints = new Set(cps.slice(0, checkpoint).map(c => c.id))
  }
}

function applyBotEffect(
  botId: string,
  kind: 'eduroam_lag' | 'taeuschung' | 'boost' | 'knockback' | 'klausuren',
  payload?: {
    durationSec?: number
    impulseX?: number
    impulseY?: number
    impulseZ?: number
  }
) {
  const r = runtimes.find(b => b.config.id === botId)
  if (!r) return
  if (kind === 'eduroam_lag') {
    r.eduroamLagRemaining = Math.max(r.eduroamLagRemaining, payload?.durationSec ?? 2.6)
  } else if (kind === 'taeuschung') {
    r.taeuschungRemaining = Math.max(r.taeuschungRemaining, payload?.durationSec ?? 3.0)
  } else if (kind === 'klausuren') {
    r.klausurenRemaining = Math.max(r.klausurenRemaining, payload?.durationSec ?? 3.6)
  } else if (kind === 'boost') {
    r.boostRemaining = Math.max(r.boostRemaining, payload?.durationSec ?? 2.4)
  } else if (kind === 'knockback' && r.body) {
    const cur = r.body.linvel()
    r.body.setLinvel({
      x: cur.x * 0.25 + (payload?.impulseX ?? 0),
      y: Math.max(cur.y, payload?.impulseY ?? 6),
      z: cur.z * 0.25 + (payload?.impulseZ ?? 0)
    }, true)
  }
}

function randomizeBotItems() {
  const cps = sortedCheckpoints.value
  const total = props.racerPositions.length + runtimes.length
  const ranked = getCombinedRankings(cps)
  for (const r of runtimes) {
    if (r.finished) continue
    const rankIdx = ranked.findIndex(e => e.id === r.config.id)
    r.heldItemId = rollRandomItem(rankIdx >= 0 ? rankIdx + 1 : 1, Math.max(1, total), props.chaosRules)
    r.itemUseDelay = 1.0 + Math.random() * 2.0
  }
}

function getCombinedRankings(cps: ReturnType<typeof sortCheckpoints>) {
  const list: Array<{ id: string, progressScore: number, finished: boolean, isBot: boolean }> = [
    ...props.racerPositions.map(p => ({
      id: p.id,
      progressScore: p.progressScore,
      finished: false,
      isBot: false
    })),
    ...runtimes.map(b => ({
      id: b.config.id,
      progressScore: computeProgressScore(cps, b.currentLap, b.passedCheckpoints.size, b.livePos),
      finished: b.finished,
      isBot: true
    }))
  ]
  list.sort((a, b) => {
    if (a.finished && !b.finished) return -1
    if (!a.finished && b.finished) return 1
    return b.progressScore - a.progressScore
  })
  return list
}

function getBotRuntimePositions(): AiBotSnapshotEntry[] {
  const cps = sortedCheckpoints.value
  return runtimes.map(r => ({
    id: r.config.id,
    name: r.config.name,
    kartId: r.config.kartId,
    avatar: r.config.avatar,
    x: r.livePos.x,
    y: r.livePos.y,
    z: r.livePos.z,
    lap: r.currentLap,
    checkpoint: r.passedCheckpoints.size,
    finished: r.finished,
    finishTimeMs: r.finishTimeMs,
    bestLapMs: r.bestLapMs,
    progressScore: computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos),
    shieldActive: r.rammbockRemaining > 0
  }))
}

function getBotTransformState(botId: string): { state: CarTransformState, lap: number, checkpoint: number } | null {
  const r = runtimes.find(b => b.config.id === botId)
  if (!r?.body) return null
  const p = r.body.translation()
  const rot = r.body.rotation()
  const vel = r.body.linvel()
  const ang = r.body.angvel()
  return {
    state: {
      x: p.x,
      y: p.y,
      z: p.z,
      qx: rot.x,
      qy: rot.y,
      qz: rot.z,
      qw: rot.w,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      angY: ang.y,
      steer: r.motion.steer,
      shieldActive: r.rammbockRemaining > 0,
      timestamp: Date.now()
    },
    lap: r.currentLap,
    checkpoint: r.passedCheckpoints.size
  }
}

defineExpose({
  teleportBot,
  applyBotEffect,
  randomizeBotItems,
  getBotRuntimePositions,
  getBotTransformState
})

const { onBeforeRender } = useLoop()
const dummyRef = shallowRef(0)
void dummyRef

onBeforeRender(({ delta }) => {
  const dt = Math.min(Math.max(delta, 1 / 240), 0.1)
  const nowMs = performance.now()
  if (props.canDrive && raceStartPerfMs === null) {
    raceStartPerfMs = nowMs
  }

  const cps = sortedCheckpoints.value
  const totalLaps = Math.max(1, props.course.meta.laps || 3)
  const classSpec = getSpeedClassConfig(props.speedClass)
  const mods = chaosMods.value
  const isMmsTag = props.gameMode === 'mms_klausur'

  // Leader progress for gentle rubber-banding
  let bestHumanProgress = 0
  for (const hp of props.racerPositions) {
    if (hp.progressScore > bestHumanProgress) bestHumanProgress = hp.progressScore
  }

  const shouldSyncOnline = props.syncOnline && nowMs - lastSyncMs >= 40
  if (shouldSyncOnline) lastSyncMs = nowMs

  for (const r of runtimes) {
    const rawBody = r.body
    if (!rawBody) continue

    // Keep bots cleanly pinned above the grid until ALL course trimesh colliders exist
    // so they never fall partway into the floor while GLB colliders are still building!
    if (!props.collidersReady) {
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
      const t = r.spawn
      const floorY = resolveGroundedFloorY(
        t.pos[0],
        t.pos[1],
        t.pos[2],
        props.solidColliders,
        props.course.meshes,
        props.rapierCtx ?? undefined
      )
      rawBody.setTranslation({ x: t.pos[0], y: floorY + 0.14, z: t.pos[2] }, true)
      rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
      rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    }

    const pos = rawBody.translation()

    // Countdown floor-safety clamp so no bot ever sinks below the starting grid floor before GO
    if (!props.canDrive && !r.finished) {
      const floorY = resolveGroundedFloorY(
        r.spawn.pos[0],
        r.spawn.pos[1],
        r.spawn.pos[2],
        props.solidColliders,
        props.course.meshes,
        props.rapierCtx ?? undefined
      )
      if (pos.y < floorY - 0.12) {
        rawBody.setTranslation({ x: r.spawn.pos[0], y: floorY + 0.14, z: r.spawn.pos[2] }, true)
        rawBody.setRotation({ x: r.spawn.rot[0], y: r.spawn.rot[1], z: r.spawn.rot[2], w: r.spawn.rot[3] }, true)
        rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
        rawBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
        continue
      }
    }

    r.livePos = { x: pos.x, y: pos.y, z: pos.z }

    // Decay bot status effects
    if (r.boostRemaining > 0) r.boostRemaining = Math.max(0, r.boostRemaining - dt)
    if (r.spinOutRemaining > 0) r.spinOutRemaining = Math.max(0, r.spinOutRemaining - dt)
    if (r.taeuschungRemaining > 0) r.taeuschungRemaining = Math.max(0, r.taeuschungRemaining - dt)
    if (r.klausurenRemaining > 0) r.klausurenRemaining = Math.max(0, r.klausurenRemaining - dt)
    if (r.rammbockRemaining > 0) r.rammbockRemaining = Math.max(0, r.rammbockRemaining - dt)
    if (r.kaffeeFlatrateRemaining > 0) {
      r.kaffeeFlatrateRemaining = Math.max(0, r.kaffeeFlatrateRemaining - dt)
      r.kaffeePulseTimer -= dt
      if (r.kaffeePulseTimer <= 0 && props.canDrive && !r.finished) {
        r.kaffeePulseTimer = 0.72
        r.boostRemaining = Math.max(r.boostRemaining, 0.85)
      }
    }
    if (r.eduroamLagRemaining > 0) {
      r.eduroamLagRemaining = Math.max(0, r.eduroamLagRemaining - dt)
      r.eduroamTickTimer -= dt
      if (r.eduroamTickTimer <= 0) {
        r.eduroamTickTimer = 0.44
        const rot = rawBody.rotation()
        botQuatTmp.set(rot.x, rot.y, rot.z, rot.w)
        botBackVec.set(0, 0, 1).applyQuaternion(botQuatTmp).normalize()
        rawBody.setTranslation({
          x: pos.x + botBackVec.x * 1.4,
          y: pos.y + 0.08,
          z: pos.z + botBackVec.z * 1.4
        }, true)
      }
    }

    // Fall / OOB respawn (lower floor of LE goes down to y=-15.5, OOB plane is at y=-55)
    if (pos.y < -45) {
      const t = r.lastRespawn || r.spawn
      const floorY = resolveGroundedFloorY(
        t.pos[0],
        t.pos[1],
        t.pos[2],
        props.solidColliders,
        props.course.meshes,
        props.rapierCtx ?? undefined
      )
      rawBody.setTranslation({ x: t.pos[0], y: floorY + 0.15, z: t.pos[2] }, true)
      rawBody.setRotation({ x: t.rot[0], y: t.rot[1], z: t.rot[2], w: t.rot[3] }, true)
      rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      continue
    }

    // Boost pads & surface speed modifiers
    let activeSpeedMult = mods.speedMultiplier
    for (const col of props.course.colliders) {
      if (!isPointInsideTransform(pos, col.transform, 0.75)) continue
      if (col.outOfBounds || col.physics.surface === 'out_of_bounds') {
        const t = r.lastRespawn || r.spawn
        const floorY = resolveGroundedFloorY(
          t.pos[0],
          t.pos[1],
          t.pos[2],
          props.solidColliders,
          props.course.meshes,
          props.rapierCtx ?? undefined
        )
        rawBody.setTranslation({ x: t.pos[0], y: floorY + 0.15, z: t.pos[2] }, true)
        rawBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
        break
      }
      if (col.boost?.enabled) {
        r.boostRemaining = Math.max(r.boostRemaining, col.boost.duration || 1.1)
      }
      if (col.physics.surface !== 'road' && col.physics.surface !== 'wall') {
        activeSpeedMult = Math.min(activeSpeedMult, col.physics.speedMultiplier)
      }
    }

    if (r.spinOutRemaining > 0) activeSpeedMult *= 0.34
    if (r.eduroamLagRemaining > 0) activeSpeedMult *= 0.65
    if (r.klausurenRemaining > 0) activeSpeedMult *= 0.68

    // Fanta bottle slip detection (Rammbock shield smashes bottles cleanly!)
    if (props.canDrive && !r.finished && props.trackHazards.length > 0) {
      for (const h of props.trackHazards) {
        if (h.ownerId === r.config.id && nowMs - h.createdAtMs < 750) continue
        const dx = pos.x - h.pos[0]
        const dy = pos.y - h.pos[1]
        const dz = pos.z - h.pos[2]
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= 2.9) {
          const smashedByShield = r.rammbockRemaining > 0
          if (!smashedByShield) {
            r.spinOutRemaining = SPIN_OUT_SEC
            r.boostRemaining = 0
          }
          emit('hazardHit', { hazardId: h.id, botId: r.config.id, botName: r.config.name, smashedByShield })
          break
        }
      }
    }

    // Item Box Pickups for AI Bots (respects shared cooldowns + Frantic/Fanta chaos rules!)
    if (props.canDrive && !r.finished && props.course.items.length > 0) {
      for (const itemBox of props.course.items) {
        const cdUntil = props.itemCooldowns[itemBox.id] || 0
        if (nowMs < cdUntil) continue
        const dx = pos.x - itemBox.transform.pos[0]
        const dy = pos.y - itemBox.transform.pos[1]
        const dz = pos.z - itemBox.transform.pos[2]
        if (dx * dx + dy * dy + dz * dz <= 4.6) {
          const nextCd = nowMs + (itemBox.respawnTime || 5) * 1000 * mods.itemRespawnMultiplier
          emit('itemBoxPickedUp', { itemId: itemBox.id, cooldownUntilMs: nextCd })
          if (!r.heldItemId) {
            const ranked = getCombinedRankings(cps)
            const myRankIdx = ranked.findIndex(e => e.id === r.config.id)
            const rolled = rollRandomItem(
              myRankIdx >= 0 ? myRankIdx + 1 : 1,
              Math.max(1, ranked.length),
              props.chaosRules
            )
            r.heldItemId = rolled
            // Faster trigger for boosts/shields, slightly tactical hold for traps/attacks
            r.itemUseDelay = rolled === 'mushroom' || rolled === 'kaffee_flatrate'
              ? 0.55 + Math.random() * 0.95
              : 1.4 + Math.random() * 2.4
          }
          break
        }
      }
    }

    // Smart Tactical AI Item Usage
    if (props.canDrive && !r.finished && r.heldItemId && r.taeuschungRemaining <= 0) {
      r.itemUseDelay -= dt

      // Check proximity to nearest rival for tactical Fanta drop / Rammbock activation
      let nearestRivalDistSq = Infinity
      for (const hp of props.racerPositions) {
        if (hp.id === r.config.id) continue
        const dSq = (hp.x - pos.x) ** 2 + (hp.z - pos.z) ** 2
        if (Math.abs(hp.y - pos.y) < 3.5 && dSq < nearestRivalDistSq) nearestRivalDistSq = dSq
      }
      for (const ob of runtimes) {
        if (ob.config.id === r.config.id || ob.finished) continue
        const dSq = (ob.livePos.x - pos.x) ** 2 + (ob.livePos.z - pos.z) ** 2
        if (Math.abs(ob.livePos.y - pos.y) < 3.5 && dSq < nearestRivalDistSq) nearestRivalDistSq = dSq
      }

      const tacticalTrigger =
        (r.heldItemId === 'rammbock' && nearestRivalDistSq < 7.5 * 7.5)
        || (r.heldItemId === 'fanta_bottle' && nearestRivalDistSq < 8.5 * 8.5 && r.itemUseDelay < 2.2)

      if (r.itemUseDelay <= 0 || tacticalTrigger) {
        const usedItem = r.heldItemId
        r.heldItemId = null

        if (usedItem === 'mushroom') {
          r.boostRemaining = Math.max(r.boostRemaining, 1.65)
        } else if (usedItem === 'kaffee_flatrate') {
          r.kaffeeFlatrateRemaining = 5.2
          r.kaffeePulseTimer = 0.05
          r.boostRemaining = Math.max(r.boostRemaining, 1.0)
          emit('botUseItem', {
            botId: r.config.id,
            botName: r.config.name,
            botFaceId: r.config.avatar.faceId,
            item: 'kaffee_flatrate'
          })
        } else if (usedItem === 'rammbock') {
          r.rammbockRemaining = 5.6
          emit('botUseItem', {
            botId: r.config.id,
            botName: r.config.name,
            botFaceId: r.config.avatar.faceId,
            item: 'rammbock'
          })
        } else if (usedItem === 'fanta_bottle') {
          const rot = rawBody.rotation()
          const fx = -2 * (rot.x * rot.z + rot.w * rot.y)
          const fz = -(1 - 2 * (rot.x * rot.x + rot.y * rot.y))
          const fLen = Math.hypot(fx, fz) || 1
          const dropPos: [number, number, number] = [
            pos.x - (fx / fLen) * 2.2,
            pos.y + 0.08,
            pos.z - (fz / fLen) * 2.2
          ]
          emit('botUseItem', {
            botId: r.config.id,
            botName: r.config.name,
            botFaceId: r.config.avatar.faceId,
            item: 'fanta_bottle',
            pos: dropPos,
            rotY: Math.atan2(fx, fz),
            hazardId: `fanta-bot-${r.config.id.slice(-4)}-${Date.now().toString(36)}`
          })
        } else if (usedItem === 'overhead_projector') {
          emit('botUseItem', {
            botId: r.config.id,
            botName: r.config.name,
            botFaceId: r.config.avatar.faceId,
            item: 'overhead_projector'
          })
        } else if (usedItem === 'klausuren' || usedItem === 'eduroam_lag') {
          const ranked = getCombinedRankings(cps).filter(e => !e.finished)
          const myIdx = ranked.findIndex(e => e.id === r.config.id)
          const target = myIdx > 0 ? ranked[myIdx - 1] : ranked[1]
          const targetId = target && target.id !== r.config.id ? target.id : undefined
          if (targetId && !props.syncOnline && runtimes.some(b => b.config.id === targetId)) {
            applyBotEffect(targetId, usedItem === 'eduroam_lag' ? 'eduroam_lag' : 'klausuren')
          }
          emit('botUseItem', {
            botId: r.config.id,
            botName: r.config.name,
            botFaceId: r.config.avatar.faceId,
            item: usedItem,
            targetId
          })
        } else if (usedItem === 'vr_teleport') {
          const ranked = getCombinedRankings(cps).filter(e => !e.finished)
          const myIdx = ranked.findIndex(e => e.id === r.config.id)
          const isSelfFirst = myIdx === 0
          const others = ranked.filter(e => e.id !== r.config.id)
          const swapTarget = isSelfFirst ? others[others.length - 1] : others[0]
          if (swapTarget) {
            emit('botUseItem', {
              botId: r.config.id,
              botName: r.config.name,
              botFaceId: r.config.avatar.faceId,
              item: 'vr_teleport',
              targetId: swapTarget.id,
              isSelfFirst
            })
          }
        }
      }
    }

    // Active Rammbock Shield Knockback against nearby humans & other bots!
    if (props.canDrive && !r.finished && r.rammbockRemaining > 0) {
      for (const hp of props.racerPositions) {
        if (hp.id === r.config.id) continue
        const cdUntil = r.rammbockHitCooldowns.get(hp.id) ?? 0
        if (nowMs < cdUntil) continue
        const dx = hp.x - pos.x
        const dy = hp.y - pos.y
        const dz = hp.z - pos.z
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= 4.4) {
          r.rammbockHitCooldowns.set(hp.id, nowMs + 1000)
          const len = Math.hypot(dx, dz) || 1
          emit('botRammbockHit', {
            botId: r.config.id,
            botName: r.config.name,
            targetId: hp.id,
            impulseX: (dx / len) * 26,
            impulseY: 6.2,
            impulseZ: (dz / len) * 26
          })
        }
      }
      for (const otherBot of runtimes) {
        if (otherBot.config.id === r.config.id || otherBot.finished) continue
        const cdUntil = r.rammbockHitCooldowns.get(otherBot.config.id) ?? 0
        if (nowMs < cdUntil) continue
        const dx = otherBot.livePos.x - pos.x
        const dy = otherBot.livePos.y - pos.y
        const dz = otherBot.livePos.z - pos.z
        if (Math.abs(dy) <= 1.8 && dx * dx + dz * dz <= 4.4) {
          r.rammbockHitCooldowns.set(otherBot.config.id, nowMs + 1000)
          const len = Math.hypot(dx, dz) || 1
          applyBotEffect(otherBot.config.id, 'knockback', {
            impulseX: (dx / len) * 24,
            impulseY: 5.5,
            impulseZ: (dz / len) * 24
          })
        }
      }
    }

    // Checkpoints & Laps (only in Grand Prix mode)
    if (!isMmsTag && !r.finished && props.canDrive) {
      for (const cp of cps) {
        if (!isPointInsideTransform(pos, cp.transform, 1.3)) continue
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
              const lapDur = Math.round(nowMs - r.lapStartPerfMs)
              if (lapDur > 1500 && (r.bestLapMs === null || lapDur < r.bestLapMs)) {
                r.bestLapMs = lapDur
              }
            }
            r.lapStartPerfMs = nowMs
            r.passedCheckpoints.clear()
            r.lastCheckpointOrder = 0
            r.lastRespawn = {
              pos: [cp.transform.pos[0], pos.y, cp.transform.pos[2]],
              rot: cp.transform.rot,
              scale: cp.transform.scale
            }

            if (r.currentLap >= totalLaps) {
              r.finished = true
              r.finishTimeMs = raceStartPerfMs !== null
                ? Math.max(1000, Math.round(nowMs - raceStartPerfMs))
                : 0
              if (props.syncOnline) {
                emit('playerFinish', {
                  playerId: r.config.id,
                  timeMs: r.finishTimeMs,
                  bestLapMs: r.bestLapMs
                })
              }
            } else {
              r.currentLap += 1
              if (props.syncOnline) {
                emit('lapProgress', {
                  playerId: r.config.id,
                  lap: r.currentLap,
                  checkpoint: 0,
                  bestLapMs: r.bestLapMs
                })
              }
            }
          } else if (r.lastCheckpointOrder === -1) {
            r.lastCheckpointOrder = 0
            r.lastRespawn = {
              pos: [cp.transform.pos[0], pos.y, cp.transform.pos[2]],
              rot: cp.transform.rot,
              scale: cp.transform.scale
            }
            if (r.lapStartPerfMs === null) r.lapStartPerfMs = nowMs
          }
        } else if (!r.passedCheckpoints.has(cp.id)) {
          r.passedCheckpoints.add(cp.id)
          r.lastCheckpointOrder = cp.order
          r.lastRespawn = {
            pos: [cp.transform.pos[0], pos.y, cp.transform.pos[2]],
            rot: cp.transform.rot,
            scale: cp.transform.scale
          }
          if (props.syncOnline) {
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

    // MMS-Klausur chase target if this bot currently carries the exam bomb (considers humans AND other bots on same floor!)
    const isBombHolder = isMmsTag && props.mmsHolderId === r.config.id
    let chaseTarget: { x: number, y: number, z: number } | null = null
    if (isBombHolder) {
      let bestDistSq = 24 * 24
      for (const target of props.racerPositions) {
        if (target.id === r.config.id) continue
        if (Math.abs(target.y - pos.y) > 4.2) continue
        const dx = target.x - pos.x
        const dz = target.z - pos.z
        const dSq = dx * dx + dz * dz
        if (dSq < bestDistSq) {
          bestDistSq = dSq
          chaseTarget = target
        }
      }
      for (const otherBot of runtimes) {
        if (otherBot.config.id === r.config.id) continue
        if (Math.abs(otherBot.livePos.y - pos.y) > 4.2) continue
        const dx = otherBot.livePos.x - pos.x
        const dz = otherBot.livePos.z - pos.z
        const dSq = dx * dx + dz * dz
        if (dSq < bestDistSq) {
          bestDistSq = dSq
          chaseTarget = otherBot.livePos
        }
      }
    }

    // Gentle rubber-banding against the leading human racer
    const botProg = computeProgressScore(cps, r.currentLap, r.passedCheckpoints.size, r.livePos)
    let rubberBand = 1
    if (!isMmsTag && bestHumanProgress > 0) {
      const gap = bestHumanProgress - botProg
      if (gap > 24) rubberBand = 1.12
      else if (gap < -28) rubberBand = 0.88
    }

    const car = getCarForBot(r.config)
    const stats = car.meta.stats
    const botCanDrive = props.canDrive && !r.finished && r.taeuschungRemaining <= 0
    const mmsHolderBonus = isBombHolder ? 3.4 : 0
    const rammbockBonus = r.rammbockRemaining > 0 ? 4.0 : 0

    const tel = stepAiBotDriver({
      body: rawBody,
      state: r.aiState,
      path: navPath.value,
      dt,
      maxSpeed: (stats.maxSpeed || 22) * classSpec.speedMult,
      acceleration: (stats.acceleration || 32) * classSpec.accelMult,
      turnSpeed: (stats.turnSpeed || 2.8) * classSpec.turnMult,
      skill: r.config.skill,
      rubberBandMult: rubberBand,
      speedMultiplier: activeSpeedMult,
      boostBonusSpeed: (r.boostRemaining > 0 ? 11 * classSpec.speedMult : 0) + mmsHolderBonus + rammbockBonus,
      canDrive: botCanDrive,
      chaseTarget,
      solidColliders: props.solidColliders,
      courseMeshes: props.course.meshes,
      rapierCtx: props.rapierCtx ?? undefined
    })

    r.motion.speed = tel.forwardSpeed
    r.motion.steer = tel.steer
    r.motion.accel = tel.accel
    r.motion.boostActive = r.boostRemaining > 0 || isBombHolder
    r.motion.shieldActive = r.rammbockRemaining > 0
    r.motion.bigHead = mods.bigHead
    r.motion.mmsBombActive = isBombHolder
    r.motion.spinOutProgress = r.spinOutRemaining > 0 ? 1 - r.spinOutRemaining / SPIN_OUT_SEC : 0

    if (shouldSyncOnline) {
      const cPos = rawBody.translation()
      const cRot = rawBody.rotation()
      const cVel = rawBody.linvel()
      const cAng = rawBody.angvel()
      emit('syncTransform', {
        playerId: r.config.id,
        x: cPos.x,
        y: cPos.y,
        z: cPos.z,
        qx: cRot.x,
        qy: cRot.y,
        qz: cRot.z,
        qw: cRot.w,
        vx: cVel.x,
        vy: cVel.y,
        vz: cVel.z,
        angY: cAng.y,
        steer: tel.steer,
        shieldActive: r.rammbockRemaining > 0
      })
    }
  }

  if (nowMs - lastSnapshotMs >= 60) {
    lastSnapshotMs = nowMs
    emit('snapshot', getBotRuntimePositions())
  }
}, -1)
</script>

<template>
  <RigidBody
    v-for="(r, idx) in runtimes"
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
      :radius="getColliderRadius(r.config)"
      :friction="0"
    />

    <KartModel
      :car="getCarForBot(r.config)"
      :avatar="sanitizeAvatarSelection(r.config.avatar)"
      :motion="r.motion"
    />
  </RigidBody>
</template>
